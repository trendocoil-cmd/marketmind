import { localize, reportView } from "@marketmind/services/localize";
import { prisma } from "@marketmind/db";
import { ArrowRight, Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages/define";
import { intlLocale, num, pct } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { PrintButton } from "./print";

export const metadata: Metadata = { title: "Monthly report" };

type Metrics = { posts: number; reach: number; views: number; saves: number; engagementRate: number; followerGrowth: number; previous?: { reach: number; views: number; engagementRate: number } };
type Rec = { whatWorked?: string[]; whatDidnt?: string[]; recommendations?: string[] };
type Plan = { focus?: string[]; contentMixChange?: string };
type Row = { id: string; title: string | null; type: "POST" | "CAROUSEL" | "REEL" | "STORY"; reach: number; engagementRate: number };

function List({ title, items, tone }: { title: string; items?: string[]; tone: string }) {
  return (
    items?.length ? (
      <section className="break-inside-avoid rounded-3xl border border-border bg-surface p-6 shadow-soft print:shadow-none">
        <h2 className="mb-3 font-semibold">{title}</h2>
        <ul className="flex flex-col gap-2">{items.map((i) => <li key={i} className="flex gap-2 text-sm"><span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tone}`} />{i}</li>)}</ul>
      </section>
    ) : null
  );
}

export default async function ReportPage({ params }: PageProps<"/app/analytics/reports/[month]">) {
  const { month } = await params;
  if (!/^\d{4}-\d{2}$/.test(month)) notFound();
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("analytics.view")) redirect("/app");
  const raw = await prisma.monthlyReport.findUnique({ where: { businessId_month: { businessId: ctx.business.id, month } } });
  if (!raw) notFound();
  const locale = await getLocale();
  // Narrative parts in the interface language (best-content rows are real posts and stay as published).
  const report = { ...raw, ...(await localize(ctx.business.id, reportView(raw), locale)) };
  const [m, a, dict] = await Promise.all([getMessages("growth", locale).then((x) => x.report), getMessages("growth", locale).then((x) => x.analytics), getDictionary(locale)]);
  const metrics = (report.metrics ?? {}) as Partial<Metrics>;
  const rec = (report.recommendations ?? {}) as Rec;
  const plan = (report.nextMonthPlan ?? {}) as Plan;
  const best = (Array.isArray(report.bestContent) ? report.bestContent : []) as Row[];
  const monthName = new Intl.DateTimeFormat(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));


  return (
    <article className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/app/analytics" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"><ArrowRight className="size-4 ltr:rotate-180" /> {a.title}</Link>
        <PrintButton label={m.download} icon={<Printer className="size-4" />} />
      </div>
      <header className="rounded-3xl bg-[linear-gradient(120deg,var(--brand),var(--brand-accent))] p-8 text-white">
        <p className="text-sm opacity-80">{ctx.business.name}</p>
        <h1 className="mt-1 text-3xl font-bold">{fmt(m.title, { month: monthName })}</h1>
        {report.summary && <p className="mt-4 max-w-2xl leading-relaxed opacity-95">{report.summary}</p>}
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          [a.kpis.posts, num(metrics.posts ?? 0, locale)],
          [a.kpis.reach, num(metrics.reach ?? 0, locale, true)],
          [a.engagementRate, pct(metrics.engagementRate ?? 0, locale)],
          [a.kpis.followers, `${(metrics.followerGrowth ?? 0) >= 0 ? "+" : ""}${num(metrics.followerGrowth ?? 0, locale)}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-border bg-surface p-4">
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <List title={m.highlights} items={rec.whatWorked} tone="bg-emerald-500" />
        <List title={m.lowlights} items={rec.whatDidnt} tone="bg-amber-500" />
      </div>

      {best.length > 0 && (
        <section className="rounded-3xl border border-border bg-surface p-6">
          <h2 className="mb-3 font-semibold">{a.bestPosts}</h2>
          <ol className="flex flex-col divide-y divide-border">
            {best.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 py-2.5 text-sm">
                <span className="truncate">{r.title ?? dict.contentType[r.type]}</span>
                <span className="tabular-nums text-muted">{num(r.reach, locale, true)} · {pct(r.engagementRate, locale)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <List title={m.recommendations} items={rec.recommendations} tone="bg-brand" />
      {(plan.focus?.length || plan.contentMixChange) && (
        <section className="rounded-3xl border border-brand/30 bg-brand-50/50 p-6">
          <h2 className="mb-3 font-semibold">{m.nextPlan}</h2>
          {plan.contentMixChange && <p className="mb-3 font-medium text-brand">{plan.contentMixChange}</p>}
          <div className="flex flex-wrap gap-2">{plan.focus?.map((f) => <span key={f} className="rounded-full bg-surface px-3 py-1 text-sm shadow-soft">{f}</span>)}</div>
        </section>
      )}
    </article>
  );
}
