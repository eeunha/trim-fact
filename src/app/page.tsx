import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import Dashboard from "@/components/Dashboard";
import { getBriefings, type BriefingsResponse } from "@/lib/articles";
import { isValidDateString } from "@/lib/date";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24 text-neutral-500">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="불러오는 중" />
        </div>
      }
    >
      <BriefingDashboard searchParams={searchParams} />
    </Suspense>
  );
}

async function BriefingDashboard({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { date } = await searchParams;
  const selected = typeof date === "string" && isValidDateString(date) ? date : undefined;

  let data: BriefingsResponse = { date: null, dates: [], articles: [] };
  let loadError: string | null = null;
  try {
    data = await getBriefings(selected);
  } catch (err) {
    console.error("[page] 브리핑 조회 실패:", err);
    loadError = "브리핑을 불러오지 못했습니다. DB 설정(DATABASE_URL)을 확인해 주세요.";
  }

  return <Dashboard data={data} loadError={loadError} />;
}
