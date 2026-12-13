import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { getLocale, getMessages } from "@/i18n/server";
import { dateTime } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { AccountForm, PasswordForm, SignOutOthers } from "./forms";

export const metadata: Metadata = { title: "Account" };

function device(ua: string | null, fallback: string) {
  if (!ua) return fallback;
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [br, os].filter(Boolean).join(" · ") || fallback;
}

export default async function AccountPage() {
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const s = await getMessages("settings", locale);
  const t = s.account;
  const sessions = await prisma.session.findMany({ where: { userId: ctx.user.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20 });
  return (
    <>
      <AccountForm t={t} save={s.save} saved={s.saved} d={{ name: ctx.user.name ?? "", email: ctx.user.email, phone: ctx.user.phone ?? "", locale: ctx.user.locale }} />
      <PasswordForm t={t} hasPassword={!!ctx.user.passwordHash} />
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
        <h2 className="text-lg font-semibold">{t.sessions}</h2>
        <ul className="mt-4 flex flex-col divide-y divide-border">
          {sessions.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>{device(x.userAgent, t.unknownDevice)} {x.id === ctx.session.id && <span className="ms-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">{t.current}</span>}</span>
              <span className="text-xs text-muted">{dateTime(x.createdAt, locale, ctx.user.timezone)}</span>
            </li>
          ))}
        </ul>
        {sessions.length > 1 && <SignOutOthers t={t} />}
      </section>
    </>
  );
}
