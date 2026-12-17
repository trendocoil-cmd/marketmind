import { brand } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/primitives";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { dateTime } from "@/lib/format";
import { instagramAssisted } from "@marketmind/services/social/assisted";
import { setInstagramModeAction, setTicketStatusAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel } from "../ui";

export default async function AdminSupport({ searchParams }: PageProps<"/admin/support">) {
  const sp = await searchParams;
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const s = t.support;
  const assisted = await instagramAssisted();
  const tickets = await prisma.supportTicket.findMany({ orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 100 });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.support} />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="font-medium">{s.igMode}</p>
            <p className="text-sm text-muted">{assisted ? s.igOn : s.igOff}</p>
          </div>
          <AForm action={setInstagramModeAction} inline submit={assisted ? s.turnOff : s.turnOn} variant="secondary">
            <input type="hidden" name="assisted" value={assisted ? "0" : "1"} />
          </AForm>
        </div>
      </Panel>
      <Panel>
        {tickets.length === 0 && <p className="p-8 text-center text-sm text-muted">{t.common.none}</p>}
        <ul className="divide-y divide-border">
          {tickets.map((x) => (
            <li key={x.id} id={x.id} className={cn("flex flex-col gap-2 px-5 py-4", sp.ticket === x.id && "bg-brand-50/50")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{x.subject}</p>
                <Badge tone={x.status === "closed" ? "slate" : x.status === "pending" ? "amber" : "emerald"}>{s.statuses[x.status as keyof typeof s.statuses] ?? x.status}</Badge>
              </div>
              <p className="text-xs text-muted" dir="ltr">{x.email} · {dateTime(x.createdAt, locale)}</p>
              <p className="whitespace-pre-line text-sm">{x.message}</p>
              <div className="flex flex-wrap items-center gap-3">
                <a href={`mailto:${x.email}?subject=${encodeURIComponent(`Re: ${x.subject}`)}&from=${encodeURIComponent(brand.supportEmail)}`} className="text-sm text-brand hover:underline">{s.reply}</a>
                {(["pending", "closed", "open"] as const).filter((st) => st !== x.status).map((st) => (
                  <AForm key={st} action={setTicketStatusAction} inline submit={st === "closed" ? s.close : st === "open" ? s.reopen : s.statuses.pending} variant="secondary">
                    <input type="hidden" name="ticketId" value={x.id} />
                    <input type="hidden" name="status" value={st} />
                  </AForm>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
