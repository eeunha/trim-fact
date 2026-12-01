import cron from "node-cron";
import { generateBriefing } from "./briefing";

const globalForCron = globalThis as unknown as { trimfactCronStarted?: boolean };

/** 매일 07:00 KST 브리핑 생성 스케줄러 (8시 전 완료 목표) (서버 프로세스당 1회만 등록) */
export function startScheduler(): void {
  if (globalForCron.trimfactCronStarted) return;
  if (process.env.VERCEL) {
    // 서버리스에서는 프로세스가 상주하지 않으므로 vercel.json의 Cron이 대신 실행한다.
    return;
  }
  if (process.env.ENABLE_SCHEDULER === "false") {
    console.log("[scheduler] ENABLE_SCHEDULER=false — 스케줄러 비활성화");
    return;
  }

  const expression = process.env.BRIEFING_CRON || "0 7 * * *";
  if (!cron.validate(expression)) {
    console.error(`[scheduler] 잘못된 cron 표현식: ${expression}`);
    return;
  }

  cron.schedule(
    expression,
    async () => {
      console.log("[scheduler] 아침 브리핑 생성 시작");
      try {
        await generateBriefing({ skipIfExists: true });
      } catch (err) {
        console.error("[scheduler] 브리핑 생성 실패:", err);
      }
    },
    { timezone: "Asia/Seoul", name: "trimfact-morning-briefing" },
  );

  globalForCron.trimfactCronStarted = true;
  console.log(`[scheduler] 등록 완료: "${expression}" (Asia/Seoul)`);
}
