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
