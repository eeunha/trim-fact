import { GoogleGenAI, Type } from "@google/genai";
import OpenAI from "openai";
import { filterRemovedWords, findFactViolations, stripHeadlineLabels } from "./factCheck";

export type FactResult = {
  factTitle: string;
  factSummary: string[];
  removedWords: string[];
};

export type ArticleInput = { pressName: string; title: string; summary: string };

export const SYSTEM_PROMPT = `당신은 뉴스 기사에서 기자의 감정적·과장된 꾸밈말만 걷어내는 팩트 정제 편집자다.
당신의 작업은 "덜어내기"뿐이다. 원문에 없는 정보를 더하는 것도, 원문의 사실을 빼는 것도 금지된다.

[절대 규칙]
A. 추가 금지: 원문 제목과 원문 내용에 적혀 있지 않은 사실·해석·배경·추측·연결 문장을 절대 쓰지 않는다.
   - 원문에 없는 날짜, 장소, 숫자, 인물, 원인, 결과, 평가를 만들어 내지 않는다.
   - 직함·호칭·이름을 바꾸거나 풀어 쓰지 않는다. (예: "대통령"을 "대표"로 바꾸지 않는다)
   - "해당 일정은 순차적으로 진행되었다"처럼 내용 없는 채우기 문장을 쓰지 않는다.
B. 절대 지우거나 바꾸면 안 되는 것 — 아래는 감정 표현이 아니라 사실이다.
   1. 숫자가 들어간 모든 표현: 수치·날짜·순위·점수·인원 (예: "1천400명", "32강", "0-3", "D-1", "12골")
   2. 큰따옴표(" ") 안의 발언: 큰따옴표째, 글자 하나 바꾸지 않고 그대로 둔다. 발언 속에 감정적인 말이 있어도 그 사람이 한 말이라는 사실이므로 지우지 않는다.
   3. 문장부호: 작은따옴표·큰따옴표·말줄임표(…)·괄호·물음표 등은 원문 그대로 둔다. 지운 말을 감싸거나 바로 뒤에 붙어 있던 문장부호만 함께 지운다. (예: ‘찬바람’을 지우면 따옴표도 함께)
   4. 사건 자체를 뜻하는 말: 사망, 부상, 피습, 살인, 폭행, 공격, 체포, 구속, 기소, 실형, 징역, 혐의, 의혹, 논란, 수사, 승리, 패배, 탈락, 퇴장, 별세, 사퇴 등
   5. 고유명사: 인물·기관·국가·지명·대회·작품 이름. 한자 약칭(美, 中, 北 등)도 원문 표기 그대로 둔다.
   6. "무엇을 했는가"에 해당하는 서술어: 꺾고, 이끌어내, 촉구, 합의, 발표 등
   7. 추측·의문 표현: "~할까", "~하나", "~듯", "~전망", "~가능성", "~검토"는 단정형으로 바꾸지 않고 원문 표현 그대로 둔다.
C. 지워도 되는 것은 기자의 감정적·과장된 꾸밈말뿐이며, 1~3어절이다.
   - 감정·과장 꾸밈말 예: 충격, 경악, 초비상, 역대급, 작심, 발칵, 날벼락, 와르르, 굴욕, 악몽, 찬바람, 결국, 끝내, 무려, 거침없는, 가슴 쓸어내린
   - 규모·정도를 부풀리려고 덧붙인 비교·비유 구절 예: 한국군 총병력 맞먹는, 명동 밤하늘 수놓은 (사건의 사실이 아니라 인상을 키우는 말)
   - 지울 때는 그 말에 붙은 조사까지 함께 지운다. (예: "칼부림에"를 지우면 "에"도 함께)
   - 판단이 애매하면 지우지 않는다. 지울 꾸밈말이 없으면 원문 제목을 그대로 쓰고 removedWords는 빈 배열로 둔다.
   - 조사·어미, 중립적인 설명 단어(예: 히트곡, 초소형, 일제히, 모두)는 꾸밈말이 아니므로 지우지 않는다.

[출력 필드]
1. factTitle: 원문 제목에서 C에 해당하는 말만 덜어낸 헤드라인. 남은 글자와 문장부호는 어순까지 원문 그대로 둔다(B-3). 문장을 새로 쓰거나 단어·문장부호를 바꾸거나 더하지 않는다.
   - 지울 꾸밈말이 없으면 factTitle은 원문 제목과 문장부호까지 똑같아야 한다.
2. factSummary: 원문 내용에 있는 사실만으로 만든 한국어 문장 1~3개. B의 규칙은 요약에도 똑같이 적용한다.
   - 원문에 서로 다른 사실이 3개 미만이면 문장도 그만큼만 쓴다. 문장 수를 채우려고 같은 사실을 반복하거나 새 문장을 만들지 않는다.
   - 원문 내용이 없으면 원문 제목의 사실만으로 1문장을 쓴다.
3. removedWords: 실제로 지운 C 해당 표현만 원문 표기 그대로(글자 하나도 바꾸지 말고, 해시(#) 기호 없이) 나열한다.
   - 제목에서 지운 말은 빠짐없이 적는다. 원문 제목에서 removedWords를 지우면 factTitle과 글자가 똑같아야 한다.
   - B에 해당하는 말은 절대 넣지 않는다. 원문에 없는 표현도 넣지 않는다. 없으면 빈 배열.

반드시 {"factTitle": string, "factSummary": string[], "removedWords": string[]} 형식의 JSON만 출력한다.`;

