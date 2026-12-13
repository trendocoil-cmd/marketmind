"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { PricingPlan } from "@/components/landing/pricing";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { buyCreditsAction, cancelSubscriptionAction, changePlanAction, resumeSubscriptionAction } from "../growth-actions";

type T = Messages<"growth">["billing"];

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  function go(fn: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>, done?: (data: unknown) => void) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      done?.(r.data);
      router.refresh();
    });
  }
  return { pending, error, note, setNote, go };
}

function redirectTo(url: string) {
  // Only follow same-app paths or https provider pages returned by our own server.
  if (url.startsWith("/") || url.startsWith("https://")) window.location.assign(url);
}

export function PlanPicker({ plans, currentKey, currentPrice, locale, t }: { plans: PricingPlan[]; currentKey: string | null; currentPrice: number; locale: Locale; t: T }) {
  const [yearly, setYearly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const { pending, error, note, setNote, go } = useRun();
  const hasYearly = !currentKey && plans.some((p) => p.yearlyPrice);
  return (
    <div className="flex flex-col gap-4">
      {hasYearly && (
        <div className="inline-flex w-fit gap-1 rounded-full border border-border bg-surface p-1">
          {[false, true].map((y) => (
            <button key={String(y)} type="button" onClick={() => setYearly(y)} className={cn("rounded-full px-4 py-1.5 text-sm", yearly === y ? "bg-foreground text-background" : "text-muted")}>
              {y ? t.yearly : t.monthly}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => {
          const isCurrent = p.key === currentKey;
          const price = yearly && p.yearlyPrice ? p.yearlyPrice : p.monthlyPrice;
          const label = isCurrent ? t.currentPlan : !currentKey ? t.choose : p.monthlyPrice > currentPrice ? t.upgrade : t.downgrade;
          return (
            <div key={p.key} className={cn("flex flex-col gap-3 rounded-3xl border bg-surface p-5 shadow-soft", isCurrent ? "border-brand ring-2 ring-brand/20" : "border-border", p.isPopular && !isCurrent && "border-brand/40")}>
              <div className="flex items-center justify-between">
                <h4 className="text-lg font-semibold">{p.name}</h4>
                {isCurrent && <span className="rounded-full bg-brand px-2 py-0.5 text-xs text-white">{t.currentPlan}</span>}
              </div>
              <p className="text-2xl font-bold">{money(price, p.currency, locale)} <span className="text-sm font-normal text-muted">/ {yearly && p.yearlyPrice ? t.yearly : t.monthly}</span></p>
              <ul className="flex flex-col gap-1.5 text-sm text-muted">
                {p.features.slice(0, 6).map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" />{f}</li>)}
              </ul>
              <Button
                className="mt-auto"
                variant={isCurrent ? "secondary" : p.isPopular ? "gradient" : "primary"}
                disabled={isCurrent || pending}
                loading={pending && busy === p.key}
                onClick={() => {
                  setBusy(p.key);
                  setNote(null);
                  go(() => changePlanAction({ planKey: p.key, interval: yearly ? "YEAR" : "MONTH" }), (d) => {
                    const r = d as { checkoutUrl?: string; scheduled?: boolean };
                    if (r.checkoutUrl) redirectTo(r.checkoutUrl);
                    else if (r.scheduled) setNote(t.scheduled);
                  });
                }}
              >
                {label}
              </Button>
            </div>
          );
        })}
      </div>
      {note && <p className="text-sm text-emerald-700">{note}</p>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
    </div>
  );
}

export function SubscriptionControls({ canceling, t }: { canceling: boolean; t: T }) {
  const { pending, error, go } = useRun();
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      {canceling ? (
        <Button size="sm" loading={pending} onClick={() => go(() => resumeSubscriptionAction({}))}>{t.resume}</Button>
      ) : (
        <Button size="sm" variant="ghost" className="text-danger" loading={pending} onClick={() => window.confirm(t.cancelConfirm) && go(() => cancelSubscriptionAction({}))}>{t.cancel}</Button>
      )}
      {error && <span className="text-sm text-danger" role="alert">{error}</span>}
    </div>
  );
}

export function BuyPack({ packKey, label }: { packKey: string; label: string }) {
  const { pending, error, go } = useRun();
  return (
    <>
      <Button size="sm" variant="secondary" className="mt-auto" loading={pending} onClick={() => go(() => buyCreditsAction({ packKey }), (d) => {
        const url = (d as { checkoutUrl: string | null }).checkoutUrl;
        if (url) redirectTo(url);
      })}>{label}</Button>
      {error && <span className="text-xs text-danger" role="alert">{error}</span>}
    </>
  );
}
