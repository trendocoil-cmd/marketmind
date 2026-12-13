import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, negotiateLocale, type Locale } from "./config";
import type { Dictionary } from "./dictionaries/he";
import { NAMESPACES, type Namespace, type Messages } from "./messages";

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

/** Feature namespace for the current locale, e.g. `const t = await getMessages("landing")`. */
export async function getMessages<N extends Namespace>(ns: N, locale?: Locale): Promise<Messages<N>> {
  const l = locale ?? (await getLocale());
  const mod = await NAMESPACES[ns]();
  return mod.default[l] as Messages<N>;
}

/** Resolve a dotted message key (e.g. "errors.RATE_LIMITED", "auth.weakPassword") in the base dictionary. */
export async function translateKey(key: string, locale?: Locale): Promise<string | null> {
  const dict = await getDictionary(locale);
  let cur: unknown = dict;
  for (const part of key.split(".")) {
    if (cur && typeof cur === "object" && part in cur) cur = (cur as Record<string, unknown>)[part];
    else return null;
  }
  return typeof cur === "string" ? cur : null;
}
