"use server";

import { prisma } from "@marketmind/db";
import { cookies } from "next/headers";
import { getSession } from "@/lib/session";
import { LOCALE_COOKIE, isLocale } from "./config";

export async function setLocale(locale: string) {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  // Remembered on the account too, so AI plans/reports can be pre-translated into the language this person reads.
  const session = await getSession().catch(() => null);
  if (session && session.user.locale !== locale) await prisma.user.update({ where: { id: session.user.id }, data: { locale } }).catch(() => undefined);
}
