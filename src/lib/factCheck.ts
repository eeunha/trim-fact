/**
 * 팩트 보존 검증 — LLM의 판단을 그대로 믿지 않고 코드로 한 번 더 확인한다.
 *
 * 1) 말머리 제거: [속보]·(종합) 같은 표시는 종류가 정해져 있으므로 LLM에 맡기지 않고 코드로 뗀다.
 * 2) 사실 누락 검사: 원문 제목의 숫자·사건 표현·큰따옴표 발언이 팩트 제목에서 사라졌거나,
 *    원문에 없는 숫자가 생겼거나, 제목에서 태그 말고 다른 글자까지 바뀌었으면 위반으로 본다.
 *    (위반 시 LLM에 고칠 점을 알려 주고 재요청)
 * 3) 태그 정리: "제거된 표현"에 사실(숫자·사건 표현·발언)이나 긴 구절이 섞여 있으면 태그에서 뺀다.
 * 4) 잘린 요약 검사: 요약 줄이 말줄임표(.. … ···)로 끝나면 끊긴 문장을 옮긴 것이므로 위반으로 본다.
 */

import { TRUNCATION_MARK } from "./truncation";

/** 말머리로 보는 표시 — 감정 표현이 아니라 언론사의 분류·버전 표시라서 태그로 보여주지 않는다. */
const HEADLINE_LABEL =
  /^(?:속보|단독|종합|종합\s*\d+\s*보|\d+\s*보|포토|포토뉴스|사진|영상|그래픽|사이테크\s*\+)$/;
/** 괄호로 감싼 짧은 구절: [속보], (종합2보), 【단독】, <포토> */
const BRACKETED = /[[(【<〈]\s*([^\])】>〉]{1,12}?)\s*[\])】>〉]/g;

/**
 * 감정 표현이 아니라 사건 자체를 뜻하는 말. 원문 제목에 있으면 팩트 제목에도 남아 있어야 하고,
 * "제거된 표현" 태그에 들어가면 안 된다.
 */
export const PROTECTED_TERMS = [
  "사망", "부상", "실종", "피습", "살인", "폭행", "성폭행", "공격", "테러", "화재", "사고",
  "체포", "구속", "기소", "실형", "징역", "벌금", "혐의", "의혹", "논란", "수사", "압수수색",
  "승리", "패배", "탈락", "퇴장", "별세", "사퇴", "해임",
];

/** 태그로 인정하는 제거 표현의 최대 어절 수 — 꾸밈말·과장 비교 구절은 보통 1~3어절이다. */
const MAX_REMOVED_WORD_EOJEOL = 3;

/** 글자·숫자만 남긴다 — 공백·따옴표·괄호·문장부호 차이는 비교에서 무시한다. */
export function lettersOnly(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}

/** "[속보]", "(종합)" 같은 말머리를 제목에서 뗀다. 괄호 안이 말머리가 아니면 그대로 둔다. */
export function stripHeadlineLabels(title: string): string {
  return title
    .replace(BRACKETED, (whole, inner: string) => (HEADLINE_LABEL.test(inner.trim()) ? " " : whole))
    .replace(/\s+/g, " ")
    .trim();
}

export function isHeadlineLabel(word: string): boolean {
  return HEADLINE_LABEL.test(word.replace(/[[\]()【】<>〈〉\s]/g, ""));
}

