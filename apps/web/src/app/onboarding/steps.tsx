"use client";

import { CheckCircle2, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { InstagramIcon } from "@/components/icons";
import { AssistedInstagram } from "@/components/social/assisted-instagram";
import { MediaThumb, Uploader, type UploadedMedia } from "@/components/media/uploader";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChipGroup, ColorPicker } from "@/components/ui/chips";
import { Field, FormAlert, SubmitButton, fieldError, type FormState } from "@/components/ui/form";
import { Label, Textarea } from "@/components/ui/primitives";
import { LOCALE_LABELS, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { fmt } from "@/i18n/messages/define";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { choosePlan, launchTeam, nextStep, removeAsset, saveAudienceStep, saveBrandStep, saveBusinessStep, saveGoalsStep } from "./actions";

type T = Messages<"onboarding">;

/** When embedded (Settings), forms save in place: no wizard chrome, a plain Save button and a success note. */
export type Embedded = { save: string; saved: string };

function StepShell({ title, subtitle, children, embedded }: { title: string; subtitle: string; children: React.ReactNode; embedded?: Embedded }) {
  if (embedded) {
    return (
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </section>
    );
  }
  return (
    <div className="animate-fade-up">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      <p className="mt-2 text-muted">{subtitle}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}

function Footer({ t, step, submitLabel, skip, embedded }: { t: T; step: number; submitLabel?: string; skip?: () => void; embedded?: Embedded }) {
  if (embedded) {
    return (
      <div className="flex justify-end border-t border-border pt-5">
        <input type="hidden" name="_embedded" value="1" />
        <SubmitButton>{embedded.save}</SubmitButton>
      </div>
    );
  }
  return (
    <div className="mt-8 flex flex-col-reverse items-stretch gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
      {step > 1 ? <Link href={`/onboarding?step=${step - 1}`} className={buttonVariants({ variant: "ghost" })}>{t.back}</Link> : <span />}
      <div className="flex flex-col gap-3 sm:flex-row">
        {skip && <Button type="button" variant="secondary" onClick={skip}>{t.skip}</Button>}
        <SubmitButton variant="gradient" size="lg">{submitLabel ?? t.saveContinue}</SubmitButton>
      </div>
    </div>
  );
}

function TextArea({ label, name, hint, defaultValue, placeholder, rows = 3, required, error }: { label: string; name: string; hint?: string; defaultValue?: string; placeholder?: string; rows?: number; required?: boolean; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`f-${name}`}>{label}{required && <span aria-hidden className="ms-0.5 text-red-600">*</span>}</Label>
      <Textarea id={`f-${name}`} name={name} defaultValue={defaultValue} placeholder={placeholder} rows={rows} required={required} aria-invalid={!!error} aria-describedby={error ? `f-${name}-err` : undefined} className={cn("min-h-0", error && "border-red-500")} />
      {error && <p id={`f-${name}-err`} role="alert" className="text-xs text-red-600">{error}</p>}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export interface BusinessDefaults {
  name?: string; category?: string; description?: string; city?: string; address?: string; serviceArea?: string; phone?: string; whatsapp?: string; website?: string; languages?: string[]; contentLanguage?: string; products?: string; usp?: string;
}

export function BusinessStep({ t, d, embedded }: { t: T; embedded?: Embedded; d: BusinessDefaults }) {
  const [state, action] = useActionState(saveBusinessStep, null);
  const e = (n: string) => fieldError(state as FormState, n);
  return (
    <StepShell title={t.business.title} subtitle={t.business.subtitle} embedded={embedded}>
      <form action={action} className="flex flex-col gap-5" noValidate>
        <FormAlert state={state as FormState} success={embedded?.saved} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t.business.name} name="name" required defaultValue={d.name} error={e("name")} />
          <Field label={t.business.category} name="category" error={e("category")}>
            <select id="f-category" name="category" defaultValue={d.category ?? ""} className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-ring">
              <option value="">{t.business.categoryPlaceholder}</option>
              {Object.entries(t.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t.business.website} name="website" type="url" dir="ltr" placeholder="https://" defaultValue={d.website} hint={t.business.websiteHint} error={e("website")} />
        <TextArea label={t.business.description} name="description" defaultValue={d.description} placeholder={t.business.descriptionPlaceholder} error={e("description")} />
        <TextArea label={t.business.products} name="products" defaultValue={d.products} hint={t.business.productsHint} rows={4} error={e("products")} />
        <TextArea label={t.business.usp} name="usp" defaultValue={d.usp} hint={t.business.uspHint} />
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label={t.business.city} name="city" defaultValue={d.city} />
          <Field label={t.business.address} name="address" defaultValue={d.address} />
          <Field label={t.business.serviceArea} name="serviceArea" defaultValue={d.serviceArea} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t.business.phone} name="phone" type="tel" dir="ltr" defaultValue={d.phone} />
          <Field label={t.business.whatsapp} name="whatsapp" type="tel" dir="ltr" defaultValue={d.whatsapp} />
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t.business.languages}</Label>
          <ChipGroup name="contentLanguage" multiple={false} options={(["he", "ar", "en"] as Locale[]).map((l) => ({ value: l, label: LOCALE_LABELS[l] }))} defaultValue={[d.contentLanguage ?? d.languages?.[0] ?? "he"]} />
          <p className="text-xs text-muted">{t.business.languagesHint}</p>
        </div>
        <Footer t={t} step={1} embedded={embedded} />
      </form>
    </StepShell>
  );
}

export interface AudienceDefaults { audienceDescription?: string; ageMin?: number | null; ageMax?: number | null; gender?: string | null; audienceType?: string; regions?: string; interests?: string; pains?: string }

export function AudienceStep({ t, d, embedded }: { t: T; embedded?: Embedded; d: AudienceDefaults }) {
  const [state, action] = useActionState(saveAudienceStep, null);
  return (
    <StepShell title={t.audience.title} subtitle={t.audience.subtitle} embedded={embedded}>
      <form action={action} className="flex flex-col gap-5" noValidate>
        <FormAlert state={state as FormState} success={embedded?.saved} />
        <TextArea label={t.audience.description} name="audienceDescription" defaultValue={d.audienceDescription} placeholder={t.audience.descriptionPlaceholder} />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.audience.ageMin} name="ageMin" type="number" min={0} max={100} defaultValue={d.ageMin ?? 20} />
            <Field label={t.audience.ageMax} name="ageMax" type="number" min={0} max={120} defaultValue={d.ageMax ?? 55} />
          </div>
          <div className="flex flex-col gap-2">
            <Label>{t.audience.gender}</Label>
            <ChipGroup name="gender" multiple={false} options={Object.entries(t.audience.genders).map(([value, label]) => ({ value, label }))} defaultValue={[d.gender ?? "all"]} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t.audience.type}</Label>
          <ChipGroup name="audienceType" multiple={false} options={Object.entries(t.audience.types).map(([value, label]) => ({ value, label }))} defaultValue={[d.audienceType ?? "B2C"]} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t.audience.regions} name="regions" hint={t.audience.regionsHint} defaultValue={d.regions} />
          <Field label={t.audience.interests} name="interests" hint={t.audience.interestsHint} defaultValue={d.interests} />
        </div>
        <TextArea label={t.audience.pains} name="pains" hint={t.audience.painsHint} defaultValue={d.pains} />
        <Footer t={t} step={2} embedded={embedded} />
      </form>
    </StepShell>
  );
}

