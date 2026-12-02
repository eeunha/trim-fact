import { RSS_FEEDS, type RawArticle } from "./rss";

/** 언론사당 뽑는 기사 수 */
export const PER_PRESS_LIMIT = 2;

/**
 * 언론사별 배정 건수. 대체 매체는 원래 언론사의 최근 기사가 모자란 만큼만 받는다.
 * (원래 언론사 기사를 중복 제외 전 기준으로 세므로, 이미 저장된 기사 때문에 대체 매체가 끼어들지 않는다)
 */
function pressQuotas(raw: RawArticle[]): Map<string, number> {
  const count = (press: string) => raw.filter((a) => a.pressName === press).length;
  return new Map(
    RSS_FEEDS.map((f) => [
      f.pressName,
      f.substituteFor ? Math.max(0, PER_PRESS_LIMIT - count(f.substituteFor)) : PER_PRESS_LIMIT,
    ]),
  );
}


/** 언론사별 큐(배정 건수까지만)를 번갈아 가며 최대 limit 건을 고른다. */
function pickRoundRobin(articles: RawArticle[], limit: number, quotas: Map<string, number>): RawArticle[] {
  const byPress = new Map<string, RawArticle[]>();
  for (const a of articles) {
    const list = byPress.get(a.pressName) ?? [];
    list.push(a);
    byPress.set(a.pressName, list);
  }
  const queues = [...byPress.entries()].map(([press, list]) => list.slice(0, quotas.get(press) ?? PER_PRESS_LIMIT));
  const picked: RawArticle[] = [];
  while (picked.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.length < limit) picked.push(next);
    }
  }
  return picked;
}


/**
 * 이번에 처리할 기사를 고른다.
 * @param raw 이미 저장된 기사를 빼기 전의 전체 수집분 (대체 매체의 배정 건수를 세는 기준)
 * @param fresh 이미 저장된 URL을 뺀 기사
 */
export function pickArticles(raw: RawArticle[], fresh: RawArticle[], limit: number): RawArticle[] {
  return pickRoundRobin(fresh, limit, pressQuotas(raw));
}
