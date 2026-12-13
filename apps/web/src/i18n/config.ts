export const LOCALES = ["he", "en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "he";
export const LOCALE_COOKIE = "mm_locale";

export const RTL_LOCALES: Locale[] = ["he", "ar"];
export const dirOf = (l: Locale) => (RTL_LOCALES.includes(l) ? "rtl" : "ltr");

export const LOCALE_LABELS: Record<Locale, string> = { he: "עברית", en: "English", ar: "العربية" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Pick the best supported locale from an Accept-Language header. */
export function negotiateLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const prefs = acceptLanguage
    .split(",")
    .map((p) => {
      const [tag, q] = p.trim().split(";q=");
      return { lang: (tag ?? "").slice(0, 2).toLowerCase(), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  return (prefs.find((p) => isLocale(p.lang))?.lang as Locale) ?? DEFAULT_LOCALE;
}
