import { adminOverview } from "@marketmind/services/admin";
import { AreaChart } from "@/components/charts/area-chart";
import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { intlLocale, money, num } from "@/lib/format";
import { Panel, Table, td } from "./ui";

export default async function AdminOverview() {
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const o = await adminOverview();
  const o2 = t.overview;
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const kpis: [string, string, boolean?][] = [
    [o2.mrr, money(o.mrr, o.currency, locale)], [o2.activeSubs, num(o.activeSubscriptions, locale)], [o2.trialing, num(o.trialing, locale)], [o2.users, num(o.users, locale)],
    [o2.businesses, num(o.businesses, locale)], [o2.signups30, num(o.signups30, locale)], [o2.canceled30, num(o.canceled30, locale)], [o2.aiCost, usd(o.aiCost30Usd)],
    [o2.aiCalls, num(o.aiCalls30, locale)], [o2.videoCost, usd(o.videoCost30Usd)], [o2.videoSeconds, num(Math.round(o.videoSeconds30), locale)],
    [o2.failedPubs, num(o.failedPublications30, locale), o.failedPublications30 > 0], [o2.openTickets, num(o.openTickets, locale), o.openTickets > 0], [o2.errors, num(o.unresolvedErrors, locale), o.unresolvedErrors > 0],
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.overview} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {kpis.map(([label, value, warn]) => (
          <div key={label} className={cn("rounded-2xl border bg-surface p-4 shadow-soft", warn ? "border-amber-300" : "border-border")}>
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <Panel title={o2.signups}>
        <div className="p-5"><AreaChart data={o.signupSeries.map((s) => ({ date: s.date, value: s.count }))} valueLabel={o2.signups} locale={intlLocale(locale)} height={180} /></div>
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={o2.byPlan}>
          <Table head={[o2.plan, o2.subs, o2.mrr]}>
            {o.byPlan.map((p) => (
              <tr key={p.key}><td className={td}>{p.name}</td><td className={td}>{p.count}</td><td className={td}>{money(p.mrr, "ILS", locale)}</td></tr>
            ))}
          </Table>
        </Panel>
        <Panel title={o2.connections}>
          <Table head={[t.common.status, "#"]} empty={Object.keys(o.connections).length === 0 && t.common.none}>
            {Object.entries(o.connections).map(([k, v]) => <tr key={k}><td className={td}>{k}</td><td className={td}>{v}</td></tr>)}
          </Table>
        </Panel>
      </div>
    </div>
  );
}
