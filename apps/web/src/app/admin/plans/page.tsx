import { LIMIT_KEYS } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { getTrialSettings } from "@marketmind/services/entitlements";
import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { loc } from "@/lib/format";
import { updatePackAction, updatePlanAction, updateTrialAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, input } from "../ui";

const n = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

function Num({ label, name, value, step }: { label: string; name: string; value: string | number; step?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <input name={name} type="number" step={step ?? "1"} defaultValue={value} className={input} dir="ltr" />
    </label>
  );
}

function Check({ label, name, checked }: { label: string; name: string; checked: boolean }) {
  return <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={checked} className="accent-[var(--brand)]" /> {label}</label>;
}

export default async function AdminPlans() {
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const p = t.plans;
  const [plans, packs, trial] = await Promise.all([
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" }, include: { limits: true } }),
    prisma.creditPack.findMany({ orderBy: [{ type: "asc" }, { price: "asc" }] }),
    getTrialSettings(),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.plans} />
      {plans.map((plan) => (
        <Panel key={plan.id} title={`${plan.name} (${plan.key})`}>
          <AForm action={updatePlanAction} submit={t.common.save} saved={t.common.saved} className="p-5">
            <input type="hidden" name="planId" value={plan.id} />
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs text-muted">Name (he)<input name="nameHe" defaultValue={loc(plan.nameI18n, "he") || plan.name} className={input} /></label>
              <Num label={p.monthly} name="monthlyPrice" value={n(plan.monthlyPrice)} step="0.01" />
              <Num label={p.yearly} name="yearlyPrice" value={n(plan.yearlyPrice)} step="0.01" />
            </div>
            <div className="flex flex-wrap gap-5">
              <Check label={p.active} name="isActive" checked={plan.isActive} />
              <Check label={p.public} name="isPublic" checked={plan.isPublic} />
              <Check label={p.popular} name="isPopular" checked={plan.isPopular} />
            </div>
            <p className="text-xs font-semibold text-muted">{p.credits}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Num label={p.gen} name="generationCredits" value={plan.generationCredits} />
              <Num label={p.img} name="imageCredits" value={plan.imageCredits} />
              <Num label={p.vid} name="videoCredits" value={plan.videoCredits} />
            </div>
            <p className="text-xs font-semibold text-muted">{p.limits}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {LIMIT_KEYS.map((k) => <Num key={k} label={k} name={`limits.${k}`} value={plan.limits.find((l) => l.key === k)?.value ?? 0} />)}
            </div>
          </AForm>
        </Panel>
      ))}

      <Panel title={p.trial}>
        <AForm action={updateTrialAction} submit={t.common.save} saved={t.common.saved} className="p-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs text-muted">{p.trialMode}
              <select name="mode" defaultValue={trial.mode} className={input}>
                {(["days", "none"] as const).map((m) => <option key={m} value={m}>{p.trialModes[m]}</option>)}
              </select>
            </label>
            <Num label={p.trialDays} name="days" value={trial.days} />
            <Num label={p.freePosts} name="freePosts" value={trial.freePosts} />
            <Num label={p.freeReels} name="freeReels" value={trial.freeReels} />
          </div>
          <Check label={p.requireCard} name="requireCard" checked={trial.requireCard} />
        </AForm>
      </Panel>

      <Panel title={p.packs}>
        <div className="flex flex-col divide-y divide-border">
          {packs.map((pk) => (
            <AForm key={pk.id} action={updatePackAction} inline submit={t.common.save} saved="✓" className="px-5 py-3">
              <input type="hidden" name="packId" value={pk.id} />
              <span className="w-48 text-sm font-medium">{loc(pk.name, locale) || pk.key} <span className="text-xs text-muted">({pk.type})</span></span>
              <Num label={p.amount} name="amount" value={pk.amount} />
              <Num label={p.price} name="price" value={n(pk.price)} step="0.01" />
              <Check label={p.active} name="isActive" checked={pk.isActive} />
            </AForm>
          ))}
        </div>
      </Panel>
    </div>
  );
}
