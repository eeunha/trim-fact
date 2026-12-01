/**
 * 팩트 보존 개선 전후 비교 — 같은 기사들을 "이전 프롬프트"와 "새 프롬프트 + 코드 검증"으로 각각 정제하고,
 * 똑같은 검사기(src/lib/factCheck.ts)로 채점해 사실 누락 비율과 잘못된 태그 비율을 비교한다.
 *
 * 실행: npm run eval:fact -- [기사 수=15] [이전 프롬프트 기준 git ref=main]
 * Gemini 호출: 기사 수 × 2 + 재요청 수 (분당 한도를 넘지 않도록 호출 간격을 둔다)
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { GoogleGenAI, Type } from "@google/genai";
import { fetchLatestArticles, RSS_FEEDS, type RawArticle } from "../src/lib/rss";
import { buildUserPrompt, parseFactResult, SYSTEM_PROMPT, type FactResult } from "../src/lib/llm";
import { filterRemovedWords, findFactViolations, stripHeadlineLabels, type DroppedWord } from "../src/lib/factCheck";

const COUNT = Number(process.argv[2] ?? 15);
const OLD_REF = process.argv[3] ?? "main";
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
/** 분당 15회 한도 안에서 안전하도록 호출 사이 최소 간격 */
const MIN_GAP_MS = 4_500;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 이전 버전의 시스템 프롬프트를 git에서 그대로 꺼낸다 (스크립트에 복사해 두지 않기 위해) */
function loadOldPrompt(): string {
  const src = execSync(`git show ${OLD_REF}:src/lib/llm.ts`, { encoding: "utf8" });
  const m = src.match(/export const SYSTEM_PROMPT = `([\s\S]*?)`;/);
  if (!m) throw new Error(`${OLD_REF}에서 SYSTEM_PROMPT를 찾지 못함`);
  return m[1];
}

let calls = 0;
let lastCallAt = 0;
async function callGemini(systemPrompt: string, userPrompt: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCallAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    calls++;
    try {
      const res = await ai.models.generateContent({
        model: MODEL,
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          temperature: 0.2,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              factTitle: { type: Type.STRING },
              factSummary: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: "1", maxItems: "3" },
              removedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ["factTitle", "factSummary", "removedWords"],
            propertyOrdering: ["factTitle", "factSummary", "removedWords"],
          },
        },
      });
      if (!res.text) throw new Error("빈 응답");
      return res.text;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/PerDay/i.test(msg)) throw err;
      if (attempt < 2 && /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(msg)) {
        const delay = /429|RESOURCE_EXHAUSTED/.test(msg) ? 30_000 : 5_000;
        console.warn(`  일시 오류, ${delay / 1000}초 후 재시도: ${msg.slice(0, 80)}`);
        await sleep(delay);
        continue;
      }
      throw err;
    }
  }
}

type Graded = {
  result: FactResult | null;
  error?: string;
  violations: string[];
  keptTags: string[];
  droppedTags: DroppedWord[];
};

/** 이전·새 결과를 똑같은 기준으로 채점한다 (말머리를 뗀 제목 기준) */
function grade(a: RawArticle, result: FactResult): Graded {
  const source = { title: stripHeadlineLabels(a.title), summary: a.summary };
  const { kept, dropped } = filterRemovedWords(source, result);
  return { result, violations: findFactViolations(source, result), keptTags: kept, droppedTags: dropped };
}

function pickArticles(raw: RawArticle[], n: number): RawArticle[] {
  const queues = RSS_FEEDS.map((f) => raw.filter((a) => a.pressName === f.pressName && a.summary));
  const picked: RawArticle[] = [];
  while (picked.length < n && queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.length < n) picked.push(next);
    }
  }
  return picked;
}

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "-");

