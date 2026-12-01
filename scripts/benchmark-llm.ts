/**
 * LLM 호출 방식 비교 실험: 기사별 순차 vs 기사별 동시(3건) vs 묶음(1회)
 *
 * 같은 기사 묶음에 대해 세 방식을 돌려 소요 시간·호출 수·토큰·충실도(원문에 없는 내용) 지표를 측정한다.
 * 실행: npx tsx --env-file=.env scripts/benchmark-llm.ts [기사 수=8] [반복 횟수=2] [방식=sequential,concurrent,batch]
 * 결과: docs/benchmark/llm-batching-result*.json (기사 원문 포함 — .gitignore로 저장소 제외)
 *
 * ※ 실제 Gemini 무료 할당량을 사용한다 (1회 반복당 약 기사 수 × 2 + 1회 호출).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { GoogleGenAI, Type } from "@google/genai";
import { fetchLatestArticles, RSS_FEEDS, type RawArticle } from "../src/lib/rss";
import { buildUserPrompt, parseFactResult, SYSTEM_PROMPT, type FactResult } from "../src/lib/llm";

const ARTICLE_COUNT = Number(process.argv[2] ?? 8);
const ROUNDS = Number(process.argv[3] ?? 2);
/** 실행할 방식 (쉼표 구분, 기본: 전부) — 예: "batch" */
const MODES = (process.argv[4] ?? "sequential,concurrent,batch").split(",");
const CONCURRENCY = 3;
/** 분당 15회 한도(RPM)를 넘지 않도록 방식 사이에 쉬는 시간 (묶음만 돌릴 땐 호출이 1회라 짧게) */
const COOLDOWN_MS = MODES.length === 1 && MODES[0] === "batch" ? 20_000 : 65_000;
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY가 없습니다. --env-file=.env 로 실행하세요.");
const ai = new GoogleGenAI({ apiKey });

type Usage = { input: number; output: number; thinking: number };
type ItemResult = {
  url: string;
  ok: boolean;
  error?: string;
  fact?: FactResult;
  /** 모델이 제거했다고 주장했지만 원문에 없어 코드 검증에서 버려진 표현 수 */
  droppedRemovedWords?: number;
};
type ModeRun = {
  mode: "sequential" | "concurrent" | "batch";
  round: number;
  wallMs: number;
  requests: number;
  usage: Usage;
  items: ItemResult[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function addUsage(u: Usage, meta: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } | undefined) {
  u.input += meta?.promptTokenCount ?? 0;
  u.output += meta?.candidatesTokenCount ?? 0;
  u.thinking += meta?.thoughtsTokenCount ?? 0;
}

const FACT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    factTitle: { type: Type.STRING },
    factSummary: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: "1", maxItems: "3" },
    removedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["factTitle", "factSummary", "removedWords"],
  propertyOrdering: ["factTitle", "factSummary", "removedWords"],
};

function sourceOf(a: RawArticle): string {
  return `${a.title}\n${a.summary}`;
}

function rawRemovedCount(raw: string): number {
  try {
    const v = JSON.parse(raw) as { removedWords?: unknown };
    return Array.isArray(v.removedWords) ? v.removedWords.length : 0;
  } catch {
    return 0;
  }
}

// ---------- 방식 1·2: 기사별 호출 (서비스와 같은 프롬프트) ----------
async function callSingle(a: RawArticle, usage: Usage): Promise<ItemResult> {
  try {
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: buildUserPrompt(a),
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: FACT_SCHEMA,
      },
    });
    addUsage(usage, res.usageMetadata);
    const raw = res.text ?? "";
    const fact = parseFactResult(raw, sourceOf(a));
    return { url: a.url, ok: true, fact, droppedRemovedWords: rawRemovedCount(raw) - fact.removedWords.length };
  } catch (err) {
    return { url: a.url, ok: false, error: err instanceof Error ? err.message.slice(0, 200) : String(err) };
  }
}

async function runSequential(articles: RawArticle[], round: number): Promise<ModeRun> {
  const usage: Usage = { input: 0, output: 0, thinking: 0 };
  const start = performance.now();
  const items: ItemResult[] = [];
  for (const a of articles) items.push(await callSingle(a, usage));
  return { mode: "sequential", round, wallMs: performance.now() - start, requests: articles.length, usage, items };
}

async function runConcurrent(articles: RawArticle[], round: number): Promise<ModeRun> {
  const usage: Usage = { input: 0, output: 0, thinking: 0 };
  const start = performance.now();
  const items: ItemResult[] = new Array(articles.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < articles.length) {
        const i = next++;
        items[i] = await callSingle(articles[i], usage);
      }
    }),
  );
  return { mode: "concurrent", round, wallMs: performance.now() - start, requests: articles.length, usage, items };
}

// ---------- 방식 3: 묶음 호출 (기사 N건을 JSON 배열로 한 번에) ----------
const BATCH_INSTRUCTION = `
[묶음 처리 규칙]
- 입력은 여러 기사의 JSON 배열이다. 각 기사를 서로 완전히 독립적으로 처리한다.
- 한 기사의 결과에 다른 기사의 인물·기관·숫자·사건을 절대 섞지 않는다.
- 입력의 모든 id에 대해 결과를 정확히 1개씩, 같은 id로 반환한다.
반드시 [{"id": number, "factTitle": string, "factSummary": string[], "removedWords": string[]}] 형식의 JSON 배열만 출력한다.`;

