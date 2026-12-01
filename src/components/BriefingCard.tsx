"use client";

import { useId, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import type { BriefingArticleDTO } from "@/lib/articles";

export default function BriefingCard({
  article,
  isNew = false,
}: {
  article: BriefingArticleDTO;
  isNew?: boolean;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const panelId = useId();

  return (
    <article
      className={`rounded-xl border bg-white p-5 shadow-sm dark:bg-neutral-900 ${
        isNew
          ? "border-emerald-500 ring-2 ring-emerald-500/20"
          : "border-black/10 dark:border-white/10"
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
          {article.pressName}
        </span>
        {isNew && (
          <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">
            NEW
          </span>
        )}
      </div>

      <h3 className="mt-2 text-lg font-bold leading-snug">{article.factTitle}</h3>

      <ul className="mt-3 space-y-1.5 text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
        {article.factSummary.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-emerald-600" aria-hidden />
            <span>{line}</span>
          </li>
        ))}
      </ul>

      {article.removedWords.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-neutral-500">제거된 표현</span>
          {article.removedWords.map((w) => (
            <span
              key={w}
              className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700 line-through decoration-red-400/60 dark:bg-red-950/60 dark:text-red-300"
            >
              #{w}
            </span>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-3 dark:border-white/10">
        <button
          type="button"
          onClick={() => setShowOriginal((v) => !v)}
          aria-expanded={showOriginal}
          aria-controls={panelId}
          className="flex items-center gap-1 text-sm text-neutral-600 hover:text-foreground dark:text-neutral-400"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform ${showOriginal ? "rotate-180" : ""}`}
            aria-hidden
          />
          원문 제목 비교
        </button>
        <a
          href={article.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        >
          원문 기사 보기
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </div>

      {showOriginal && (
        <dl id={panelId} className="mt-3 grid gap-2 rounded-lg bg-neutral-50 p-3 text-sm dark:bg-neutral-800/60">
          <div>
            <dt className="text-xs font-semibold text-red-600 dark:text-red-400">Before · 원문 제목</dt>
            <dd className="mt-0.5">{article.originalTitle}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">After · 팩트 헤드라인</dt>
            <dd className="mt-0.5">{article.factTitle}</dd>
          </div>
        </dl>
      )}
    </article>
  );
}
