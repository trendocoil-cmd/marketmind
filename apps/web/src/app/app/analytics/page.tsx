import { localize } from "@marketmind/services/localize";
import { prisma } from "@marketmind/db";
import { analyticsSummary } from "@marketmind/services/analytics";
import { currentMonth } from "@marketmind/services/agents/planning";
import { ArrowDownRight, ArrowUpRight, BarChart3, Bookmark, Clock, Eye, FileText, Heart, Lightbulb, Send, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AreaChart } from "@/components/charts/area-chart";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { intlLocale, num, pct } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { GenerateReport } from "./generate-report";

export const metadata: Metadata = { title: "Analytics" };

const RANGES = [7, 30, 90] as const;

function prevMonth(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export default async function AnalyticsPage({ searchParams }: PageProps<"/app/analytics">) {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("analytics.view")) redirect("/app");
  const sp = await searchParams;
  const days = RANGES.find((r) => String(r) === sp.days) ?? 30;
  const locale = await getLocale();
  const [m, dict] = await Promise.all([getMessages("growth", locale), getDictionary(locale)]);
  const t = m.analytics;
  const b = ctx.business;
  const [rawSummary, rawReports] = await Promise.all([
    analyticsSummary(b.id, days),
    prisma.monthlyReport.findMany({ where: { businessId: b.id }, orderBy: { month: "desc" }, take: 12, select: { month: true, summary: true } }),
  ]);
  // AI-written insights and report summaries, shown in the interface language.
  const [insightsText, reports] = await Promise.all([
    localize(b.id, rawSummary.insights.map((i) => ({ title: i.title, detail: i.detail })), locale),
    localize(b.id, rawReports, locale),
  ]);
  const s = { ...rawSummary, insights: rawSummary.insights.map((i, n) => ({ ...i, ...insightsText[n] })) };
  const lastMonth = prevMonth(currentMonth(b.timezone));
  const monthName = (mm: string) => new Intl.DateTimeFormat(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mm}-01T00:00:00Z`));

  const kpis: { label: string; value: string; change?: number; icon: LucideIcon }[] = [
    { label: t.kpis.reach, value: num(s.totals.reach, locale, true), change: s.change.reach, icon: Users },
    { label: t.kpis.views, value: num(s.totals.views, locale, true), change: s.change.views, icon: Eye },
    { label: t.engagementRate, value: pct(s.totals.engagementRate, locale), change: s.change.engagementRate, icon: Heart },
    { label: t.kpis.posts, value: num(s.totals.posts, locale), change: s.change.posts, icon: Send },
    { label: t.kpis.saves, value: num(s.totals.saves, locale, true), icon: Bookmark },
    { label: t.kpis.followers, value: num(s.totals.followers, locale, true), icon: Users },
  ];
  const maxTypeReach = Math.max(1, ...s.byType.map((x) => x.avgReach));

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          <nav className="inline-flex gap-1 rounded-full border border-border bg-surface p-1">
            {RANGES.map((r) => (
              <Link key={r} href={`/app/analytics?days=${r}`} className={cn("rounded-full px-3.5 py-1.5 text-sm", r === days ? "bg-foreground text-background" : "text-muted hover:text-foreground")}>{t.range[r]}</Link>
            ))}
          </nav>
        }
      />

      {!s.hasData ? (
        <EmptyState icon={BarChart3} title={t.empty} description={t.emptyDesc} />
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
                <div className="flex items-center gap-1.5 text-xs text-muted"><k.icon className="size-3.5" /> {k.label}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums">{k.value}</div>
                {k.change !== undefined && k.change !== 0 && (
                  <div className={cn("mt-1 inline-flex items-center gap-0.5 text-xs", k.change > 0 ? "text-emerald-700" : "text-rose-700")} title={t.vsPrev}>
                    {k.change > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                    {pct(Math.abs(k.change), locale)}
                  </div>
                )}
              </div>
            ))}
          </section>

          <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
            <h2 className="mb-4 font-semibold">{t.trend}</h2>
            <AreaChart data={s.series.map((d) => ({ date: d.date, value: d.reach }))} valueLabel={t.kpis.reach} locale={intlLocale(locale)} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
              <h2 className="mb-4 font-semibold">{t.byType}</h2>
              <ul className="flex flex-col gap-3">
                {s.byType.map((x) => (
                  <li key={x.type} className="grid grid-cols-[6rem_1fr_auto] items-center gap-3 text-sm">
                    <span>{dict.contentType[x.type]} <span className="text-xs text-muted">({x.count})</span></span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-surface-muted"><span className="block h-full rounded-e-full bg-brand" style={{ width: `${(x.avgReach / maxTypeReach) * 100}%` }} /></span>
                    <span className="tabular-nums text-muted" title={t.avgReach}>{num(x.avgReach, locale, true)} · {pct(x.engagementRate, locale)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">{t.avgReach} · {t.engagementRate}</p>
            </section>

            <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
              <h2 className="mb-4 flex items-center gap-2 font-semibold"><Lightbulb className="size-4 text-amber-500" /> {t.insights}</h2>
              {s.insights.length === 0 ? (
                <p className="text-sm text-muted">{t.noInsights}</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {s.insights.map((i) => (
                    <li key={i.id} className="rounded-2xl bg-surface-muted/70 p-3.5">
                      <p className="font-medium">{i.title}</p>
                      {i.detail && <p className="mt-0.5 text-sm text-muted">{i.detail}</p>}
                    </li>
                  ))}
                </ul>
              )}
              {s.topHours.length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium"><Clock className="size-4" /> {t.bestHours}</h3>
                  <div className="flex flex-wrap gap-2">
                    {s.topHours.map((h) => <span key={h.hour} dir="ltr" className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand">{String(h.hour).padStart(2, "0")}:00</span>)}
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {([[t.bestPosts, s.bestPosts], [t.bestReels, s.bestReels], [t.worst, s.worst]] as const).map(([title, rows]) => rows.length > 0 && (
              <section key={title} className="rounded-3xl border border-border bg-surface p-5 shadow-soft">
                <h2 className="mb-3 font-semibold">{title}</h2>
                <ol className="flex flex-col divide-y divide-border">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <Link href={`/app/content/${r.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-brand">
                        <span className="min-w-0 truncate">{r.title ?? dict.contentType[r.type]}</span>
                        <span className="shrink-0 tabular-nums text-muted">{num(r.reach, locale, true)} · {pct(r.engagementRate, locale)}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}

      <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold"><FileText className="size-4" /> {t.reports}</h2>
          {ctx.permissions.includes("content.create") && !reports.some((r) => r.month === lastMonth) && <GenerateReport month={lastMonth} label={t.generateReport} />}
        </div>
        {reports.length === 0 ? (
          <p className="text-sm text-muted">{t.noReports}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {reports.map((r) => (
              <li key={r.month}>
                <Link href={`/app/analytics/reports/${r.month}`} className="block h-full rounded-2xl border border-border p-4 transition hover:border-brand/40 hover:shadow-soft">
                  <p className="font-semibold">{monthName(r.month)}</p>
                  {r.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{r.summary}</p>}
                  <p className="mt-2 text-sm font-medium text-brand">{t.viewReport} ←</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
