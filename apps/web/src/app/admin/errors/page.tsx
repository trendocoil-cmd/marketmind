import { prisma } from "@marketmind/db";
import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { dateTime } from "@/lib/format";
import { resolveErrorAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, Table, td } from "../ui";

export default async function AdminErrors() {
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const e = t.errors;
  const [errors, jobs, auditLog] = await Promise.all([
    prisma.systemError.findMany({ where: { resolved: false }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.jobRecord.findMany({ where: { status: "FAILED" }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 50, include: { actor: { select: { email: true } } } }),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.errors} />
      <Panel title={`${t.overview.errors} (${errors.length})`} actions={errors.length > 0 && (
        <AForm action={resolveErrorAction} inline submit={e.resolveAll} variant="secondary"><input type="hidden" name="all" value="1" /></AForm>
      )}>
        <Table head={[t.common.created, e.source, e.message, ""]} empty={errors.length === 0 && t.common.none}>
          {errors.map((x) => (
            <tr key={x.id} className="align-top">
              <td className={`${td} whitespace-nowrap text-xs`}>{dateTime(x.createdAt, locale)}</td>
              <td className={`${td} font-mono text-xs`} dir="ltr">{x.source}{x.code && ` · ${x.code}`}</td>
              <td className={td}>
                <details><summary className="cursor-pointer" dir="ltr">{x.message.slice(0, 160)}</summary><pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-muted p-2 text-[11px]" dir="ltr">{x.stack ?? JSON.stringify(x.context, null, 2)}</pre></details>
              </td>
              <td className={td}><AForm action={resolveErrorAction} inline submit={e.resolve} variant="ghost"><input type="hidden" name="errorId" value={x.id} /></AForm></td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel title={e.jobs}>
        <Table head={[t.common.created, e.job, e.attempts, e.message]} empty={jobs.length === 0 && t.common.none}>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td className={`${td} whitespace-nowrap text-xs`}>{dateTime(j.createdAt, locale)}</td>
              <td className={`${td} font-mono text-xs`} dir="ltr">{j.queue}/{j.name}</td>
              <td className={td}>{j.attempts}</td>
              <td className={`${td} text-xs`} dir="ltr">{j.error?.slice(0, 200)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel title={e.audit}>
        <Table head={[t.common.created, e.actor, e.action, ""]} empty={auditLog.length === 0 && t.common.none}>
          {auditLog.map((a) => (
            <tr key={a.id}>
              <td className={`${td} whitespace-nowrap text-xs`}>{dateTime(a.createdAt, locale)}</td>
              <td className={`${td} text-xs`} dir="ltr">{a.actor?.email ?? "system"}</td>
              <td className={`${td} font-mono text-xs`} dir="ltr">{a.action}</td>
              <td className={`${td} text-xs text-muted`} dir="ltr">{a.targetType ? `${a.targetType}:${a.targetId}` : ""} {a.ipAddress}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
