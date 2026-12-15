import { AGENTS } from "@marketmind/core";
import { prisma, type Locale } from "@marketmind/db";
import { brandReadiness } from "@marketmind/services/agents/brand";
import { currentMonth } from "@marketmind/services/agents/planning";
import { LEAD_HOURS } from "@marketmind/services/content/just-in-time";
import { getCreditBalances, getEntitlements, featureEnabled } from "@marketmind/services/entitlements";
import { occasionsForBusiness } from "@marketmind/services/occasions";
import { localHour, zonedDate } from "@marketmind/services/time";
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clapperboard, Loader2, MessageSquareText, PartyPopper, WandSparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ContentThumb } from "@/components/content/content-card";
import { AgentIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { Progress } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { listContent, type ContentCardData } from "@/lib/content-data";
import { hmOf, ymdOf } from "@/lib/dates";
import { intlLocale, num } from "@/lib/format";
import { cn } from "@/lib/cn";
import { requireBusiness } from "@/lib/session";
import { PlanMonthButton } from "./plan-month-button";

export const metadata: Metadata = { title: "Dashboard" };

type PlainStatus = "IDEA" | "PREPARING" | "WAITING" | "CHANGES" | "READY" | "PUBLISHED" | "FAILED";
const PLAIN: Record<string, PlainStatus> = {
  IDEA: "IDEA", RESEARCHING: "PREPARING", GENERATING: "PREPARING", DRAFT: "PREPARING",
  WAITING_APPROVAL: "WAITING", CHANGES_REQUESTED: "CHANGES", APPROVED: "READY", SCHEDULED: "READY", PUBLISHING: "READY",
  PUBLISHED: "PUBLISHED", FAILED: "FAILED",
};
const DOT: Record<PlainStatus, string> = {
  IDEA: "bg-slate-300", PREPARING: "bg-sky-500", WAITING: "bg-amber-500", CHANGES: "bg-amber-400",
  READY: "bg-emerald-500", PUBLISHED: "bg-emerald-600", FAILED: "bg-rose-500",
};

/**
 * Home: written for business owners who are not marketers. One sentence says where things stand and what (if
 * anything) is needed from them; then only what needs them, what the AI is doing, and the coming week.
 */
export default async function HomePage() {
  const ctx = await requireBusiness();
  const b = ctx.business;
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("app", locale), getDictionary(locale)]);
  const h = t.home;
  const tz = b.timezone;
  const now = new Date();
  const weekEnd = new Date(now.getTime() + 7 * 86400_000);
  const month = currentMonth(tz);
  const monthStart = zonedDate(`${month}-01`, "00:00", tz);

  const [waiting, week, preparing, runs, profile, conn, strategy, assets, publishedCount, account, ent, credits] = await Promise.all([
    listContent({ businessId: b.id, status: { in: ["WAITING_APPROVAL", "CHANGES_REQUESTED"] } }, { take: 4, orderBy: [{ scheduledAt: { sort: "asc", nulls: "last" } }] }),
    listContent({ businessId: b.id, status: { notIn: ["ARCHIVED", "REJECTED"] }, scheduledAt: { gte: now, lte: weekEnd } }, { take: 14 }),
    prisma.contentItem.findMany({ where: { businessId: b.id, status: { in: ["RESEARCHING", "GENERATING"] } }, select: { id: true, title: true, topic: true, type: true }, take: 3 }),
    prisma.agentRun.findMany({ where: { businessId: b.id, agent: { not: "ASSISTANT" }, status: { in: ["RUNNING", "QUEUED"] } }, orderBy: { createdAt: "desc" }, take: 3 }),
    prisma.businessProfile.findUnique({ where: { businessId: b.id }, select: { products: true, services: true, importantDates: true, holidayCommunities: true, contentLanguage: true } }),
    prisma.socialConnection.findFirst({ where: { businessId: b.id, status: "CONNECTED" }, select: { id: true } }),
    prisma.marketingStrategy.findFirst({ where: { businessId: b.id, month, isActive: true }, select: { id: true, postingPlan: true } }),
    prisma.mediaFile.count({ where: { businessId: b.id, kind: "IMAGE", source: "UPLOADED" } }),
    prisma.contentItem.count({ where: { businessId: b.id, status: "PUBLISHED", publishedAt: { gte: monthStart } } }),
    prisma.accountAnalytics.findMany({ where: { businessId: b.id, date: { gte: new Date(now.getTime() - 30 * 86400_000) } }, orderBy: { date: "asc" }, select: { reach: true, followers: true } }),
    getEntitlements(b.id),
    getCreditBalances(b.id),
  ]);

  const named = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && "name" in x && x.name) : []) as { name: string }[];
  const brandReady = brandReadiness({ business: b, products: named(profile?.products), services: named(profile?.services) }).ready;
  const canCreate = ctx.permissions.includes("content.create");
  const whatsappAvailable = featureEnabled(ent, "feature.whatsapp_approval");

  // ── Setup checklist (hidden once everything is done) ──
  const steps = [
    { key: "brand", done: brandReady, href: "/app/settings/brand" },
    { key: "instagram", done: !!conn, href: "/app/social" },
    { key: "plan", done: !!strategy, href: "/app/team" },
    { key: "photos", done: assets >= 3, href: "/app/media" },
    ...(whatsappAvailable ? [{ key: "whatsapp", done: b.whatsappApprovals && !!(ctx.user.phone ?? b.whatsapp), href: "/app/settings/automation" }] : []),
  ] as { key: keyof typeof h.steps; done: boolean; href: string }[];
  const stepsDone = steps.filter((s) => s.done).length;

  // ── When an idea will be prepared (just-in-time production) ──
  const dayLabel = (d: Date) => {
    const ymd = ymdOf(d, tz);
    if (ymd === ymdOf(now, tz)) return h.today;
    if (ymd === ymdOf(new Date(now.getTime() + 86400_000), tz)) return h.tomorrow;
    return new Intl.DateTimeFormat(intlLocale(locale), { weekday: "long", day: "numeric", month: "numeric", timeZone: tz }).format(d);
  };
  const prepAt = (i: Pick<ContentCardData, "type" | "scheduledAt">) => {
    const at = new Date(new Date(i.scheduledAt!).getTime() - LEAD_HOURS[i.type] * 3600_000);
    return at < now ? now : at;
  };
  const prepLabel = (i: Pick<ContentCardData, "type" | "scheduledAt">) => {
    const at = prepAt(i);
    return `${dayLabel(at).replace(/^./, (c) => c.toLowerCase())} ${hmOf(at, tz)}`;
  };
  const nextIdea = week.filter((i) => i.status === "IDEA" && i.scheduledAt).sort((a, b) => +prepAt(a) - +prepAt(b))[0];

  // Real photos/screenshots the strategist asked for, until the owner has uploaded a few.
  const mediaRequests = assets < 3 ? (((strategy?.postingPlan as { mediaRequests?: unknown } | null)?.mediaRequests as string[] | undefined) ?? []).filter((x) => typeof x === "string" && x.trim()) : [];

  // ── The one sentence at the top ──
  const waitingCount = waiting.filter((i) => i.status === "WAITING_APPROVAL").length;
  let status: { text: string; tone: "ok" | "you" | "busy"; cta?: React.ReactNode };
  if (!brandReady) status = { text: h.status.setup, tone: "you", cta: <Link href="/app/settings/brand" className={buttonVariants({ size: "sm" })}>{h.setupCta}</Link> };
  else if (waitingCount > 0) status = { text: waitingCount === 1 ? h.status.waitingOne : fmt(h.status.waiting, { count: waitingCount }), tone: "you", cta: <Link href={`/app/content/${waiting.find((i) => i.status === "WAITING_APPROVAL")!.id}`} className={buttonVariants({ size: "sm" })}>{h.reviewCta}</Link> };
  else if (mediaRequests.length) status = { text: h.status.needsMedia, tone: "you", cta: <Link href="/app/media" className={buttonVariants({ size: "sm" })}>{h.mediaCta}</Link> };
  else if (preparing.length) status = { text: fmt(h.status.working, { title: preparing[0]!.title ?? preparing[0]!.topic ?? dict.contentType[preparing[0]!.type] }), tone: "busy" };
  // No plan, or a plan that has nothing for the coming week (e.g. the business changed): offer to (re)build it.
  else if (!strategy || week.length === 0) status = { text: strategy ? h.status.emptyWeek : h.status.noPlan, tone: "you", cta: canCreate ? <PlanMonthButton label={h.planCta} month={month} className={buttonVariants({ size: "sm" })} /> : undefined };
  else if (nextIdea) status = { text: fmt(h.status.next, { date: prepLabel(nextIdea) }), tone: "ok" };
  else status = { text: h.status.idle, tone: "ok" };

  // ── Coming week: content + the business's own holidays, by day ──
  const holidays = profile
    ? occasionsForBusiness(now, weekEnd, { country: b.country, languages: b.languages as Locale[] }, profile).filter((o) => o.greeting || o.commercial)
    : [];
  const days = new Map<string, { label: string; items: ContentCardData[]; holidays: string[] }>();
  const dayOf = (ymd: string, d: Date) => days.get(ymd) ?? days.set(ymd, { label: dayLabel(d), items: [], holidays: [] }).get(ymd)!;
  for (const i of week) dayOf(ymdOf(new Date(i.scheduledAt!), tz), new Date(i.scheduledAt!)).items.push(i);
  for (const o of holidays) dayOf(o.date, zonedDate(o.date, "12:00", tz)).holidays.push(o.name[locale]);
  const weekDays = [...days.entries()].sort(([a], [z]) => a.localeCompare(z)).map(([, v]) => v);

  const hour = localHour(now, tz);
  const greeting = hour < 12 ? t.dashboard.greeting.morning : hour < 17 ? t.dashboard.greeting.noon : hour < 22 ? t.dashboard.greeting.evening : t.dashboard.greeting.night;
  const firstName = (ctx.user.name ?? "").split(" ")[0];
  const followers = account.at(-1)?.followers ?? null;
  const reach = account.reduce((a, r) => a + (r.reach ?? 0), 0);
  const Arrow = locale === "en" ? ArrowRight : ArrowLeft;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      {/* Where things stand, in one sentence */}
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-soft sm:p-6">
        <p className="text-sm text-muted">{greeting}{firstName ? `, ${firstName}` : ""}</p>
        <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-3 text-lg font-semibold leading-snug sm:text-xl">
            <span className={cn("mt-2 size-2.5 shrink-0 rounded-full", status.tone === "you" ? "bg-amber-500" : status.tone === "busy" ? "animate-pulse bg-sky-500" : "bg-emerald-500")} aria-hidden />
            {status.text}
          </p>
          {status.cta && <div className="shrink-0">{status.cta}</div>}
        </div>
      </section>

      {/* Getting started */}
      {stepsDone < steps.length && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{h.setupTitle}</CardTitle>
            <span className="text-sm text-muted">{fmt(h.setupCount, { done: stepsDone, total: steps.length })}</span>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-3">
            <Progress value={stepsDone} max={steps.length} />
            <ul className="flex flex-col">
              {steps.map((s) => (
                <li key={s.key}>
                  <Link href={s.href} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-2 py-2 text-sm transition hover:bg-surface-muted", s.done && "text-muted")}>
                    <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border", s.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-border")}>
                      {s.done && <Check className="size-3.5" />}
                    </span>
                    <span className={cn("flex-1", s.done && "line-through")}>{h.steps[s.key]}</span>
                    {!s.done && <Arrow className="size-4 text-muted" />}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Real photos the AI needs from the owner */}
      {mediaRequests.length > 0 && (
        <Card>
          <CardHeader><CardTitle>{h.mediaTitle}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 pt-3">
            <p className="text-sm text-muted">{h.mediaBody}</p>
            <ul className="flex list-disc flex-col gap-1.5 ps-5 text-sm">
              {mediaRequests.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <Link href="/app/media" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "self-start")}>{h.mediaCta}</Link>
          </CardContent>
        </Card>
      )}

      {/* Waiting for you */}
      {waiting.length > 0 && (
        <Card>
          <CardHeader><CardTitle>{h.needsYou}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 pt-3">
            {waiting.map((i) => (
              <Link key={i.id} href={`/app/content/${i.id}`} className="flex items-center gap-3 rounded-xl border border-border p-2.5 transition hover:border-brand/40 hover:bg-surface-muted">
                <ContentThumb item={i} className="size-16 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{i.title || i.caption || dict.contentType[i.type]}</p>
                  <p className="mt-1 text-xs text-muted">
                    {dict.contentType[i.type]}
                    {i.scheduledAt && ` · ${dayLabel(new Date(i.scheduledAt))} ${hmOf(new Date(i.scheduledAt), tz)}`}
                    {i.status === "CHANGES_REQUESTED" && ` · ${h.st.CHANGES}`}
                  </p>
                </div>
                {i.status === "WAITING_APPROVAL" && <span className={cn(buttonVariants({ size: "sm" }), "hidden sm:inline-flex")}>{h.reviewCta}</span>}
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* What the AI is doing */}
      <Card>
        <CardHeader><CardTitle>{h.aiNow}</CardTitle></CardHeader>
        <CardContent className="pt-3">
          {runs.length || preparing.length ? (
            <ul className="flex flex-col gap-1">
              {runs.map((r) => {
                const a = AGENTS.find((x) => x.key === r.agent);
                return (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl p-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-muted text-foreground"><AgentIcon name={a?.icon ?? "Sparkles"} className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a?.title[locale] ?? r.agent}</p>
                      <p className="truncate text-xs text-muted">{r.progressMsg ?? a?.working[locale]}</p>
                    </div>
                    <Loader2 className="size-4 shrink-0 animate-spin text-sky-500" aria-hidden />
                  </li>
                );
              })}
              {preparing.map((p) => (
                <li key={p.id}>
                  <Link href={`/app/content/${p.id}`} className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-surface-muted">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-muted"><WandSparkles className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.title ?? p.topic ?? dict.contentType[p.type]}</p>
                      <p className="text-xs text-muted">{dict.contentType[p.type]} · {h.st.PREPARING}</p>
                    </div>
                    <Loader2 className="size-4 shrink-0 animate-spin text-sky-500" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-3 text-sm text-muted">{h.aiIdle}</p>
          )}
        </CardContent>
      </Card>

      {/* The coming week */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>{h.week}</CardTitle>
          <Link href="/app/calendar" className="text-sm font-medium text-brand hover:underline">{h.fullCalendar}</Link>
        </CardHeader>
        <CardContent className="pt-3">
          {weekDays.length ? (
            <ol className="flex flex-col gap-4">
              {weekDays.map((d) => (
                <li key={d.label}>
                  <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    {d.label}
                    {d.holidays.map((name) => (
                      <span key={name} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium normal-case tracking-normal text-amber-700"><PartyPopper className="size-3" />{name}</span>
                    ))}
                  </p>
                  <ul className="flex flex-col">
                    {d.items.map((i) => {
                      const ps = PLAIN[i.status] ?? "READY";
                      return (
                        <li key={i.id}>
                          <Link href={`/app/content/${i.id}`} className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-surface-muted">
                            <span className="w-11 shrink-0 text-sm tabular-nums text-muted">{hmOf(new Date(i.scheduledAt!), tz)}</span>
                            <ContentThumb item={i} className="size-11 shrink-0 rounded-lg" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">{i.title || i.caption || dict.contentType[i.type]}</p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                                <span className={cn("size-2 rounded-full", DOT[ps])} aria-hidden />
                                {dict.contentType[i.type]} · {ps === "IDEA" ? fmt(h.st.IDEA, { date: prepLabel(i) }) : h.st[ps]}
                              </p>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <p className="text-sm text-muted">{h.weekEmpty}</p>
              {canCreate && <PlanMonthButton label={h.planCta} month={month} className={buttonVariants({ variant: "secondary", size: "sm" })} />}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Small numbers + the two things people do most */}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div className="flex gap-1.5"><dt className="text-muted">{h.published}:</dt><dd className="font-semibold tabular-nums">{num(publishedCount, locale)}</dd></div>
          {followers !== null ? (
            <div className="flex gap-1.5"><dt className="text-muted">{h.followers}:</dt><dd className="font-semibold tabular-nums">{num(followers, locale, true)}</dd></div>
          ) : reach > 0 ? (
            <div className="flex gap-1.5"><dt className="text-muted">{h.reach}:</dt><dd className="font-semibold tabular-nums">{num(reach, locale, true)}</dd></div>
          ) : null}
          <div className="flex gap-1.5"><dt className="text-muted">{h.credits}:</dt><dd className="font-semibold tabular-nums">{num(credits.GENERATION + credits.IMAGE + credits.VIDEO, locale)}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          {canCreate && <Link href="/app/create" className={buttonVariants({ variant: "secondary", size: "sm" })}><Clapperboard className="size-4" />{h.create}</Link>}
          <Link href="/app/assistant" className={buttonVariants({ variant: "secondary", size: "sm" })}><MessageSquareText className="size-4" />{h.ask}</Link>
          <Link href="/app/calendar" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "sm:hidden")}><CalendarDays className="size-4" />{h.fullCalendar}</Link>
        </div>
      </div>
    </div>
  );
}
