import { lettersOnly } from "./factCheck";

export type Excerpt = {
  before: string;
  /** 지운 표현이 원문 내용에 적혀 있던 모습 그대로 */
  match: string;
  after: string;
  /** 앞/뒤가 잘려 나갔는지 (화면에서 … 표시용) */
  cutBefore: boolean;
  cutAfter: boolean;
};

/**
 * 원문 내용에서 word가 있는 자리를 앞뒤 context자와 함께 잘라 낸다.
 * 공백·따옴표 같은 문장부호가 달라도 찾을 수 있도록 글자·숫자만 이어 붙여 비교한 뒤 원래 위치로 되돌린다.
 * 찾지 못하면 null.
 */
export function findExcerpt(text: string, word: string, context = 20): Excerpt | null {
  const key = lettersOnly(word);
  if (!key) return null;

  // 글자·숫자만 이어 붙인 문자열(joined)과, 그 각 문자가 원문의 어디에 있었는지의 대응표
  let joined = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let index = 0;
  for (const ch of text) {
    const next = index + ch.length;
    if (/[\p{L}\p{N}]/u.test(ch)) {
      const lower = ch.toLowerCase();
      joined += lower;
      for (let i = 0; i < lower.length; i++) {
        starts.push(index);
        ends.push(next);
      }
    }
    index = next;
  }

  const at = joined.indexOf(key);
  if (at < 0) return null;
  const matchStart = starts[at];
  const matchEnd = ends[at + key.length - 1];
  const from = Math.max(0, matchStart - context);
  const to = Math.min(text.length, matchEnd + context);

  return {
    before: text.slice(from, matchStart).trimStart(),
    match: text.slice(matchStart, matchEnd),
    after: text.slice(matchEnd, to).trimEnd(),
    cutBefore: from > 0,
    cutAfter: to < text.length,
  };
}