export function GoalsStep({ t, d, embedded }: { t: T; embedded?: Embedded; d: { goals: string[]; offers?: string } }) {
  const [state, action] = useActionState(saveGoalsStep, null);
  return (
    <StepShell title={t.goals.title} subtitle={t.goals.subtitle} embedded={embedded}>
      <form action={action} className="flex flex-col gap-6" noValidate>
        <FormAlert state={state as FormState} success={embedded?.saved} />
        <ChipGroup name="goals" max={3} options={Object.entries(t.goals.options).map(([value, label]) => ({ value, label }))} defaultValue={d.goals} className="gap-2.5" />
        <TextArea label={t.goals.offers} name="offers" hint={t.goals.offersHint} defaultValue={d.offers} />
        <Footer t={t} step={3} embedded={embedded} />
      </form>
    </StepShell>
  );
}

export function BrandStep({ t, d, embedded }: { t: T; embedded?: Embedded; d: { styles: string[]; customStyle?: string; tone?: string; colors: string[]; doNotSay?: string; ctas?: string; hashtags?: string; holidays: string[] } }) {
  const [state, action] = useActionState(saveBrandStep, null);
  return (
    <StepShell title={t.brand.title} subtitle={t.brand.subtitle} embedded={embedded}>
      <form action={action} className="flex flex-col gap-6" noValidate>
        <FormAlert state={state as FormState} success={embedded?.saved} />
        <div className="flex flex-col gap-2">
          <Label>{t.brand.styles}</Label>
          <ChipGroup name="styles" max={3} options={Object.entries(t.brand.styleOptions).map(([value, label]) => ({ value, label }))} defaultValue={d.styles} />
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t.brand.tone}</Label>
          <ChipGroup name="tone" multiple={false} options={Object.entries(t.brand.toneOptions).map(([value, label]) => ({ value, label }))} defaultValue={d.tone ? [d.tone] : ["friendly"]} />
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t.brand.colors}</Label>
          <ColorPicker name="colors" defaultValue={d.colors} addLabel={t.brand.addColor} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextArea label={t.brand.ctas} name="ctas" hint={t.brand.ctasHint} defaultValue={d.ctas} />
          <TextArea label={t.brand.doNotSay} name="doNotSay" hint={t.brand.doNotSayHint} defaultValue={d.doNotSay} />
        </div>
        <Field label={t.brand.hashtags} name="hashtags" hint={t.brand.hashtagsHint} dir="ltr" defaultValue={d.hashtags} />
        <div className="flex flex-col gap-2">
          <Label>{t.brand.holidays}</Label>
          <ChipGroup name="holidays" options={Object.entries(t.brand.holidayOptions).map(([value, label]) => ({ value, label }))} defaultValue={d.holidays} />
          <p className="text-xs text-muted">{t.brand.holidaysHint}</p>
        </div>
        <Footer t={t} step={4} embedded={embedded} />
      </form>
    </StepShell>
  );
}