/** feedback: 이전 응답이 팩트 검증을 통과하지 못했을 때 고칠 점 (재요청용) */
export function buildUserPrompt(a: ArticleInput, feedback?: string[]): string {
  const lines = [
    `[언론사] ${a.pressName}`,
    `[원문 제목] ${a.title}`,
    `[원문 내용] ${a.summary || "(본문 요약 없음 — 제목에 있는 사실만 사용)"}`,
  ];
  if (feedback?.length) {
    lines.push("", "[이전 응답에서 고칠 점 — 규칙 B 위반. 아래를 고쳐 다시 작성하라]", ...feedback.map((f) => `- ${f}`));
  }
  return lines.join("\n");
}

/** 비교용 정규화: 공백·따옴표·말줄임표 차이를 무시한다. */
function normalizeForMatch(text: string): string {
  return text.replace(/[\s'"‘’“”`·…]/g, "").toLowerCase();
}

/**
 * LLM 응답 문자열을 엄격하게 검증해 FactResult로 변환한다. 형식이 틀리면 예외.
 * source(원문 제목+내용)를 주면, 원문에 실제로 없는 removedWords는 버린다.
 */
export function parseFactResult(raw: string, source?: string): FactResult {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) throw new Error("LLM 응답이 객체가 아님");
  const obj = data as Record<string, unknown>;

  const isStrArr = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((s) => typeof s === "string");

  if (typeof obj.factTitle !== "string" || !obj.factTitle.trim()) throw new Error("factTitle 누락");
  if (!isStrArr(obj.factSummary) || obj.factSummary.length === 0) throw new Error("factSummary 형식 오류");
  if (!isStrArr(obj.removedWords)) throw new Error("removedWords 형식 오류");

  const normalizedSource = source ? normalizeForMatch(source) : null;
  const removedWords = obj.removedWords
    .map((w) => w.replace(/^#/, "").trim())
    .filter(Boolean)
    .filter((w) => {
      if (normalizedSource === null) return true;
      const key = normalizeForMatch(w);
      return key.length > 0 && normalizedSource.includes(key);
    });

  const factSummary = obj.factSummary.map((s) => s.trim()).filter(Boolean).slice(0, 3);
  if (factSummary.length === 0) throw new Error("factSummary 형식 오류");

  return {
    factTitle: obj.factTitle.trim(),
    factSummary,
    removedWords: [...new Set(removedWords)],
  };
}

// ---------- Gemini ----------
let gemini: GoogleGenAI | null = null;

async function refineWithGemini(a: ArticleInput, feedback?: string[]): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");
  gemini ??= new GoogleGenAI({ apiKey });

  const res = await gemini.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    contents: buildUserPrompt(a, feedback),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          factTitle: { type: Type.STRING },
          factSummary: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            minItems: "1",
            maxItems: "3",
          },
          removedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["factTitle", "factSummary", "removedWords"],
        propertyOrdering: ["factTitle", "factSummary", "removedWords"],
      },
    },
  });
  if (!res.text) throw new Error("Gemini 응답이 비어 있음");
  return res.text;
}

// ---------- OpenAI ----------
let openai: OpenAI | null = null;

async function refineWithOpenAI(a: ArticleInput, feedback?: string[]): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY가 설정되지 않았습니다.");
  openai ??= new OpenAI({ apiKey });

  const res = await openai.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    temperature: 0.2,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(a, feedback) },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "fact_result",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            factTitle: { type: "string" },
            factSummary: { type: "array", items: { type: "string" } },
            removedWords: { type: "array", items: { type: "string" } },
          },
          required: ["factTitle", "factSummary", "removedWords"],
        },
      },
    },
  });
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error("OpenAI 응답이 비어 있음");
  return content;
}

export function getLlmProvider(): "gemini" | "openai" {
  return process.env.LLM_PROVIDER?.toLowerCase() === "openai" ? "openai" : "gemini";
}

/** 선택된 LLM 제공자의 API 키가 없으면 예외를 던진다 (배치 시작 전 사전 점검용). */
export function assertLlmConfigured(): void {
  const provider = getLlmProvider();
  const key = provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";
  if (!process.env[key]) {
    throw new Error(`${key}가 설정되지 않았습니다. (.env의 LLM_PROVIDER=${provider})`);
  }
}

