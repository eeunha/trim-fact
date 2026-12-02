import { lettersOnly } from "./factCheck";

/** "2026-12-01" → "12월 1일" */
function monthDay(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일`;
}

/**
 * 브리핑 위에 보여 주는 한 줄 통계 문구.
 * 카드에 "제거된 표현" 태그가 보이는 기사(특수문자뿐인 표현은 제외)를 센다.
 * 오늘 브리핑이면 "오늘", 이전 날짜면 "12월 1일"처럼 날짜로 부른다.
 */
export function describeBriefingStats(
  date: string,
  today: string,
  removedWordsPerArticle: string[][],
): string | null {
  const total = removedWordsPerArticle.length;
  if (total === 0) return null;
  const trimmed = removedWordsPerArticle.filter((words) => words.some((w) => lettersOnly(w) !== "")).length;
  const label = date === today ? "오늘 브리핑" : `${monthDay(date)} 브리핑`;
  return trimmed > 0
    ? `${label} ${total}건 중 ${trimmed}건에서 표현을 덜어냈어요.`
    : `${label} ${total}건 모두 덜어낼 표현이 없어 원문 표현 그대로 요약했어요.`;
}