// 큰따옴표만 "발언"으로 보호한다. 작은따옴표는 '찬바람'처럼 과장된 비유를 감쌀 때도 많아서 보호하지 않는다.
// (작은따옴표 안의 사실 — '12골', '32강 퇴장' — 은 숫자·사건 표현 검사가 지킨다)
const DOUBLE_QUOTED = /["“”]([^"“”]+)["“”]/g;
const NUMBER = /\d+(?:[.,]\d+)*/g;

function quotedSegments(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((m) => m[1].trim()).filter((s) => lettersOnly(s) !== "");
}

function numbersIn(text: string): string[] {
  return [...new Set([...text.matchAll(NUMBER)].map((m) => lettersOnly(m[0])))];
}

type Source = { title: string; summary: string };
type Refined = { factTitle: string; factSummary: string[]; removedWords: string[] };

/**
 * 원문의 사실이 빠졌거나 원문에 없는 사실이 더해졌는지 검사한다.
 * 반환값은 LLM에 그대로 돌려줄 수 있는 "고칠 점" 문장 목록 (비어 있으면 통과).
 */
export function findFactViolations(source: Source, result: Refined): string[] {
  const violations: string[] = [];
  const title = source.title;
  const factTitle = lettersOnly(result.factTitle);
  const sourceAll = lettersOnly(`${source.title} ${source.summary}`);
  const output = `${result.factTitle} ${result.factSummary.join(" ")}`;

  for (const n of numbersIn(title)) {
    if (!factTitle.includes(n)) violations.push(`원문 제목의 숫자 "${n}"이(가) factTitle에서 빠졌다.`);
  }
  for (const n of numbersIn(output)) {
    if (!sourceAll.includes(n)) violations.push(`원문에 없는 숫자 "${n}"이(가) 추가되었다.`);
  }
  for (const term of PROTECTED_TERMS) {
    if (title.includes(term) && !factTitle.includes(term)) {
      violations.push(`사건을 뜻하는 말 "${term}"이(가) factTitle에서 빠졌다.`);
    }
  }

  const factQuoted = new Set(quotedSegments(result.factTitle, DOUBLE_QUOTED).map(lettersOnly));
  for (const q of quotedSegments(title, DOUBLE_QUOTED)) {
    if (!factQuoted.has(lettersOnly(q))) {
      violations.push(`큰따옴표 발언 "${q}"을(를) 큰따옴표째 한 글자도 바꾸지 않고 factTitle에 남겨야 한다.`);
    }
  }

  for (const line of result.factSummary) {
    if (TRUNCATION_MARK.test(line.trim())) {
      violations.push(
        `factSummary 줄 "${line.slice(-20)}"이(가) 말줄임표로 끝난다. 끊긴 문장은 쓰지 말고, 완결된 문장만 원문 그대로 덜어내 쓴다.`,
      );
    }
  }

  // "덜어내기만" 검사: factTitle은 원문 제목에서 태그로 보여줄 표현만 지운 것이어야 한다.
  // (제목은 바뀌었는데 태그가 없거나, 태그 말고도 글자가 바뀌었으면 위반 — 화면의 태그와 제목이 항상 맞도록)
  const { kept } = filterRemovedWords(source, result);
  if (trimmedTitleKey(title, kept) !== factTitle) {
    violations.push(
      "factTitle은 원문 제목에서 removedWords에 적은 표현만 지운 결과여야 한다. " +
        "제목에서 지운 말(붙은 조사 포함)은 빠짐없이 removedWords에 적고, 나머지 글자는 바꾸거나 더하지 않는다. (문장부호도 원문 그대로 둔다)",
    );
  }
  return [...new Set(violations)];
}

/** 원문 제목에서 태그 표현을 지웠을 때 남는 글자 (문장부호·공백 무시) */
function trimmedTitleKey(title: string, removed: string[]): string {
  let rest = lettersOnly(title);
  for (const key of removed.map(lettersOnly).sort((a, b) => b.length - a.length)) {
    const i = rest.indexOf(key);
    if (i >= 0) rest = rest.slice(0, i) + rest.slice(i + key.length);
  }
  return rest;
}

export type DroppedWord = { word: string; reason: string };

/** "제거된 표현" 중 실제로는 사실이거나 꾸밈말로 보기 어려운 것을 걸러낸다. */
export function filterRemovedWords(
  source: Source,
  result: Refined,
): { kept: string[]; dropped: DroppedWord[] } {
  const quoted = quotedSegments(`${source.title} ${source.summary}`, DOUBLE_QUOTED).map(lettersOnly);
  const output = lettersOnly(`${result.factTitle} ${result.factSummary.join(" ")}`);

  const kept: string[] = [];
  const dropped: DroppedWord[] = [];
  for (const word of result.removedWords) {
    const key = lettersOnly(word);
    let reason: string | null = null;
    if (!key) reason = "특수문자뿐";
    else if (isHeadlineLabel(word)) reason = "말머리";
    else if (/\d/.test(word)) reason = "숫자 포함";
    else if (PROTECTED_TERMS.some((t) => word.includes(t))) reason = "사건 표현";
    else if (word.trim().split(/\s+/).length > MAX_REMOVED_WORD_EOJEOL) reason = "너무 긴 구절";
    else if (quoted.some((q) => q.includes(key))) reason = "따옴표 발언 속 표현";
    else if (output.includes(key)) reason = "실제로는 지워지지 않음";

    if (reason) dropped.push({ word, reason });
    // 태그에 붙어 온 앞뒤 문장부호는 뗀다: "굴욕," → "굴욕", "‘찬바람’" → "찬바람"
    else kept.push(word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
  }
  return { kept: [...new Set(kept)], dropped };
}
