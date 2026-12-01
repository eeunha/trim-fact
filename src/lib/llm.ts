import { GoogleGenAI, Type } from "@google/genai";
import OpenAI from "openai";

export type FactResult = {
  factTitle: string;
  factSummary: string[];
  removedWords: string[];
};

export type ArticleInput = { pressName: string; title: string; summary: string };

export const SYSTEM_PROMPT = `당신은 뉴스 기사에서 감정적 수식어만 걷어내는 팩트 정제 편집자다.
당신의 작업은 "덜어내기"뿐이다. 원문에 없는 정보를 더하는 것도, 원문의 사실을 빼는 것도 금지된다.

[절대 규칙]
A. 추가 금지: 원문 제목과 원문 내용에 적혀 있지 않은 사실·해석·배경·추측·연결 문장을 절대 쓰지 않는다.
   - 원문에 없는 날짜, 장소, 숫자, 인물, 원인, 결과, 평가를 만들어 내지 않는다.
   - "해당 일정은 순차적으로 진행되었다", "수사가 진행되었다"처럼 내용 없는 채우기 문장을 쓰지 않는다.
B. 사실 보존: 누가·언제·어디서·무엇을·어떻게·왜에 해당하는 사실과 수치, 고유명사는 지우지 않는다.
   - 기관·인물이 밝힌 공식 판단이나 발언(예: 농식품부가 "부적절한 행위"로 판단)은 사실이므로 "○○는 ~라고 밝혔다" 형태로 유지한다.
   - "논란", "의혹", "혐의", "수사", "기소"처럼 사건의 상태를 나타내는 말은 사실이므로 지우지 않는다.
C. 제거 대상은 기자의 감정적·주관적·선동적 수식어뿐이다.
   - 예: 충격, 경악, 초비상, 폭락, 역대급, 작심, 총공세, 매직, 거침없는, 결국, 무려, 발칵, 날벼락, [속보] 같은 말머리.
   - 조사·어미·수량 표현(예: "하루에", "된", "170억건")은 감정 표현이 아니므로 제거 대상으로 분류하지 않는다.

[출력 필드]
1. factTitle: 원문 제목에서 제거 대상만 덜어낸 건조한 한국어 헤드라인. 원문 제목에 없는 정보는 넣지 않는다.
   - 누군가의 발언·주장을 인용한 부분은 사실처럼 보이지 않도록 따옴표를 유지하거나 "○○, ~ 촉구/요구/주장" 형태로 발언 주체를 남긴다.
   - 강조용 따옴표, 말줄임표, 물음표, 감탄 표현은 쓰지 않는다. 문장 부호를 지워 단어만 나열하지 말고 쉼표로 자연스럽게 끊는다.
2. factSummary: 원문 내용에 있는 사실만으로 만든 한국어 문장 1~3개.
   - 원문에 서로 다른 사실이 3개 미만이면 문장도 그만큼만 쓴다. 문장 수를 채우려고 같은 사실을 반복하거나 새 문장을 만들지 않는다.
   - 원문 내용이 없으면 원문 제목의 사실만으로 1문장을 쓴다.
3. removedWords: 원문 제목/내용에 실제로 등장한 제거 대상 표현을 원문 표기 그대로(글자 하나도 바꾸지 말고, 해시(#) 기호 없이) 나열한다.
   - B에서 보존하기로 한 사실 표현은 넣지 않는다. 원문에 없는 표현도 넣지 않는다. 없으면 빈 배열.

반드시 {"factTitle": string, "factSummary": string[], "removedWords": string[]} 형식의 JSON만 출력한다.`;

export function buildUserPrompt(a: ArticleInput): string {
  return [
    `[언론사] ${a.pressName}`,
    `[원문 제목] ${a.title}`,
    `[원문 내용] ${a.summary || "(본문 요약 없음 — 제목에 있는 사실만 사용)"}`,
  ].join("\n");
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

async function refineWithGemini(a: ArticleInput): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");
  gemini ??= new GoogleGenAI({ apiKey });

  const res = await gemini.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    contents: buildUserPrompt(a),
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

async function refineWithOpenAI(a: ArticleInput): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY가 설정되지 않았습니다.");
  openai ??= new OpenAI({ apiKey });

  const res = await openai.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    temperature: 0.2,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(a) },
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

/**
 * 기사 1건을 팩트 정제한다.
 * 일시적 오류는 대기 후 최대 2회 재시도(분당 한도 초과 시 서버가 알려준 시간만큼 대기),
 * JSON 형식 오류는 즉시 1회 재시도.
 * 할당량 소진·모델 없음·인증 오류는 재시도 없이 LlmFatalError를 던진다.
 */
export async function refineArticle(a: ArticleInput): Promise<FactResult> {
  const call = getLlmProvider() === "openai" ? refineWithOpenAI : refineWithGemini;
  let parseRetried = false;
  for (let attempt = 0; ; attempt++) {
    try {
      return parseFactResult(await call(a), `${a.title}\n${a.summary}`);
    } catch (err) {
      const fatal = toFatalError(err);
      if (fatal) throw fatal;
      if (isTransientError(err) && attempt < RETRY_DELAYS_MS.length) {
        await new Promise((r) => setTimeout(r, retryDelayMs(err, attempt)));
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
