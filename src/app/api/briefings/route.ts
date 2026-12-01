import { NextResponse, type NextRequest } from "next/server";
import { getBriefings } from "@/lib/articles";
import { isValidDateString } from "@/lib/date";

/**
 * GET /api/briefings?date=YYYY-MM-DD
 * date 생략 시 가장 최신 브리핑 날짜를 반환한다.
 */
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date");
  if (date !== null && !isValidDateString(date)) {
    return NextResponse.json({ error: "date는 YYYY-MM-DD 형식이어야 합니다." }, { status: 400 });
  }

  try {
    return NextResponse.json(await getBriefings(date ?? undefined));
  } catch (err) {
    console.error("[api/briefings] 조회 실패:", err);
    return NextResponse.json({ error: "브리핑을 불러오지 못했습니다." }, { status: 500 });
  }
}
