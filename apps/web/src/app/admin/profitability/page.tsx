import { profitability } from "@marketmind/services/admin";
import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { pct } from "@/lib/format";
import { Panel, Table, td } from "../ui";

export default async function AdminProfitability() {
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const p = t.profitability;
  const rows = await profitability(200);
  const f = (n: number) => n.toFixed(2);
  const total = rows.reduce((a, r) => ({ rev: a.rev + r.revenueIls, cost: a.cost + r.totalCostIls }), { rev: 0, cost: 0 });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.profitability} subtitle={p.note} />
      <div className="grid grid-cols-3 gap-3">
        {[[p.revenue, f(total.rev)], [p.cost, f(total.cost)], [p.margin, f(total.rev - total.cost)]].map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-border bg-surface p-4 shadow-soft"><p className="text-xs text-muted">{l}</p><p className="mt-1 text-xl font-bold tabular-nums">{v}</p></div>
        ))}
      </div>
      <Panel>
        <Table head={[p.business, p.plan, p.revenue, p.text, p.image, p.video, p.storage, p.cost, p.margin, p.marginPct]} empty={rows.length === 0 && t.common.none}>
          {rows.map((r) => (
            <tr key={r.businessId} className="tabular-nums">
              <td className={td}>{r.name}</td>
              <td className={td}>{r.plan}</td>
              <td className={td}>{f(r.revenueIls)}</td>
              <td className={td}>{f(r.costUsd.text)}</td>
              <td className={td}>{f(r.costUsd.image)}</td>
              <td className={td}>{f(r.costUsd.video)}</td>
              <td className={td}>{f(r.costUsd.storage)}</td>
              <td className={td}>{f(r.totalCostIls)}</td>
              <td className={cn(td, r.marginIls < 0 && "font-semibold text-rose-700")}>{f(r.marginIls)}</td>
              <td className={td}>{r.marginPct === null ? "—" : pct(r.marginPct, locale)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
