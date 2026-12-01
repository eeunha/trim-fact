import { NextResponse } from "next/server";
import { generateBriefing } from "@/lib/briefing";

// LLM 호출이 여러 건이라 시간이 걸릴 수 있다 (서버리스 배포 시 적용)
export const maxDuration = 300;

/** POST /api/briefings/generate — RSS 수집 및 LLM 팩트 정제 즉시 실행 */
export async function POST() {
  try {
    const result = await generateBriefing();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[api/briefings/generate] 실행 실패:", err);
    const message = err instanceof Error ? err.message : "알 수 없는 오류";
    return NextResponse.json({ error: `브리핑 생성 실패: ${message}` }, { status: 500 });
  }
}
