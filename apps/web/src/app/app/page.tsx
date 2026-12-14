import { localize } from "@marketmind/services/localize";
import { AGENTS } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { currentMonth } from "@marketmind/services/agents/planning";
import { getCreditBalances, getEntitlements, usageThisPeriod } from "@marketmind/services/entitlements";
import { localHour, zonedDate } from "@marketmind/services/time";
import { CalendarClock, CalendarDays, CheckCircle2, Clapperboard, Eye, ImagePlus, Lightbulb, MessageSquareText, Send, Sparkles, Users, WandSparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ContentRow } from "@/components/content/content-card";
import { AgentIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { PageHeader, Progress, Stat } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { listContent } from "@/lib/content-data";
import { dateOnly, num, relativeTime } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { PlanMonthButton } from "./plan-month-button";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireBusiness();
  const b = ctx.business;
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("app", locale), getDictionary(locale)]);
  const tz = b.timezone;
  const now = new Date();
  const month = currentMonth(tz);
  const monthStart = zonedDate(`${month}-01`, "00:00", tz);

  const [waiting, upcoming, counts, ent, credits, runs, account, insight, strategy, conn, assets] = await Promise.all([
    listContent({ businessId: b.id, status: { in: ["WAITING_APPROVAL", "CHANGES_REQUESTED"] } }, { take: 5, orderBy: [{ updatedAt: "desc" }] }),
    listContent({ businessId: b.id, status: { in: ["SCHEDULED", "APPROVED"] }, scheduledAt: { gte: now, lte: new Date(now.getTime() + 7 * 86400_000) } }, { take: 6 }),
    prisma.contentItem.groupBy({ by: ["status"], where: { businessId: b.id, OR: [{ status: { in: ["WAITING_APPROVAL", "SCHEDULED", "CHANGES_REQUESTED"] } }, { status: "PUBLISHED", publishedAt: { gte: monthStart } }] }, _count: true }),
    getEntitlements(b.id),
    getCreditBalances(b.id),
    prisma.agentRun.findMany({ where: { businessId: b.id, agent: { not: "ASSISTANT" } }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.accountAnalytics.findMany({ where: { businessId: b.id, date: { gte: new Date(now.getTime() - 30 * 86400_000) } }, orderBy: { date: "asc" } }),
    prisma.performanceInsight.findFirst({ where: { businessId: b.id, isActive: true, isDismissed: false }, orderBy: { confidence: "desc" } }),
    prisma.marketingStrategy.findFirst({ where: { businessId: b.id, month, isActive: true }, orderBy: { createdAt: "desc" } }),
    prisma.socialConnection.findFirst({ where: { businessId: b.id, status: "CONNECTED" } }),
    prisma.brandAsset.count({ where: { businessId: b.id } }),
  ]);
  const usage = await usageThisPeriod(b.id, ent);
  const count = (s: string) => counts.filter((c) => c.status === s).reduce((a, c) => a + c._count, 0);
  const reach = account.reduce((a, r) => a + (r.reach ?? 0), 0);
  const followers = account.at(-1)?.followers ?? null;
  const followerGrowth = followers !== null && account[0] ? followers - account[0].followers : 0;

  const hour = localHour(now, tz);
  const greeting = hour < 12 ? t.dashboard.greeting.morning : hour < 17 ? t.dashboard.greeting.noon : hour < 22 ? t.dashboard.greeting.evening : t.dashboard.greeting.night;
  const firstName = (ctx.user.name ?? "").split(" ")[0];

  const tips: { text: string; href: string; icon: typeof Lightbulb }[] = [];
  if (!conn) tips.push({ text: t.dashboard.tips.connect, href: "/app/social", icon: Send });
  if (count("WAITING_APPROVAL") > 0) tips.push({ text: fmt(t.dashboard.tips.approve, { count: count("WAITING_APPROVAL") }), href: "/app/posts?status=WAITING_APPROVAL", icon: CheckCircle2 });
  if (!strategy) tips.push({ text: t.dashboard.tips.plan, href: "/app/team", icon: Sparkles });
  if (insight) tips.push({ text: fmt(t.dashboard.tips.insight, { text: await localize(b.id, insight.title, locale) }), href: "/app/analytics", icon: Lightbulb });
  if (assets < 3) tips.push({ text: t.dashboard.tips.assets, href: "/app/media", icon: ImagePlus });
  if (tips.length < 3) tips.push({ text: t.dashboard.tips.reels, href: "/app/create?type=REEL", icon: Clapperboard });

  const limit = (k: "posts_per_month" | "reels_per_month") => ent.limits[k] ?? 0;
  const canCreate = ctx.permissions.includes("content.create");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${greeting}${firstName ? `, ${firstName}` : ""} 👋`}
        subtitle={t.dashboard.subtitle}
        actions={canCreate && (
          <>
            <Link href="/app/create?type=POST" className={buttonVariants({ variant: "gradient" })}><WandSparkles className="size-4" />{t.dashboard.quickActions.post}</Link>
            <Link href="/app/create?type=REEL" className={buttonVariants({ variant: "secondary" })}><Clapperboard className="size-4" />{t.dashboard.quickActions.reel}</Link>
          </>
        )}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label={t.dashboard.kpis.waiting} value={num(count("WAITING_APPROVAL") + count("CHANGES_REQUESTED"), locale)} icon={CheckCircle2} tone="amber" />
        <Stat label={t.dashboard.kpis.scheduled} value={num(count("SCHEDULED"), locale)} icon={CalendarClock} tone="sky" />
        <Stat label={t.dashboard.kpis.published} value={num(count("PUBLISHED"), locale)} icon={Send} tone="emerald" />
        {followers !== null ? (
          <Stat label={t.dashboard.kpis.followers} value={num(followers, locale, true)} hint={followerGrowth ? `${followerGrowth > 0 ? "+" : ""}${num(followerGrowth, locale)}` : undefined} icon={Users} />
        ) : (
          <Stat label={t.dashboard.kpis.reach} value={reach ? num(reach, locale, true) : "—"} icon={Eye} />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{t.dashboard.approvals}</CardTitle>
              <Link href="/app/posts?status=WAITING_APPROVAL" className="text-sm font-medium text-brand hover:underline">{dict.ui.viewAll}</Link>
            </CardHeader>
            <CardContent className="pt-3">
              {waiting.length ? (
                <div className="flex flex-col">{waiting.map((i) => <ContentRow key={i.id} item={i} dict={dict} locale={locale} tz={tz} />)}</div>
              ) : (
                <p className="py-6 text-center text-sm text-muted">{t.dashboard.approvalsEmpty}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{t.dashboard.upcoming}</CardTitle>
              <Link href="/app/calendar" className="text-sm font-medium text-brand hover:underline">{dict.nav.calendar}</Link>
            </CardHeader>
            <CardContent className="pt-3">
              {upcoming.length ? (
                <div className="flex flex-col">{upcoming.map((i) => <ContentRow key={i.id} item={i} dict={dict} locale={locale} tz={tz} />)}</div>
              ) : (
                <p className="py-6 text-center text-sm text-muted">{t.dashboard.upcomingEmpty}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t.dashboard.activity}</CardTitle></CardHeader>
            <CardContent className="pt-3">
              {runs.length ? (
                <ul className="flex flex-col gap-1">
                  {runs.map((r) => {
                    const a = AGENTS.find((x) => x.key === r.agent);
                    return (
                      <li key={r.id} className="flex items-center gap-3 rounded-xl p-2">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: `${a?.color ?? "#6D4AFF"}1F`, color: a?.color }}>
                          <AgentIcon name={a?.icon ?? "Sparkles"} className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{a?.title[locale] ?? r.agent}</p>
                          <p className="truncate text-xs text-muted">{r.status === "RUNNING" ? (r.progressMsg ?? a?.working[locale]) : t.team.status[r.status]}</p>
                        </div>
                        <span className="shrink-0 text-xs text-muted">{relativeTime(r.createdAt, locale)}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-muted">{t.dashboard.activityEmpty}</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card className="overflow-hidden">
            <div className="bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] p-5 text-white">
              <p className="text-sm text-white/80">{t.dashboard.planMonth}</p>
              {strategy ? (
                <>
                  <p className="mt-1 text-lg font-semibold">{fmt(t.dashboard.strategyReady, { month: dateOnly(monthStart, locale, tz, { month: "long", year: "numeric" }) })}</p>
                  <Link href="/app/team#strategy" className="mt-3 inline-flex rounded-xl bg-white/20 px-3 py-1.5 text-sm font-medium hover:bg-white/30">{t.dashboard.viewStrategy}</Link>
                </>
              ) : (
                <div className="mt-3">{canCreate && <PlanMonthButton label={t.dashboard.planMonthCta} month={month} />}</div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t.dashboard.tipsTitle}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2 pt-3">
              {tips.slice(0, 4).map((tip) => (
                <Link key={tip.text} href={tip.href} className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm transition hover:border-brand/40 hover:bg-brand-50/40">
                  <tip.icon className="mt-0.5 size-4 shrink-0 text-brand" />
                  <span className="leading-relaxed">{tip.text}</span>
                </Link>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t.dashboard.usage}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-4 pt-3">
              {([["posts_per_month", t.dashboard.usagePosts, usage.posts], ["reels_per_month", t.dashboard.usageReels, usage.reels]] as const).map(([k, label, used]) => (
                <div key={k}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span>{label}</span>
                    <span className="font-medium">{limit(k) < 0 ? t.dashboard.unlimited : `${used} / ${limit(k)}`}</span>
                  </div>
                  {limit(k) >= 0 && <Progress value={used} max={limit(k)} />}
                </div>
              ))}
              <div className="flex items-center justify-between rounded-xl bg-surface-muted px-3 py-2.5 text-sm">
                <span>{t.dashboard.credits}</span>
                <span className="font-semibold">{num(credits.GENERATION + credits.IMAGE + credits.VIDEO, locale)}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t.dashboard.quick}</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 pt-3">
              {[
                { href: "/app/create?type=POST", label: t.dashboard.quickActions.post, icon: WandSparkles },
                { href: "/app/create?type=REEL", label: t.dashboard.quickActions.reel, icon: Clapperboard },
                { href: "/app/calendar", label: t.dashboard.quickActions.calendar, icon: CalendarDays },
                { href: "/app/assistant", label: t.dashboard.quickActions.assistant, icon: MessageSquareText },
              ].map((q) => (
                <Link key={q.href} href={q.href} className="flex flex-col items-center gap-2 rounded-xl border border-border p-3 text-center text-xs font-medium transition hover:border-brand/40 hover:bg-brand-50/40">
                  <q.icon className="size-5 text-brand" />{q.label}
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
