import type { Locale } from "@/i18n/config";

const INTL: Record<Locale, string> = { he: "he-IL", en: "en-US", ar: "ar-IL-u-nu-latn" }; // Arabic UI keeps Western digits (123), as is usual in Israel
export const intlLocale = (l: Locale) => INTL[l];

/** Money stored in minor units (agorot / cents). */
export function money(minor: number, currency = "ILS", locale: Locale = "he", opts: { decimals?: boolean } = {}) {
  return new Intl.NumberFormat(INTL[locale], {
    style: "currency",
    currency,
    maximumFractionDigits: opts.decimals ? 2 : 0,
    minimumFractionDigits: opts.decimals ? 2 : 0,
  }).format(minor / 100);
}

export function num(n: number, locale: Locale = "he", compact = false) {
  return new Intl.NumberFormat(INTL[locale], compact ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(n);
}

/** Formats a ratio as a percentage: pct(0.064) → "6.4%". */
export function pct(ratio: number, locale: Locale = "he", signed = false) {
  return new Intl.NumberFormat(INTL[locale], { style: "percent", maximumFractionDigits: 1, signDisplay: signed ? "exceptZero" : "auto" }).format(ratio);
}

export function dateTime(d: Date | string | null | undefined, locale: Locale, tz?: string, style: "short" | "medium" | "long" = "medium") {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  const opts: Intl.DateTimeFormatOptions =
    style === "short"
      ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }
      : style === "long"
        ? { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }
        : { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" };
  return new Intl.DateTimeFormat(INTL[locale], { ...opts, timeZone: tz }).format(date);
}

export function dateOnly(d: Date | string | null | undefined, locale: Locale, tz?: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!d) return "";
  return new Intl.DateTimeFormat(INTL[locale], { ...opts, timeZone: tz }).format(typeof d === "string" ? new Date(d) : d);
}

export function relativeTime(d: Date | string, locale: Locale) {
  const date = typeof d === "string" ? new Date(d) : d;
  const diff = (date.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(INTL[locale], { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return dateOnly(date, locale);
}

export function bytes(n: number, locale: Locale = "he") {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${new Intl.NumberFormat(INTL[locale], { maximumFractionDigits: 1 }).format(v)} ${units[i]}`;
}

/** Read a {he,en,ar} JSON value with fallbacks. */
export function loc(value: unknown, locale: Locale): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const v = value as Partial<Record<Locale, string>>;
  return v[locale] ?? v.he ?? v.en ?? v.ar ?? "";
}
