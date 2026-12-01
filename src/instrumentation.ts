// Next.js 서버 인스턴스 시작 시 1회 호출된다. Node.js 런타임에서만 스케줄러를 등록한다.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
