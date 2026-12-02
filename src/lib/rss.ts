import Parser from "rss-parser";

export type RssFeed = { pressName: string; url: string };

export type RawArticle = {
  pressName: string;
  title: string;
  summary: string;
  url: string;
  /** 원문 기사 작성 시각 (RSS가 알려주지 않으면 null) */
  publishedAt: Date | null;
};

/** 수집 대상 언론사 RSS (SPEC F1) */
export const RSS_FEEDS: RssFeed[] = [
  { pressName: "연합뉴스", url: "https://www.yna.co.kr/rss/news.xml" },
  { pressName: "매일경제", url: "https://www.mk.co.kr/rss/30000001/" },
  { pressName: "경향신문", url: "https://www.khan.co.kr/rss/rssdata/total_news.xml" },
];

const parser = new Parser({
  timeout: 10_000,
  headers: { "User-Agent": "Mozilla/5.0 (compatible; TrimFact/1.0; RSS reader)" },
});

/** 중복 판정이 흔들리지 않도록 utm_* 추적 파라미터를 제거한다. */
function normalizeUrl(link: string): string {
  try {
    const url = new URL(link.trim());
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith("utm_")) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return link.trim();
  }
}

function clean(text: string | undefined): string {
  return (text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** RSS의 작성 시각(isoDate 우선, 없으면 pubDate). 해석할 수 없으면 null */
function parsePublishedAt(item: { isoDate?: string; pubDate?: string }): Date | null {
  const raw = item.isoDate ?? item.pubDate;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * 각 피드에서 최신 기사를 가져온다.
 * 피드 하나가 실패해도 나머지 피드는 계속 수집한다.
 */
export async function fetchLatestArticles(perFeed: number): Promise<RawArticle[]> {
  const results = await Promise.all(
    RSS_FEEDS.map(async (feed) => {
      try {
        const parsed = await parser.parseURL(feed.url);
        const articles: RawArticle[] = [];
        for (const item of parsed.items) {
          try {
            const title = clean(item.title);
            const url = item.link ? normalizeUrl(item.link) : "";
            if (!title || !url) continue;
            const summary = clean(item.contentSnippet ?? item.content ?? item.summary).slice(0, 1000);
            articles.push({ pressName: feed.pressName, title, summary, url, publishedAt: parsePublishedAt(item) });
            if (articles.length >= perFeed) break;
          } catch (err) {
            console.warn(`[rss] ${feed.pressName} 기사 파싱 실패, 건너뜀:`, err);
          }
        }
        return articles;
      } catch (err) {
        console.error(`[rss] ${feed.pressName} 피드 요청 실패:`, err);
        return [];
      }
    }),
  );
  return results.flat();
}
