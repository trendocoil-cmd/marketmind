import { prisma } from "@marketmind/db";
import { ADAPTER_CATALOG } from "@marketmind/services/ai/adapters";
import { providerStatus } from "@marketmind/services/ai/runtime";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/primitives";
import { getLocale, getMessages } from "@/i18n/server";
import { saveProviderAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, input } from "../ui";

const KINDS = ["TEXT", "IMAGE", "VIDEO", "VOICE", "PRESENTER"] as const;
const ENV_KEY: Record<string, string> = { anthropic: "ANTHROPIC_API_KEY", "openai-image": "OPENAI_API_KEY" };

export default async function AdminProviders() {
  const t = await getMessages("admin", await getLocale());
  const p = t.providers;
  const [rows, status] = await Promise.all([prisma.aIProvider.findMany({ orderBy: [{ kind: "asc" }, { priority: "asc" }] }), providerStatus()]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.providers} subtitle={p.subtitle} />
      {KINDS.map((kind) => {
        const mine = rows.filter((r) => r.kind === kind);
        const catalog = ADAPTER_CATALOG[kind].filter((c) => !mine.some((m) => m.key === c.key));
        return (
          <Panel key={kind} title={p.kind[kind]} actions={
            <span className="flex flex-wrap items-center gap-1 text-xs text-muted">{p.status}: {status[kind].length ? status[kind].map((k) => <Badge key={k} tone={k === "mock" ? "amber" : "emerald"}>{k === "mock" ? p.mock : k}</Badge>) : "—"}</span>
          }>
            <div className="flex flex-col divide-y divide-border">
              {mine.map((r) => {
                const keyState = r.apiKeyEncrypted ? p.keySet : ENV_KEY[r.key] && process.env[ENV_KEY[r.key]!] ? p.keyEnv : r.key === "mock" ? "—" : p.keyMissing;
                return (
                  <AForm key={r.id} action={saveProviderAction} submit={t.common.save} saved={t.common.saved} className="px-5 py-4">
                    <input type="hidden" name="providerId" value={r.id} />
                    <input type="hidden" name="kind" value={kind} />
                    <input type="hidden" name="key" value={r.key} />
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="flex flex-col gap-1 text-xs text-muted">{p.name}<input name="name" defaultValue={r.name} className={input} /></label>
                      <label className="flex flex-col gap-1 text-xs text-muted">{p.model}<input name="model" defaultValue={r.model ?? ""} dir="ltr" className={input} /></label>
                      <label className="flex flex-col gap-1 text-xs text-muted">{p.priority}<input name="priority" type="number" defaultValue={r.priority} className={`${input} w-20`} /></label>
                      <label className="flex flex-col gap-1 text-xs text-muted">{p.cost}<input name="costUsd" type="number" step="0.0001" defaultValue={r.costPerUnit / 10_000} className={`${input} w-28`} dir="ltr" /></label>
                      <label className="flex flex-col gap-1 text-xs text-muted">{p.unit}<input name="costUnit" defaultValue={r.costUnit} dir="ltr" className={`${input} w-28`} /></label>
                      <label className="inline-flex h-9 items-center gap-2 text-sm"><input type="checkbox" name="isEnabled" defaultChecked={r.isEnabled} className="accent-[var(--brand)]" /> {p.enabled}</label>
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <span className="text-xs text-muted">{p.apiKey}: <Badge tone={keyState === p.keyMissing ? "red" : "slate"}>{keyState}</Badge></span>
                      {r.key !== "mock" && <input name="apiKey" type="password" autoComplete="off" placeholder={p.newKey} className={`${input} w-72`} dir="ltr" />}
                      {r.apiKeyEncrypted && <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" name="clearKey" /> {p.clearKey}</label>}
                    </div>
                  </AForm>
                );
              })}
              {catalog.map((c) => (
                <AForm key={c.key} action={saveProviderAction} inline submit={`${p.addProvider}: ${c.name}`} variant="secondary" className="px-5 py-3">
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="key" value={c.key} />
                  <input type="hidden" name="name" value={c.name} />
                  <input type="hidden" name="model" value={c.defaultModel} />
                  <input type="hidden" name="costUnit" value={c.costUnit} />
                  <input type="hidden" name="priority" value={10 * (mine.filter((m) => m.key !== "mock").length + 1)} />
                </AForm>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
