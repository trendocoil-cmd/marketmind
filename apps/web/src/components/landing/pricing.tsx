"use client";

import { Check, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Rail } from "@/components/landing/rail";
import { buttonVariants } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { fmt } from "@/i18n/messages/define";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";

export interface PricingPlan {
  key: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number | null;
  currency: string;
  isPopular: boolean;
  features: string[];
}

export function Pricing({ plans, t, locale, trialDays, ctaHref = "/signup" }: { plans: PricingPlan[]; t: Messages<"landing">["pricing"]; locale: Locale; trialDays: number; ctaHref?: string }) {
  const [yearly, setYearly] = useState(false);
  const hasYearly = plans.some((p) => p.yearlyPrice);
  return (
    <div className="flex flex-col items-center gap-10">
      {hasYearly && (
        <div className="inline-flex items-center gap-1 rounded-full border border-border bg-surface p-1 shadow-soft" role="radiogroup">
          {[false, true].map((y) => (
            <button
              key={String(y)}
              type="button"
              role="radio"
              aria-checked={yearly === y}
              onClick={() => setYearly(y)}
              className={cn("flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium transition", yearly === y ? "bg-foreground text-background shadow-soft" : "text-muted hover:text-foreground")}
            >
              {y ? t.yearly : t.monthly}
              {y && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">{t.save}</span>}
            </button>
          ))}
        </div>
      )}
      <Rail label={t.title} className="w-full max-w-6xl" grid="md:grid-cols-3 md:gap-6" itemClassName="pt-4">
        {plans.map((p) => {
          const price = yearly && p.yearlyPrice ? p.yearlyPrice : p.monthlyPrice;
          return (
            <div
              key={p.key}
              className={cn(
                "relative flex w-full flex-col rounded-3xl border bg-surface p-6 transition hover:shadow-lift sm:p-7",
                p.isPopular ? "border-transparent ring-2 ring-brand" : "border-border",
              )}
            >
              {p.isPopular && (
                <span className="absolute -top-3.5 start-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-brand px-3 py-1 text-xs font-semibold text-white rtl:translate-x-1/2">
                  <Sparkles className="size-3" /> {t.popular}
                </span>
              )}
              <h3 className="text-lg font-semibold">{p.name}</h3>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-4xl font-bold tracking-tight">{money(price, p.currency, locale)}</span>
                <span className="text-sm text-muted">{yearly && p.yearlyPrice ? t.perYear : t.perMonth}</span>
              </div>
              {trialDays > 0 && <p className="mt-2 text-sm font-medium text-emerald-600">{fmt(t.trial, { days: trialDays })}</p>}
              <ul className="my-7 flex flex-1 flex-col gap-3">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand-100 text-brand"><Check className="size-3" strokeWidth={3} /></span>
                    {f}
                  </li>
                ))}
              </ul>
              <Link href={`${ctaHref}?plan=${p.key}${yearly ? "&interval=year" : ""}`} className={buttonVariants({ variant: p.isPopular ? "primary" : "secondary", size: "lg", className: "w-full" })}>
                {t.cta}
              </Link>
            </div>
          );
        })}
      </Rail>
      <p className="text-xs text-muted">{t.vat}</p>
    </div>
  );
}
