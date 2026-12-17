import { prisma } from "@marketmind/db";
import { isMockSocial } from "@marketmind/services/social/connections";
import { instagramAssisted, pendingInstagramRequest } from "@marketmind/services/social/assisted";
import { AssistedInstagram } from "@/components/social/assisted-instagram";
import { CheckCircle2, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { InstagramIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { dateOnly } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { DisconnectButton } from "./disconnect";

export const metadata: Metadata = { title: "Social accounts" };

const STATUS_TONE = { CONNECTED: "emerald", EXPIRED: "amber", ERROR: "red", REVOKED: "red", DISCONNECTED: "slate" } as const;
const MESSAGES = ["connected", "denied", "error", "limit", "no_account"] as const;

export default async function SocialPage({ searchParams }: PageProps<"/app/social">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const locale = await getLocale();
  const t = (await getMessages("growth", locale)).social;
  const canManage = ctx.permissions.includes("social.manage");
  const connections = await prisma.socialConnection.findMany({
    where: { businessId: ctx.business.id, status: { not: "DISCONNECTED" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, platform: true, username: true, displayName: true, profileImageUrl: true, status: true, createdAt: true, lastError: true },
  });
  const ig = connections.filter((c) => c.platform === "INSTAGRAM");
  const msg = MESSAGES.find((m) => m === sp.social);
  const connectHref = "/api/social/instagram/connect?back=/app/social";
  // Meta app still in development mode: the first connection is set up with the platform team.
  const assisted = canManage && !ig.length && (await instagramAssisted());
  const assistedTexts = assisted ? (await getMessages("onboarding", locale)).social.assisted : null;
  const pending = assisted ? Boolean(await pendingInstagramRequest(ctx.business.id)) : false;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader title={t.title} subtitle={t.subtitle} />

      {msg && (
        <div className={cn("flex items-center gap-2 rounded-2xl px-4 py-3 text-sm", msg === "connected" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")} role="status">
          {msg === "connected" ? <CheckCircle2 className="size-4" /> : <TriangleAlert className="size-4" />} {t.messages[msg]}
        </div>
      )}

      <section className="overflow-hidden rounded-3xl border border-border bg-surface shadow-soft">
        <div className="flex flex-wrap items-center gap-4 border-b border-border p-6">
          <span className="grid size-12 place-items-center rounded-2xl bg-[linear-gradient(45deg,#f9ce34,#ee2a7b,#6228d7)] text-white"><InstagramIcon className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">{t.instagram}</h2>
            <p className="text-sm text-muted">{t.expires}</p>
          </div>
          {canManage && !assisted && (
            <a href={connectHref} className={buttonVariants({ variant: ig.length ? "secondary" : "gradient" })}>{ig.length ? t.reconnect : t.connect}</a>
          )}
        </div>
        {assistedTexts && (
          <div className="border-b border-border p-6">
            <AssistedInstagram t={assistedTexts} pending={pending} connectHref={connectHref} defaultPhone={ctx.business.phone ?? undefined} />
          </div>
        )}
        {ig.length > 0 && (
          <ul className="divide-y divide-border">
            {ig.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-4 px-6 py-4">
                {c.profileImageUrl?.startsWith("https://") ? (
                  <Image src={c.profileImageUrl} alt="" width={44} height={44} unoptimized className="size-11 rounded-full object-cover" />
                ) : (
                  <span className="grid size-11 place-items-center rounded-full bg-surface-muted font-semibold">{(c.username ?? "?").slice(0, 1).toUpperCase()}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">@{c.username ?? c.displayName}</p>
                  <p className="text-xs text-muted">{fmt(t.connectedSince, { date: dateOnly(c.createdAt, locale, ctx.business.timezone) })}</p>
                </div>
                <Badge tone={STATUS_TONE[c.status]}>{t.status[c.status]}</Badge>
                {canManage && c.status !== "CONNECTED" && <a href={connectHref} className={buttonVariants({ size: "sm" })}>{t.reconnect}</a>}
                {canManage && <DisconnectButton id={c.id} label={t.disconnect} confirmText={t.disconnectConfirm} />}
              </li>
            ))}
          </ul>
        )}
        <p className="flex items-start gap-2 bg-surface-muted/60 px-6 py-4 text-sm text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> {t.security}
        </p>
        {isMockSocial() && <p className="px-6 pb-4 text-xs text-amber-700">{t.mock}</p>}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {[t.facebook, t.tiktok, t.linkedin, t.youtube].map((name) => (
          <div key={name} className="flex items-center justify-between rounded-2xl border border-dashed border-border bg-surface/60 px-5 py-4">
            <span className="font-medium text-muted">{name}</span>
            <Badge>{t.soon}</Badge>
          </div>
        ))}
      </section>
    </div>
  );
}
