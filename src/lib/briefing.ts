import { prisma } from "./prisma";
import { todayKST } from "./date";
import { fetchLatestArticles, RSS_FEEDS, type RawArticle } from "./rss";
import { assertLlmConfigured, LlmFatalError, refineArticle } from "./llm";

export type GenerateResult = {
  briefingDate: string;
  fetched: number;
  created: number;
  skipped: number;
  failed: number;
  errors: string[];
};

function maxArticles(): number {
  const n = Number(process.env.MAX_ARTICLES ?? 8);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 20) : 8;
}

// 수동 버튼과 스케줄러가 동시에 실행되지 않도록 하는 프로세스 내 잠금
let running: Promise<GenerateResult> | null = null;

/** RSS 수집 → LLM 팩트 정제 → DB 저장. 이미 실행 중이면 진행 중인 작업 결과를 공유한다. */
export function generateBriefing(): Promise<GenerateResult> {
  running ??= runPipeline().finally(() => {
    running = null;
  });
  return running;
}

/** 언론사별 큐를 번갈아 가며 최대 limit 건을 고른다. */
function pickRoundRobin(articles: RawArticle[], limit: number): RawArticle[] {
  const byPress = new Map<string, RawArticle[]>();
  for (const a of articles) {
    const list = byPress.get(a.pressName) ?? [];
    list.push(a);
    byPress.set(a.pressName, list);
  }
  const queues = [...byPress.values()];
  const picked: RawArticle[] = [];
  while (picked.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.length < limit) picked.push(next);
    }
  }
  return picked;
}

async function runPipeline(): Promise<GenerateResult> {
  assertLlmConfigured();
  const briefingDate = todayKST();
  const limit = maxArticles();
  const result: GenerateResult = {
    briefingDate,
    fetched: 0,
    created: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  // 피드별로 넉넉히 가져온 뒤 이미 저장된 URL(중복)은 제외한다.
  const perFeed = Math.ceil(limit / RSS_FEEDS.length) + 5;
  const raw = await fetchLatestArticles(perFeed);
  result.fetched = raw.length;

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

  // 기사 단위 try-catch: 한 건이 실패해도 다음 기사로 넘어간다.
  // 단, 할당량 소진처럼 남은 기사도 모두 실패할 오류면 즉시 중단한다.
  const picked = pickRoundRobin(fresh, limit);
  for (const [index, article] of picked.entries()) {
    try {
      const fact = await refineArticle(article);
      await prisma.briefingArticle.create({
        data: {
          briefingDate,
          pressName: article.pressName,
          originalTitle: article.title,
          factTitle: fact.factTitle,
          factSummary: JSON.stringify(fact.factSummary),
          removedWords: JSON.stringify(fact.removedWords),
          originalUrl: article.url,
        },
      });
      result.created++;
    } catch (err) {
      if (err instanceof LlmFatalError) {
        result.failed += picked.length - index;
        result.errors.unshift(err.message);
        console.error(`[briefing] 배치 중단: ${err.message}`);
        break;
      }
      result.failed++;
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`${article.pressName} "${article.title.slice(0, 30)}": ${msg}`);
      console.error(`[briefing] 기사 처리 실패, 건너뜀 (${article.url}):`, msg);
    }
  }

  console.log(
    `[briefing] ${briefingDate} 완료 — 생성 ${result.created}, 중복 제외 ${result.skipped}, 실패 ${result.failed}`,
  );
  return result;
}
