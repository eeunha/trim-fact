import { prisma } from "./prisma";

export type BriefingArticleDTO = {
  id: number;
  briefingDate: string;
  pressName: string;
  originalTitle: string;
  factTitle: string;
  factSummary: string[];
  removedWords: string[];
  originalUrl: string;
  /** 원문 내용(RSS 요약문) — 이전에 저장된 기사는 null */
  originalSummary: string | null;
  /** 원문 기사 작성 시각 (ISO 문자열) — 이전에 저장된 기사는 null */
  publishedAt: string | null;
  createdAt: string;
};

export type BriefingsResponse = {
  date: string | null;
  dates: string[];
  articles: BriefingArticleDTO[];
};

function safeJsonArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** 브리핑이 존재하는 날짜 목록 (최신순) */
export async function getBriefingDates(): Promise<string[]> {
  const rows = await prisma.briefingArticle.findMany({
    distinct: ["briefingDate"],
    select: { briefingDate: true },
    orderBy: { briefingDate: "desc" },
  });
  return rows.map((r) => r.briefingDate);
}

/** 특정 날짜(없으면 가장 최신 날짜)의 브리핑 조회 */
export async function getBriefings(date?: string): Promise<BriefingsResponse> {
  const dates = await getBriefingDates();
  const target = date ?? dates[0] ?? null;
  if (!target) return { date: null, dates, articles: [] };

  const rows = await prisma.briefingArticle.findMany({
    where: { briefingDate: target },
    orderBy: { id: "desc" }, // 최신 수집 기사가 위로
  });

  return {
    date: target,
    dates,
    articles: rows.map((r) => ({
      ...r,
      factSummary: safeJsonArray(r.factSummary),
      removedWords: safeJsonArray(r.removedWords),
      publishedAt: r.publishedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