export type AssetItem = UploadedMedia & { type: string };

export function AssetsStep({ t, assets, embedded }: { t: T; assets: AssetItem[]; embedded?: Embedded }) {
  const [items, setItems] = useState(assets);
  const [pending, start] = useTransition();
  const types = Object.entries(t.assets.types) as [string, string][];
  return (
    <StepShell title={t.assets.title} subtitle={t.assets.subtitle} embedded={embedded}>
      <div className="flex flex-col gap-6">
        {types.map(([type, label]) => {
          const mine = items.filter((i) => i.type === type);
          return (
            <section key={type} className="rounded-2xl border border-border bg-surface p-4">
              <h3 className="mb-3 text-sm font-semibold">{label}</h3>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {mine.map((m) => (
                  <MediaThumb key={m.id} media={m} onRemove={() => start(async () => {
                    if (m.assetId) await removeAsset({ assetId: m.assetId });
                    setItems((cur) => cur.filter((x) => x.id !== m.id));
                  })} />
                ))}
              </div>
              <Uploader
                compact
                className={cn(mine.length && "mt-3")}
                assetType={type}
                multiple={type !== "LOGO"}
                accept={type === "VIDEO" ? "video/*" : type === "LOGO" ? "image/*" : "image/*,video/*"}
                labels={t.assets}
                onUploaded={(m) => setItems((cur) => [...(type === "LOGO" ? cur.filter((x) => x.type !== "LOGO") : cur), { ...m, type }])}
              />
            </section>
          );
        })}
        {!embedded && (
          <form action={() => nextStep(5)}>
            <Footer t={t} step={5} submitLabel={pending ? "…" : undefined} />
          </form>
        )}
      </div>
    </StepShell>
  );
}

