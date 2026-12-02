"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  Loader2,
  Lock,
  Newspaper,
  RefreshCw,
  Scissors,
} from "lucide-react";
import type { BriefingsResponse } from "@/lib/articles";
import { describeBriefingStats } from "@/lib/briefingStats";
import { todayKST } from "@/lib/date";
import BriefingCard from "./BriefingCard";
import ScrollToTopButton from "./ScrollToTopButton";

type GenerateSummary = {
  created: number;
  createdIds?: number[];
  skipped: number;
  failed: number;
  errors?: string[];
  error?: string;
};

function formatKoreanDate(date: string): string {
  const d = new Date(`${date}T00:00:00+09:00`);
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(d);
}

export default function Dashboard({
  data,
  loadError,
}: {
  data: BriefingsResponse;
  loadError: string | null;
}) {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // 방금 수동 생성으로 추가된 기사 id — 카드에 NEW 표시
  const [newIds, setNewIds] = useState<Set<number>>(() => new Set());

  const selectDate = (date: string) => {
    startTransition(() => router.push(`/?date=${date}`));
  };

  // 수동 생성은 관리자 비밀번호로 잠근다. 한 번 맞으면 이 화면을 닫기 전까지 기억한다.
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [verifiedPassword, setVerifiedPassword] = useState<string | null>(null);

  const onGenerateClick = () => {
    if (verifiedPassword) void generate(verifiedPassword);
    else {
      setNotice(null);
      setAskPassword(true);
    }
  };

  const generate = async (pw: string) => {
    setGenerating(true);
    setNotice(null);
    try {
      const res = await fetch("/api/briefings/generate", {
        method: "POST",
        headers: { "x-admin-password": pw },
      });
      const body = (await res.json()) as GenerateSummary;
      if (res.status === 401) {
        setVerifiedPassword(null);
        setAskPassword(true);
      }
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setVerifiedPassword(pw);
      setAskPassword(false);
      setPassword("");

      const parts = [`새 기사 ${body.created}건 생성`];
      if (body.skipped) parts.push(`중복 ${body.skipped}건 제외`);
      if (body.failed) parts.push(`실패 ${body.failed}건`);
      const firstError = body.created === 0 && body.errors?.[0] ? ` — ${body.errors[0]}` : "";
      setNotice({
        kind: body.created === 0 && body.failed > 0 ? "error" : "ok",
        text: parts.join(" · ") + firstError,
      });
      setNewIds(new Set(body.createdIds ?? []));
      // 새 기사는 목록 맨 위에 붙으므로 화면도 맨 위로 올린다.
      window.scrollTo({ top: 0, behavior: "smooth" });
      // 최신 날짜(오늘)로 이동해 갱신된 브리핑을 보여준다.
      startTransition(() => {
        router.push("/");
        router.refresh();
      });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "브리핑 생성 실패" });
    } finally {
      setGenerating(false);
    }
  };

  const stats = data.date
    ? describeBriefingStats(
        data.date,
        todayKST(),
        data.articles.map((a) => a.removedWords),
      )
    : null;

  return (
    <div className="flex-1">
      <header className="sticky top-0 z-10 border-b border-black/10 bg-background/90 backdrop-blur dark:border-white/10">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex w-full items-center justify-center gap-2 sm:mr-auto sm:w-auto sm:justify-start">
            <Scissors className="h-6 w-6 text-emerald-600 sm:h-[22px] sm:w-[22px]" aria-hidden />
            <h1 className="text-2xl font-bold tracking-tight sm:text-xl">TrimFact</h1>
            <span className="hidden text-[13px] text-neutral-500 sm:inline">팩트만 남긴 아침 브리핑</span>
          </div>

          {/* 모바일: 둘째 줄 양 끝에 날짜(왼쪽)와 생성 버튼(오른쪽). 넓은 화면: 로고 오른쪽에 나란히 */}
          <div className="flex w-full items-center justify-between sm:ml-auto sm:w-auto sm:justify-start sm:gap-3">
            <label className="flex items-center gap-1.5 text-sm">
              <CalendarDays className="h-3.5 w-3.5 text-neutral-500 sm:h-4 sm:w-4" aria-hidden />
              <span className="sr-only">브리핑 날짜</span>
              <select
                className="rounded-md border border-black/15 bg-transparent px-1.5 py-1 text-xs disabled:opacity-50 sm:px-2 sm:py-1.5 sm:text-sm dark:border-white/20"
                value={data.date ?? ""}
                disabled={data.dates.length === 0 || isNavigating}
                onChange={(e) => selectDate(e.target.value)}
              >
                {data.dates.length === 0 && <option value="">브리핑 없음</option>}
                {data.dates.map((d) => (
                  <option key={d} value={d} className="text-black">
                    {d}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onGenerateClick}
              disabled={generating}
              className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-70 sm:px-3 sm:py-1.5 sm:text-sm"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden />
              )}
              {generating ? "생성 중…" : "지금 브리핑 생성"}
            </button>
          </div>
        </div>

        {askPassword && !generating && (
          <form
            className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-2 px-4 pb-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (password) void generate(password);
            }}
          >
            <Lock className="h-4 w-4 text-neutral-500" aria-hidden />
            <label htmlFor="admin-password" className="text-sm text-neutral-600 dark:text-neutral-400">
              관리자 비밀번호
            </label>
            <input
              id="admin-password"
              type="password"
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-40 rounded-md border border-black/15 bg-transparent px-2 py-1.5 text-sm dark:border-white/20"
            />
            <button
              type="submit"
              disabled={!password}
              className="rounded-md bg-neutral-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-neutral-200 dark:text-neutral-900"
            >
              확인
            </button>
            <button
              type="button"
              onClick={() => {
                setAskPassword(false);
                setPassword("");
              }}
              className="px-2 py-1.5 text-sm text-neutral-500 hover:text-foreground"
            >
              취소
            </button>
          </form>
        )}
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6">
        {notice && (
          <p
            role="status"
            className={`mb-4 rounded-md px-3 py-2 text-sm ${
              notice.kind === "ok"
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
            }`}
          >
            {notice.text}
          </p>
        )}

        {loadError ? (
          <EmptyState icon={<AlertCircle className="h-8 w-8" />} title={loadError} />
        ) : data.date === null ? (
          <EmptyState
            icon={<Newspaper className="h-8 w-8" />}
            title="아직 생성된 브리핑이 없습니다."
            description="매일 아침 8시 전에 자동으로 생성됩니다."
          />
        ) : (
          <>
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-bold">{formatKoreanDate(data.date)}</h2>
              <span className="text-sm text-neutral-500">{data.articles.length}건</span>
            </div>
            {stats && (
              // "오늘" 여부는 접속 시각에 따라 달라지므로, 자정 무렵 서버·브라우저 문구가 달라도 경고하지 않는다.
              <p className="mb-4 mt-2.5 text-sm text-neutral-600 dark:text-neutral-400" suppressHydrationWarning>
                {stats}
              </p>
            )}
            <ul className={`space-y-4 transition-opacity ${isNavigating ? "opacity-50" : ""}`}>
              {data.articles.map((a) => (
                <li key={a.id}>
                  <BriefingCard article={a} isNew={newIds.has(a.id)} />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      <ScrollToTopButton />
    </div>
  );
}

function EmptyState({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-24 text-center text-neutral-500">
      {icon}
      <p className="font-medium text-foreground">{title}</p>
      {description && <p className="max-w-sm text-sm">{description}</p>}
    </div>
  );
}