/** 배치 전체를 중단해야 하는 오류 (남은 기사도 어차피 같은 이유로 실패함) */
export class LlmFatalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmFatalError";
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 재시도해도 소용없는 오류: 일일 할당량 소진, 모델 없음, 인증/권한 오류 */
function toFatalError(err: unknown): LlmFatalError | null {
  const msg = errorText(err);
  if (/PerDay|insufficient_quota/i.test(msg)) {
    return new LlmFatalError(
      "LLM 일일 무료 할당량을 모두 사용했습니다. 내일 다시 시도하거나 .env의 GEMINI_MODEL을 다른 모델로 바꿔 주세요.",
    );
  }
  if (/"code":\s*404|NOT_FOUND|model_not_found|no longer available/i.test(msg)) {
    return new LlmFatalError(
      `LLM 모델을 사용할 수 없습니다. .env의 모델 이름(GEMINI_MODEL/OPENAI_MODEL)을 확인해 주세요.`,
    );
  }
  if (/"code":\s*(401|403)|API_KEY_INVALID|PERMISSION_DENIED|invalid_api_key|Incorrect API key/i.test(msg)) {
    return new LlmFatalError("LLM API 키가 유효하지 않습니다. .env의 API 키를 확인해 주세요.");
  }
  return null;
}

/** 잠시 후 재시도하면 풀릴 수 있는 오류: 분당 한도(429), 과부하(5xx) */
function isTransientError(err: unknown): boolean {
  const msg = errorText(err);
  const status = (err as { status?: unknown })?.status;
  return (
    (typeof status === "number" && (status === 429 || status >= 500)) ||
    /"code":\s*(429|500|502|503|504)|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg)
  );
}

const RETRY_DELAYS_MS = [2_000, 5_000];
/** 서버가 알려준 대기 시간이 이보다 길면 따르지 않는다 (요청 전체가 너무 길어지지 않도록) */
const MAX_SERVER_RETRY_DELAY_MS = 60_000;

/**
 * 재시도 전 대기 시간. 분당 한도 초과(429)처럼 Gemini가 retryDelay("23s")를 알려주면
 * 그만큼 기다리고, 없으면 기본 대기 시간을 쓴다.
 */
function retryDelayMs(err: unknown, attempt: number): number {
  const match = errorText(err).match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (match) {
    const serverMs = Math.ceil(Number(match[1]) * 1000) + 500;
    if (serverMs <= MAX_SERVER_RETRY_DELAY_MS) return Math.max(serverMs, RETRY_DELAYS_MS[attempt]);
  }
  return RETRY_DELAYS_MS[attempt];
}

/** 재요청해도 원문의 사실을 지키지 못한 응답 (이 기사는 저장하지 않는다) */
export class FactCheckError extends Error {
  constructor(readonly violations: string[]) {
    super(`팩트 검증 실패: ${violations.join(" / ")}`);
    this.name = "FactCheckError";
  }
}

/**
 * 기사 1건을 팩트 정제한다.
 * - 말머리([속보]·(종합) 등)는 LLM에 보내기 전에 코드로 뗀다.
 * - 응답이 원문의 사실을 지웠거나 더했으면 고칠 점을 알려 주고 1회 재요청, 그래도 어기면 FactCheckError.
 * - "제거된 표현" 태그에서 사실·긴 구절·말머리를 걸러낸다.
 * 일시적 오류는 대기 후 최대 2회 재시도(분당 한도 초과 시 서버가 알려준 시간만큼 대기),
 * JSON 형식 오류는 즉시 1회 재시도.
 * 할당량 소진·모델 없음·인증 오류는 재시도 없이 LlmFatalError를 던진다.
 */
export async function refineArticle(article: ArticleInput): Promise<FactResult> {
  const a: ArticleInput = { ...article, title: stripHeadlineLabels(article.title) };
  const call = getLlmProvider() === "openai" ? refineWithOpenAI : refineWithGemini;
  let parseRetried = false;
  let transientRetries = 0;
  let feedback: string[] | undefined;
  for (;;) {
    try {
      const result = parseFactResult(await call(a, feedback), `${a.title}\n${a.summary}`);
      const violations = findFactViolations(a, result);
      if (violations.length > 0) {
        if (!feedback) {
          feedback = violations;
          continue;
        }
        throw new FactCheckError(violations);
      }
      return {
        factTitle: stripHeadlineLabels(result.factTitle),
        factSummary: result.factSummary,
        removedWords: filterRemovedWords(a, result).kept,
      };
    } catch (err) {
      const fatal = toFatalError(err);
      if (fatal) throw fatal;
      if (isTransientError(err) && transientRetries < RETRY_DELAYS_MS.length) {
        await new Promise((r) => setTimeout(r, retryDelayMs(err, transientRetries++)));
        continue;
      }
      if (err instanceof SyntaxError || (err instanceof Error && /형식 오류|누락|객체가 아님/.test(err.message))) {
        if (!parseRetried) {
          parseRetried = true;
          continue;
        }
      }
      throw err;
    }
  }
}