async function main() {
  const oldPrompt = loadOldPrompt();
  const articles = pickArticles(await fetchLatestArticles(Math.ceil(COUNT / RSS_FEEDS.length) + 5), COUNT);
  console.log(`기사 ${articles.length}건 · 모델 ${MODEL} · 이전 프롬프트 기준 ${OLD_REF}\n`);

  const rows: { article: RawArticle; old: Graded; first: Graded; final: Graded; retried: boolean }[] = [];
  for (const [i, a] of articles.entries()) {
    console.log(`[${i + 1}/${articles.length}] ${a.pressName} ${a.title.slice(0, 40)}`);
    const fail = (e: unknown): Graded => ({
      result: null,
      error: e instanceof Error ? e.message.slice(0, 120) : String(e),
      violations: [],
      keptTags: [],
      droppedTags: [],
    });

    // 이전 방식: 말머리를 떼지 않은 원문 제목 + 이전 프롬프트
    let old: Graded;
    try {
      old = grade(a, parseFactResult(await callGemini(oldPrompt, buildUserPrompt(a)), `${a.title}\n${a.summary}`));
    } catch (e) {
      old = fail(e);
    }

    // 새 방식: 말머리 제거 + 새 프롬프트, 위반 시 고칠 점을 알려 주고 1회 재요청
    const input = { ...a, title: stripHeadlineLabels(a.title) };
    let first: Graded;
    let final: Graded;
    let retried = false;
    try {
      first = grade(a, parseFactResult(await callGemini(SYSTEM_PROMPT, buildUserPrompt(input)), `${input.title}\n${input.summary}`));
      final = first;
      if (first.violations.length) {
        retried = true;
        try {
          final = grade(
            a,
            parseFactResult(
              await callGemini(SYSTEM_PROMPT, buildUserPrompt(input, first.violations)),
              `${input.title}\n${input.summary}`,
            ),
          );
        } catch (e) {
          final = fail(e);
        }
      }
    } catch (e) {
      first = final = fail(e);
    }
    rows.push({ article: a, old, first, final, retried });
  }

  // ---------- 집계 ----------
  const ok = (g: Graded) => g.result !== null;
  const summarize = (pick: (r: (typeof rows)[number]) => Graded) => {
    const gs = rows.map(pick).filter(ok);
    const tags = gs.reduce((s, g) => s + g.keptTags.length + g.droppedTags.length, 0);
    const bad = gs.reduce((s, g) => s + g.droppedTags.length, 0);
    const reasons: Record<string, number> = {};
    for (const g of gs) for (const d of g.droppedTags) reasons[d.reason] = (reasons[d.reason] ?? 0) + 1;
    return {
      응답: gs.length,
      사실위반기사: gs.filter((g) => g.violations.length).length,
      태그: tags,
      문제태그: bad,
      reasons,
    };
  };
  const oldS = summarize((r) => r.old);
  const firstS = summarize((r) => r.first);
  const finalOk = rows.filter((r) => ok(r.final) && r.final.violations.length === 0);
  const finalS = summarize((r) => r.final);

  console.log("\n================ 결과 ================");
  console.log(`| 구분 | 사실 위반 기사 | 문제 태그 / 전체 태그 |`);
  console.log(`| 이전 프롬프트 | ${oldS.사실위반기사}/${oldS.응답} (${pct(oldS.사실위반기사, oldS.응답)}) | ${oldS.문제태그}/${oldS.태그} (${pct(oldS.문제태그, oldS.태그)}) |`);
  console.log(`| 새 프롬프트 (1차 응답) | ${firstS.사실위반기사}/${firstS.응답} (${pct(firstS.사실위반기사, firstS.응답)}) | ${firstS.문제태그}/${firstS.태그} (${pct(firstS.문제태그, firstS.태그)}) |`);
  console.log(`| 새 프롬프트 + 재요청 | ${finalS.사실위반기사}/${finalS.응답} (${pct(finalS.사실위반기사, finalS.응답)}) | ${finalS.문제태그}/${finalS.태그} (${pct(finalS.문제태그, finalS.태그)}) |`);
  console.log(`문제 태그 사유 — 이전:`, oldS.reasons, " / 새 1차:", firstS.reasons);
  console.log(`재요청 ${rows.filter((r) => r.retried).length}건 · 최종 저장 가능 ${finalOk.length}/${rows.length} · Gemini 호출 ${calls}회`);

  console.log("\n================ 기사별 비교 ================");
  for (const r of rows) {
    console.log(`\n■ ${r.article.title}`);
    const show = (label: string, g: Graded) => {
      if (!g.result) return console.log(`  ${label}: (실패) ${g.error}`);
      console.log(`  ${label}: ${g.result.factTitle}`);
      console.log(`    태그 ${JSON.stringify(g.keptTags)}${g.droppedTags.length ? ` · 걸러짐 ${JSON.stringify(g.droppedTags.map((d) => `${d.word}(${d.reason})`))}` : ""}`);
      if (g.violations.length) console.log(`    위반: ${g.violations.join(" / ")}`);
    };
    show("이전", r.old);
    show(r.retried ? "새(1차)" : "새", r.first);
    if (r.retried) show("새(재요청)", r.final);
  }

  mkdirSync("docs/benchmark", { recursive: true });
  const file = `docs/benchmark/fact-check-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify({ model: MODEL, oldRef: OLD_REF, calls, rows }, null, 2));
  console.log(`\n원본 결과 저장: ${file}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
