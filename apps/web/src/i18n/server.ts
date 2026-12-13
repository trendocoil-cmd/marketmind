import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, negotiateLocale, type Locale } from "./config";
import type { Dictionary } from "./dictionaries/he";

const loaders: Record<Locale, () => Promise<Dictionary>> = {
  he: () => import("./dictionaries/he").then((m) => m.default),
  en: () => import("./dictionaries/en").then((m) => m.default),
  ar: () => import("./dictionaries/ar").then((m) => m.default),
};

/** Locale resolution: cookie (explicit choice) → Accept-Language → Hebrew. */
export const getLocale = cache(async (): Promise<Locale> => {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return negotiateLocale((await headers()).get("accept-language")) ?? DEFAULT_LOCALE;
});

export const getDictionary = cache(async (locale?: Locale): Promise<Dictionary> => {
  return loaders[locale ?? (await getLocale())]();
});
