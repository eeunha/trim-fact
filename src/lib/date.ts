const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 한국 시간(KST) 기준 YYYY-MM-DD 문자열 */
export function todayKST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isValidDateString(value: string | null | undefined): value is string {
  return !!value && DATE_RE.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * 아침 브리핑 집계가 시작되는 시각(한국 시간 05시).
 * 이보다 일찍(새벽·전날 밤) 수동으로 만든 기사는 "오늘 아침 자동 생성"을 막지 않는다.
 * 자동 생성(06시·07시 Cron)이 하루 한 번만 만들도록 건너뛸지 판단하는 기준이다.
 */
export function morningStartKST(date: string): Date {
  return new Date(`${date}T05:00:00+09:00`);
}