export function SocialStep({ t, connected, mock, status, assisted }: { t: T; connected: string | null; mock: boolean; status?: string; assisted?: { pending: boolean; phone?: string } | null }) {
  const statusMsg = status === "denied" ? t.social.denied : status === "error" || status === "no_account" ? t.social.error : status === "limit" ? t.social.limit : null;
  return (
    <StepShell title={t.social.title} subtitle={t.social.subtitle}>
      <div className="flex flex-col gap-5">
        {statusMsg && <FormAlert state={{ ok: false, error: statusMsg }} />}
        <div className="flex flex-col items-center gap-5 rounded-3xl border border-border bg-surface p-8 text-center shadow-soft">
          <span className="grid size-16 place-items-center rounded-2xl bg-[linear-gradient(45deg,#F58529,#DD2A7B,#8134AF,#515BD4)] text-white shadow-lift">
            <InstagramIcon className="size-8" />
          </span>
          {connected ? (
            <p className="flex items-center gap-2 text-lg font-semibold text-emerald-700"><CheckCircle2 className="size-5" />{fmt(t.social.connected, { username: connected })}</p>
          ) : assisted ? (
            <AssistedInstagram t={t.social.assisted} pending={assisted.pending} defaultPhone={assisted.phone} connectHref="/api/social/instagram/connect?back=/onboarding?step=6" />
          ) : (
            <>
              <a href="/api/social/instagram/connect?back=/onboarding?step=6" className={buttonVariants({ variant: "gradient", size: "lg" })}>
                <InstagramIcon className="size-5" /> {t.social.connect}
              </a>
              <p className="text-sm text-muted">{t.social.requirements}</p>
              {mock && <p className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">{t.social.mock}</p>}
            </>
          )}
          <ul className="flex flex-col gap-2 text-sm text-muted sm:flex-row sm:gap-5">
            {t.social.secure.map((s, i) => (
              <li key={s} className="flex items-center gap-1.5">{i === 0 ? <ShieldCheck className="size-4 text-emerald-600" /> : <Lock className="size-4 text-emerald-600" />}{s}</li>
            ))}
          </ul>
        </div>
        <form action={() => nextStep(6)}>
          <Footer t={t} step={6} submitLabel={connected || assisted?.pending ? t.saveContinue : t.skip} />
        </form>
      </div>
    </StepShell>
  );
}

export interface PlanOption { key: string; name: string; monthlyPrice: number; yearlyPrice: number | null; currency: string; isPopular: boolean; features: string[] }

export function PlanStep({ t, plans, trialDays, locale, activePlan, perMonth, initialPlan }: { t: T; plans: PlanOption[]; trialDays: number; locale: Locale; activePlan: string | null; perMonth: string; initialPlan?: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState(initialPlan && plans.some((p) => p.key === initialPlan) ? initialPlan : (plans.find((p) => p.isPopular)?.key ?? plans[0]?.key));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (activePlan) {
    return (
      <StepShell title={t.plan.title} subtitle={fmt(t.plan.active, { plan: activePlan })}>
        <form action={launchTeam}>
          <SubmitButton variant="gradient" size="lg" className="w-full">{t.plan.launch}</SubmitButton>
        </form>
      </StepShell>
    );
  }

  const go = (trial: boolean) => start(async () => {
    setError(null);
    const r = await choosePlan({ plan: selected!, interval: "MONTH", trial });
    if (!r.ok) setError(r.error);
    else if (r.data?.checkoutUrl) router.push(r.data.checkoutUrl);
  });

  return (
    <StepShell title={t.plan.title} subtitle={t.plan.subtitle}>
      {error && <div className="mb-4"><FormAlert state={{ ok: false, error }} /></div>}
      <div className="grid gap-4 md:grid-cols-3" role="radiogroup">
        {plans.map((p) => (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={selected === p.key}
            onClick={() => setSelected(p.key)}
            className={cn("flex flex-col rounded-2xl border-2 bg-surface p-5 text-start transition", selected === p.key ? "border-brand shadow-lift" : "border-border hover:border-brand/40")}
          >
            <span className="flex items-center justify-between">
              <span className="font-semibold">{p.name}</span>
              {p.isPopular && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-700">★</span>}
            </span>
            <span className="mt-2 text-2xl font-bold">{money(p.monthlyPrice, p.currency, locale)} <span className="text-sm font-normal text-muted">{perMonth}</span></span>
            <ul className="mt-3 flex flex-col gap-1.5 text-sm text-muted">
              {p.features.slice(0, 4).map((f) => <li key={f}>✓ {f}</li>)}
            </ul>
          </button>
        ))}
      </div>
      <div className="mt-8 flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:justify-end">
        <Link href="/onboarding?step=6" className={buttonVariants({ variant: "ghost", className: "sm:me-auto" })}>{t.back}</Link>
        {trialDays > 0 && <Button variant="gradient" size="lg" loading={pending} onClick={() => go(true)}>{fmt(t.plan.startTrial, { days: trialDays })}</Button>}
        <Button variant={trialDays > 0 ? "secondary" : "gradient"} size="lg" loading={pending} onClick={() => go(false)}>{t.plan.subscribe}</Button>
      </div>
    </StepShell>
  );
}

