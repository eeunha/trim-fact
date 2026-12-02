import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { todayKST } from "./date";
import { fetchLatestArticles, RSS_FEEDS, type RawArticle } from "./rss";
import { assertLlmConfigured, LlmFatalError, refineArticle } from "./llm";

export type GenerateResult = {
  briefingDate: string;
  /** skipIfExists 모드에서 오늘 브리핑이 이미 있어 아무것도 하지 않았는지 */
  alreadyExists: boolean;
  fetched: number;
  created: number;
  /** 이번 실행에서 새로 저장된 기사 id (화면에서 NEW 표시용) */
  createdIds: number[];
  skipped: number;
  failed: number;
  errors: string[];
};

export type GenerateOptions = {
  /** 오늘 날짜 브리핑이 이미 있으면 건너뛴다 (자동 스케줄 실행용 — 하루 한 번 보장) */
  skipIfExists?: boolean;
};

/** LLM 동시 호출 수 — Gemini 무료 티어 분당 15회 한도 안에서 안전한 값 */
const CONCURRENCY = 3;

function maxArticles(): number {
  const n = Number(process.env.MAX_ARTICLES ?? 10);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 20) : 10;
}

/** 언론사당 뽑는 기사 수 */
const PER_PRESS_LIMIT = 2;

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

// 같은 서버 프로세스 안에서 동시에 실행되지 않도록 하는 잠금.
// (서버리스에서 인스턴스가 여러 개 떠도 originalUrl UNIQUE 제약이 중복 저장을 막는다)
let running: Promise<GenerateResult> | null = null;

/** RSS 수집 → LLM 팩트 정제 → DB 저장. 이미 실행 중이면 진행 중인 작업 결과를 공유한다. */
export function generateBriefing(options: GenerateOptions = {}): Promise<GenerateResult> {
  running ??= runPipeline(options).finally(() => {
    running = null;
  });
  return running;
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

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

async function runPipeline({ skipIfExists = false }: GenerateOptions): Promise<GenerateResult> {
  const briefingDate = todayKST();
  const result: GenerateResult = {
    briefingDate,
    alreadyExists: false,
    fetched: 0,
    created: 0,
    createdIds: [],
    skipped: 0,
    failed: 0,
    errors: [],
  };

  if (skipIfExists) {
    const count = await prisma.briefingArticle.count({ where: { briefingDate } });
    if (count > 0) {
      result.alreadyExists = true;
      console.log(`[briefing] ${briefingDate} 브리핑이 이미 있음(${count}건) — 건너뜀`);
      return result;
    }
  }

  assertLlmConfigured();
  const limit = maxArticles();

  // 피드별로 넉넉히 가져온 뒤 이미 저장된 URL(중복)은 제외한다.
  const startedAt = Date.now();
  const perFeed = PER_PRESS_LIMIT + 5;
  const raw = await fetchLatestArticles(perFeed);
  result.fetched = raw.length;
  const rssMs = Date.now() - startedAt;

  const existing = await prisma.briefingArticle.findMany({
    where: { originalUrl: { in: raw.map((r) => r.url) } },
    select: { originalUrl: true },
  });
  const seen = new Set(existing.map((e) => e.originalUrl));
  const fresh = raw.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
  result.skipped = raw.length - fresh.length;

  // 기사는 1건씩 따로 LLM에 보내되, 최대 CONCURRENCY건을 동시에 처리한다.
  // (묶음 호출 대비 장애 격리 유지 + 순차 대비 약 2배 빠름 — docs/benchmark 실험 근거)
  // 기사 단위 try-catch: 한 건이 실패해도 다음 기사로 넘어간다.
  // 단, 할당량 소진처럼 남은 기사도 모두 실패할 오류면 새 기사 처리를 멈춘다.
  const picked = pickRoundRobin(fresh, limit, pressQuotas(raw));
  let nextIndex = 0;
  let fatal: LlmFatalError | null = null;

  const worker = async () => {
    while (!fatal && nextIndex < picked.length) {
      const article = picked[nextIndex++];
      await processArticle(article);
    }
  };

  const processArticle = async (article: RawArticle) => {
    try {
      const fact = await refineArticle(article);
      const saved = await prisma.briefingArticle.create({
        data: {
          briefingDate,
          pressName: article.pressName,
          originalTitle: article.title,
          factTitle: fact.factTitle,
          factSummary: JSON.stringify(fact.factSummary),
          removedWords: JSON.stringify(fact.removedWords),
          originalUrl: article.url,
          originalSummary: article.summary || null,
          publishedAt: article.publishedAt,
        },
      });
      result.created++;
      result.createdIds.push(saved.id);
    } catch (err) {
      if (err instanceof LlmFatalError) {
        result.failed++;
        if (!fatal) {
          fatal = err;
          result.errors.unshift(err.message);
          console.error(`[briefing] 배치 중단: ${err.message}`);
        }
        return;
      }
      if (isUniqueViolation(err)) {
        // 동시에 실행된 다른 인스턴스가 먼저 저장한 기사
        result.skipped++;
        return;
      }
      result.failed++;
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`${article.pressName} "${article.title.slice(0, 30)}": ${msg}`);
      console.error(`[briefing] 기사 처리 실패, 건너뜀 (${article.url}):`, msg);
    }
  };

  const refineStartedAt = Date.now();
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, picked.length) }, worker));
  // 중단 오류로 아예 시작하지 못한 기사도 실패로 집계한다.
  result.failed += picked.length - nextIndex;
  const refineMs = Date.now() - refineStartedAt;

  console.log(
    `[briefing] ${briefingDate} 완료 — 생성 ${result.created}, 중복 제외 ${result.skipped}, 실패 ${result.failed}` +
      ` | 소요: 전체 ${Date.now() - startedAt}ms (RSS 수집 ${rssMs}ms, LLM 정제·저장 ${refineMs}ms, 동시 ${CONCURRENCY}건)`,
  );
  return result;
}
