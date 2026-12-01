import { createHash, timingSafeEqual } from "node:crypto";

/** 길이가 달라도 타이밍 차이가 나지 않도록 해시끼리 비교한다. */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** 수동 [지금 브리핑 생성] 버튼용 관리자 비밀번호 확인 (헤더: x-admin-password) */
export function isAdminRequest(request: Request): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  const given = request.headers.get("x-admin-password");
  if (!expected || !given) return false;
  return safeEqual(given, expected);
}

/** Vercel Cron 호출 확인 (헤더: Authorization: Bearer <CRON_SECRET>) */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || !auth) return false;
  return safeEqual(auth, `Bearer ${secret}`);
}
