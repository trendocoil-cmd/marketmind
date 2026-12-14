/** Calendar-day helpers on "YYYY-MM-DD" strings (timezone-safe: arithmetic in UTC on the date only). */
export const ymdOf = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export const hmOf = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

const toUtc = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);

export const addDays = (ymd: string, n: number) => fromUtc(new Date(toUtc(ymd).getTime() + n * 86400_000));
export const weekday = (ymd: string) => toUtc(ymd).getUTCDay(); // 0 = Sunday
export const startOfWeek = (ymd: string) => addDays(ymd, -weekday(ymd));
export const startOfMonth = (ymd: string) => `${ymd.slice(0, 7)}-01`;
export const addMonths = (ymd: string, n: number) => {
  const d = toUtc(startOfMonth(ymd));
  d.setUTCMonth(d.getUTCMonth() + n);
  return fromUtc(d);
};
export const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUtc(s).getTime());
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86400_000);

/** Whole days from now until `d` (never negative). Kept out of components so render stays pure. */
export const daysUntil = (d: Date) => Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86400_000));
