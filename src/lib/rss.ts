import Parser from "rss-parser";
import { trimTruncatedSummary } from "./truncation";

export type RssFeed = {
  pressName: string;
  url: string;
  /** 설정하면 최근 N시간 안에 쓴 기사만 사용한다. (발행이 드문 매체가 오래된 기사로 채우지 않도록) */
  maxAgeHours?: number;
  /** 설정하면 대체 매체다. 해당 언론사의 최근 기사가 모자란 만큼만 대신 채운다. */
  substituteFor?: string;
};

/** 기사 요약(RSS 설명글)으로 쓰는 최대 글자 수 */
const MAX_SUMMARY_LENGTH = 1000;

export type RawArticle = {
  pressName: string;
  title: string;
  summary: string;
  url: string;
  /** 원문 기사 작성 시각 (RSS가 알려주지 않으면 null) */
  publishedAt: Date | null;
};

/**
 * 수집 대상 언론사 RSS (SPEC F1) — 보수·진보·통신사를 섞고, 설명글이 길고 잘리지 않는 피드를 골랐다.
 * 근거: docs/benchmark/rss-summary-limits-report.md
 */
export const RSS_FEEDS: RssFeed[] = [
  { pressName: "동아일보", url: "https://rss.donga.com/total.xml" },
  { pressName: "경향신문", url: "https://www.khan.co.kr/rss/rssdata/total_news.xml" },
  { pressName: "국민일보", url: "https://www.kmib.co.kr/rss/data/kmibRssAll.xml" },
  // 뉴스타파는 하루 1~2건만 올라오므로 최근 24시간 기사만 쓰고, 모자라면 미디어오늘이 채운다.
  { pressName: "뉴스타파", url: "https://newstapa.org/rss", maxAgeHours: 24 },
  { pressName: "뉴시스", url: "https://newsis.com/RSS/sokbo.xml" },
  { pressName: "미디어오늘", url: "http://www.mediatoday.co.kr/rss/allArticle.xml", substituteFor: "뉴스타파" },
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

const NAMED_ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };

/** 이중으로 인코딩된 HTML 문자 코드(&nbsp; &amp; &#39; 등)를 원래 글자로 되돌린다. */
function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#")) {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function clean(text: string | undefined): string {
  return decodeEntities((text ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** 뉴시스 설명글 끝에 붙는 서명 ("◎공감언론 뉴시스 기자이메일") — 기사 내용이 아니므로 뗀다. */
const SIGNATURE_TAIL = /\s*◎?\s*공감언론\s*뉴시스[\s\S]*$/;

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
            const publishedAt = parsePublishedAt(item);
            if (feed.maxAgeHours && publishedAt && Date.now() - publishedAt.getTime() > feed.maxAgeHours * 3_600_000) {
              continue;
            }
            // 잘린 설명글의 끊긴 마지막 조각은 떼고 온전한 문장만 쓴다.
            const summary = trimTruncatedSummary(
              clean(item.contentSnippet ?? item.content ?? item.summary).replace(SIGNATURE_TAIL, ""),
              MAX_SUMMARY_LENGTH,
            );
            articles.push({ pressName: feed.pressName, title, summary, url, publishedAt });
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
