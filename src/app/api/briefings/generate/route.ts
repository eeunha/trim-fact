import { NextResponse } from "next/server";
import { generateBriefing } from "@/lib/briefing";
import { isAdminRequest, isCronRequest } from "@/lib/auth";

// LLM 호출이 여러 건이라 시간이 걸릴 수 있다 (Vercel Hobby 최대 300초)
export const maxDuration = 300;

async function run(skipIfExists: boolean) {
  try {
    return NextResponse.json(await generateBriefing({ skipIfExists }));
  } catch (err) {
    console.error("[api/briefings/generate] 실행 실패:", err);
    const message = err instanceof Error ? err.message : "알 수 없는 오류";
    return NextResponse.json({ error: `브리핑 생성 실패: ${message}` }, { status: 500 });
  }
}

/**
 * GET /api/briefings/generate — Vercel Cron 자동 실행용 (Authorization: Bearer CRON_SECRET)
 * 오늘 브리핑이 이미 있으면 건너뛴다 → 예비 cron이 다시 호출해도 하루 한 번만 생성된다.
 */
export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "인증되지 않은 요청입니다." }, { status: 401 });
  }
  return run(true);
}

/** POST /api/briefings/generate — [지금 브리핑 생성] 버튼용 (x-admin-password 헤더 필요) */
export async function POST(request: Request) {
  if (!process.env.ADMIN_PASSWORD) {
    return NextResponse.json(
      { error: "서버에 ADMIN_PASSWORD가 설정되지 않아 수동 생성을 사용할 수 없습니다." },
      { status: 503 },
    );
  }
  if (!isAdminRequest(request)) {
    return NextResponse.json({ error: "비밀번호가 올바르지 않습니다." }, { status: 401 });
  }
  return run(false);
}
