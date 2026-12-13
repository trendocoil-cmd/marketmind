import { CalendarCheck, ChartNoAxesCombined, CheckCircle2, Heart, MessageCircle, Sparkles, Store, Target } from "lucide-react";
import { InstagramIcon } from "@/components/icons";
import type { Messages } from "@/i18n/messages";

/** Animated "how the machine works" visual: Profile → Strategy → Generated → Approval → Published → Analytics. */
export function HeroVisual({ t, businessName }: { t: Messages<"landing">["flow"]; businessName: string }) {
  const steps = [
    { icon: Store, label: t.profile, color: "#0EA5E9" },
    { icon: Target, label: t.strategy, color: "#6D4AFF" },
    { icon: Sparkles, label: t.generated, color: "#EC4899" },
    { icon: CheckCircle2, label: t.approval, color: "#10B981" },
    { icon: InstagramIcon, label: t.published, color: "#F97316" },
    { icon: ChartNoAxesCombined, label: t.analytics, color: "#8B5CF6" },
  ];
  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="absolute -inset-10 -z-10 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--brand)_22%,transparent),transparent)] blur-2xl" aria-hidden />
      <div className="grid grid-cols-[1fr_auto] items-center gap-4 sm:gap-6">
        {/* Pipeline */}
        <ol className="relative flex flex-col gap-2.5">
          <span className="absolute inset-y-4 start-[1.35rem] w-0.5 animate-flow rounded-full bg-[linear-gradient(180deg,var(--brand),var(--brand-accent),var(--brand))] bg-[length:100%_200%]" aria-hidden />
          {steps.map((s, i) => (
            <li
              key={s.label}
              className="glass relative flex animate-fade-up items-center gap-3 rounded-2xl border border-border/80 p-2.5 pe-4 shadow-soft"
              style={{ animationDelay: `${i * 120}ms` }}
            >
              <span className="relative grid size-9 shrink-0 place-items-center rounded-xl text-white shadow-soft" style={{ background: s.color }}>
                <s.icon className="size-4.5" />
              </span>
              <span className="text-sm font-medium">{s.label}</span>
              {i === 3 && <span className="ms-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">{t.approved}</span>}
              {i === 4 && <span className="ms-auto rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">{t.live}</span>}
            </li>
          ))}
        </ol>

        {/* Phone with the generated post */}
        <div className="hidden w-48 animate-float sm:block lg:w-56">
          <div className="rounded-[2rem] border-[6px] border-foreground/90 bg-surface p-2 shadow-lift">
            <div className="flex items-center gap-2 px-1 py-1.5">
              <span className="size-6 rounded-full bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))]" />
              <span className="truncate text-[11px] font-semibold" dir="ltr">{businessName}</span>
            </div>
            <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-[linear-gradient(150deg,#ffd1dc,#c4b5fd_55%,#93c5fd)]">
              <div className="absolute inset-0 grid place-items-center p-3 text-center">
                <span className="rounded-xl bg-white/85 px-3 py-2 text-xs font-bold leading-snug text-foreground shadow-soft">☕ {t.generated}</span>
              </div>
            </div>
            <div className="flex items-center gap-3 px-1 pt-2 text-foreground/80">
              <Heart className="size-4 fill-rose-500 text-rose-500" />
              <MessageCircle className="size-4" />
              <span className="ms-auto flex items-center gap-1 text-[10px] text-muted"><CalendarCheck className="size-3" />19:00</span>
            </div>
            <div className="px-1 pb-1 pt-1.5">
              <div className="h-1.5 w-4/5 rounded-full bg-surface-muted" />
              <div className="mt-1 h-1.5 w-3/5 rounded-full bg-surface-muted" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