async function runBatch(articles: RawArticle[], round: number): Promise<ModeRun> {
  const usage: Usage = { input: 0, output: 0, thinking: 0 };
  const start = performance.now();
  const payload = articles.map((a, i) => ({ id: i, pressName: a.pressName, title: a.title, content: a.summary }));
  let items: ItemResult[];
  try {
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: JSON.stringify(payload),
      config: {
        systemInstruction: SYSTEM_PROMPT + BATCH_INSTRUCTION,
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            ...FACT_SCHEMA,
            properties: { id: { type: Type.INTEGER }, ...FACT_SCHEMA.properties },
            required: ["id", ...FACT_SCHEMA.required],
            propertyOrdering: ["id", ...FACT_SCHEMA.propertyOrdering],
          },
        },
      },
    });
    addUsage(usage, res.usageMetadata);
    const arr = JSON.parse(res.text ?? "[]") as Array<Record<string, unknown>>;
    items = articles.map((a, i) => {
      const found = arr.find((o) => o.id === i);
      if (!found) return { url: a.url, ok: false, error: "응답에서 해당 id 누락" };
      try {
        const raw = JSON.stringify(found);
        const fact = parseFactResult(raw, sourceOf(a));
        return { url: a.url, ok: true, fact, droppedRemovedWords: rawRemovedCount(raw) - fact.removedWords.length };
      } catch (err) {
        return { url: a.url, ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    });
  } catch (err) {
    // 묶음 호출은 한 번 실패하면 전체가 실패한다
    const msg = err instanceof Error ? err.message.slice(0, 200) : String(err);
    items = articles.map((a) => ({ url: a.url, ok: false, error: msg }));
  }
  return { mode: "batch", round, wallMs: performance.now() - start, requests: 1, usage, items };
}

// ---------- 충실도 지표 ----------
const norm = (s: string) => s.replace(/[\s'"‘’“”`·…,.()[\]<>「」『』]/g, "").toLowerCase();
const tokensOf = (s: string) => s.match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];

type Faithfulness = {
  /** 원문에 없는 숫자 (날짜·수치 지어내기) */
  novelNumbers: string[];
  /** 자기 원문엔 없고 다른 기사 제목에만 있는 단어 (기사 간 섞임 의심) */
  crossTokens: string[];
  /** 출력 단어 중 원문에서 어간(앞 2글자)을 찾을 수 없는 비율 */
  novelTokenRatio: number;
};

function faithfulness(fact: FactResult, own: RawArticle, others: RawArticle[]): Faithfulness {
  const ownSrc = norm(sourceOf(own));
  const output = [fact.factTitle, ...fact.factSummary].join(" ");
  const novelNumbers = [...new Set(output.match(/\d+/g) ?? [])].filter((n) => !ownSrc.includes(n));
  const otherTitles = others.map((o) => norm(o.title));
  const tokens = tokensOf(output);
  const crossTokens = [
    ...new Set(
      tokens.filter((t) => t.length >= 2 && !ownSrc.includes(norm(t).slice(0, 2)) && otherTitles.some((ot) => ot.includes(norm(t)))),
    ),
  ];
  const novel = tokens.filter((t) => !ownSrc.includes(norm(t).slice(0, 2))).length;
  return { novelNumbers, crossTokens, novelTokenRatio: tokens.length ? novel / tokens.length : 0 };
}

function pickArticles(raw: RawArticle[], n: number): RawArticle[] {
  const queues = RSS_FEEDS.map((f) => raw.filter((r) => r.pressName === f.pressName && r.summary.length > 0));
  const picked: RawArticle[] = [];
  while (picked.length < n && queues.some((q) => q.length)) {
    for (const q of queues) {
      const a = q.shift();
      if (a && picked.length < n) picked.push(a);
    }
  }
  return picked;
}

async function main() {
  console.log(`모델: ${MODEL} / 기사 ${ARTICLE_COUNT}건 / 반복 ${ROUNDS}회 / 동시 ${CONCURRENCY}건`);
  const articles = pickArticles(await fetchLatestArticles(ARTICLE_COUNT), ARTICLE_COUNT);
  console.log(`수집한 기사 ${articles.length}건 (본문 요약이 있는 기사만)`);

  const runs: ModeRun[] = [];
  const allModes = { sequential: runSequential, concurrent: runConcurrent, batch: runBatch };
  const modes = MODES.map((m) => {
    const fn = allModes[m as keyof typeof allModes];
    if (!fn) throw new Error(`알 수 없는 방식: ${m}`);
    return fn;
  });
  for (let round = 1; round <= ROUNDS; round++) {
    for (const run of modes) {
      if (runs.length > 0) {
        process.stdout.write(`  (분당 한도 보호를 위해 ${COOLDOWN_MS / 1000}초 대기)\n`);
        await sleep(COOLDOWN_MS);
      }
      const r = await run(articles, round);
      runs.push(r);
      const ok = r.items.filter((i) => i.ok).length;
      console.log(`[${round}회차] ${r.mode.padEnd(10)} ${(r.wallMs / 1000).toFixed(1)}s, 호출 ${r.requests}회, 성공 ${ok}/${articles.length}`);
    }
  }

  const evaluated = runs.map((r) => ({
    ...r,
    items: r.items.map((it, i) => ({
      ...it,
      faithfulness: it.fact ? faithfulness(it.fact, articles[i], articles.filter((_, j) => j !== i)) : undefined,
    })),
  }));

  mkdirSync("docs/benchmark", { recursive: true });
  const outFile = `docs/benchmark/llm-batching-result${MODES.length < 3 ? `-${MODES.join("-")}` : ""}.json`;
  writeFileSync(
    outFile,
    JSON.stringify({ model: MODEL, measuredAt: new Date().toISOString(), concurrency: CONCURRENCY, articles, runs: evaluated }, null, 2),
  );
  console.log(`결과 저장: ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
