/** 말줄임표로 끝나는지: "..", "...", "…", "···"(가운뎃점 3개) */
export const TRUNCATION_MARK = /(?:\.{2,}|…+|⋯+|·{3,})\s*$/;

/**
 * 문장 끝: 마침표·물음표·느낌표 (뒤에 닫는 따옴표·괄호가 올 수 있음).
 * 뒤에 공백이나 글 끝이 오거나, 공백 없이 다음 문장이 붙어 있어도("증명했다.특히") 문장 끝으로 본다.
 * 단, "1.060"처럼 숫자 사이의 점은 제외한다.
 */
const SENTENCE_END = /[.!?]["'”’)」』\]]*(?=\s|$|[^\d\s.])/g;

/**
 * RSS 설명글은 기사 앞부분을 일정 길이에서 잘라 준다. ("…취임한 나 대표는 이날 공..")
 * 말줄임표를 붙이는 매체도 있고, 아무 표시 없이 글자 수에서 그냥 자르는 매체도 있다.
 * 끊긴 마지막 조각이 요약에 섞이지 않도록, 마지막 문장 끝까지만 남기고 그 뒤는 버린다.
 * - 온전한 문장이 하나도 없으면 빈 문자열을 돌려준다. (이 경우 제목만으로 요약한다)
 * - 이미 문장 끝에서 끝나는 설명글은 그대로 돌려준다.
 */
export function trimTruncatedSummary(text: string, maxLength: number): string {
  let t = text.trim();
  if (t.length > maxLength) t = t.slice(0, maxLength);
  t = t.replace(TRUNCATION_MARK, "").trimEnd();

  let end = -1;
  for (const m of t.matchAll(SENTENCE_END)) end = m.index + m[0].length;
  return end > 0 ? t.slice(0, end).trim() : "";
}
