import { AGENTS, brand } from "@marketmind/core";
import { ArrowLeft, ArrowRight, BadgeCheck, Calendar, CheckCircle2, ChevronDown, Lightbulb, Quote, ShieldCheck, Sparkles, Star, XCircle } from "lucide-react";
import Link from "next/link";
import { AgentIcon, WhatsAppIcon } from "@/components/icons";
import { HeroVisual } from "@/components/landing/hero-visual";
import { Pricing } from "@/components/landing/pricing";
import { buttonVariants } from "@/components/ui/button";
import { dirOf } from "@/i18n/config";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { faqItems, pricingPlans, publishedTestimonials, trialDays } from "@/lib/public-data";

function SectionHead({ eyebrow, title, subtitle, className }: { eyebrow?: string; title: string; subtitle?: string; className?: string }) {
  return (
    <div className={cn("mx-auto mb-12 flex max-w-2xl flex-col items-center gap-3 text-center", className)}>
      {eyebrow && <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">{eyebrow}</span>}
      <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{title}</h2>
      {subtitle && <p className="text-lg text-pretty text-muted">{subtitle}</p>}
    </div>
  );
}

export default async function LandingPage() {
  const locale = await getLocale();
  const [t, dict, plans, days, testimonials, faq] = await Promise.all([
    getMessages("landing", locale),
    getDictionary(locale),
    pricingPlans(locale),
    trialDays(),
    publishedTestimonials(locale),
    faqItems(locale),
  ]);
  const Arrow = dirOf(locale) === "rtl" ? ArrowLeft : ArrowRight;

  return (
    <>
      {/* ───── Hero ───── */}
      <section className="relative overflow-hidden">
        <div className="bg-grid absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" aria-hidden />
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
          <div className="flex flex-col items-center gap-6 text-center lg:items-start lg:text-start">
            <span className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-medium shadow-soft sm:text-sm">
              <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-emerald-500" /></span>
              {t.hero.badge}
            </span>
            <h1 className="animate-fade-up text-4xl font-bold leading-[1.1] tracking-tight text-balance [animation-delay:80ms] sm:text-5xl lg:text-6xl">
              {t.hero.title}
              <br />
              <span className="text-gradient">{t.hero.titleHighlight}</span>
            </h1>
            <p className="max-w-xl animate-fade-up text-lg leading-relaxed text-pretty text-muted [animation-delay:160ms] sm:text-xl">{t.hero.subtitle}</p>
            <div className="flex w-full animate-fade-up flex-col gap-3 [animation-delay:240ms] sm:w-auto sm:flex-row">
              <Link href="/signup" className={buttonVariants({ variant: "gradient", size: "lg" })}>
                {t.hero.primary} <Arrow className="size-4" />
              </Link>
              <a href="#how" className={buttonVariants({ variant: "secondary", size: "lg" })}>{t.hero.secondary}</a>
            </div>
            <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-emerald-600" />{t.hero.trust}</p>
          </div>
          <HeroVisual t={t.flow} businessName="@your.business" />
        </div>

        {/* The loop: researches → thinks → plans → … → learns */}
        <div className="border-y border-border bg-surface/70">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2 gap-y-2 px-4 py-5 text-sm font-medium sm:px-6">
            {t.loop.map((w, i) => (
              <span key={w} className="flex items-center gap-2">
                <span className="rounded-full bg-surface-muted px-3 py-1">{w}</span>
                {i < t.loop.length - 1 && <Arrow className="size-3.5 text-muted" />}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ───── Industries ───── */}
      <section className="py-12" aria-label={t.industries.title}>
        <p className="mb-6 text-center text-sm font-medium text-muted">{t.industries.title}</p>
        <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
          <div className="flex w-max animate-marquee gap-3">
            {[...t.industries.list, ...t.industries.list].map((x, i) => (
              <span key={i} className="whitespace-nowrap rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-medium shadow-soft" aria-hidden={i >= t.industries.list.length}>{x}</span>
            ))}
          </div>
        </div>
      </section>

      {/* ───── How it works ───── */}
      <section id="how" className="scroll-mt-20 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.how.eyebrow} title={t.how.title} subtitle={t.how.subtitle} />
          <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {t.how.steps.map((s, i) => (
              <li key={s.title} className="group relative rounded-3xl border border-border bg-surface p-6 shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
                <span className="mb-4 grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] text-lg font-bold text-white shadow-lift">{i + 1}</span>
                <h3 className="text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{s.desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───── AI team ───── */}
      <section className="relative overflow-hidden bg-foreground py-24 text-background">
        <div className="absolute inset-0 opacity-40 [background:radial-gradient(600px_circle_at_20%_10%,color-mix(in_oklab,var(--brand)_60%,transparent),transparent),radial-gradient(500px_circle_at_85%_90%,color-mix(in_oklab,var(--brand-accent)_45%,transparent),transparent)]" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mx-auto mb-12 flex max-w-2xl flex-col items-center gap-3 text-center">
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider">{t.team.eyebrow}</span>
            <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{t.team.title}</h2>
            <p className="text-lg text-white/70">{t.team.subtitle}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {AGENTS.map((a) => (
              <div key={a.key} className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur transition hover:border-white/25 hover:bg-white/10">
                <span className="mb-4 grid size-11 place-items-center rounded-xl" style={{ background: `${a.color}26`, color: a.color }}>
                  <AgentIcon name={a.icon} className="size-5" />
                </span>
                <h3 className="font-semibold">{a.title[locale]}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-white/65">{a.description[locale]}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── Features ───── */}
      <section id="features" className="scroll-mt-20 py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.features.eyebrow} title={t.features.title} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {t.features.items.map((f) => (
              <div key={f.title} className="rounded-2xl border border-border bg-surface p-5 shadow-soft">
                <h3 className="flex items-center gap-2 font-semibold"><BadgeCheck className="size-4.5 shrink-0 text-brand" />{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── Product demos ───── */}
      <section className="bg-surface-muted/60 py-24">
        <div className="mx-auto flex max-w-7xl flex-col gap-20 px-4 sm:px-6">
          {/* Calendar */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.demos.calendarTitle}</h3>
              <p className="mt-3 text-lg leading-relaxed text-muted">{t.demos.calendarDesc}</p>
            </div>
            <div className="rounded-3xl border border-border bg-surface p-5 shadow-lift">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Calendar className="size-4 text-brand" />{t.demos.calendarTitle}</div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 28 }, (_, i) => {
                  const kind = [2, 9, 16, 23].includes(i) ? "reel" : [0, 4, 7, 11, 14, 18, 21, 25].includes(i) ? "post" : [12].includes(i) ? "holiday" : null;
                  return (
                    <div key={i} className="flex aspect-square flex-col rounded-lg border border-border/70 p-1 text-[10px] text-muted">
                      {i + 1}
                      {kind && (
                        <span className={cn("mt-auto h-1.5 rounded-full", kind === "reel" ? "bg-pink-400" : kind === "post" ? "bg-brand" : "bg-amber-400")} />
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-end text-[11px] text-muted">{t.demos.sampleNote}</p>
            </div>
          </div>

          {/* Approval */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div className="lg:order-2">
              <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.demos.approvalTitle}</h3>
              <p className="mt-3 text-lg leading-relaxed text-muted">{t.demos.approvalDesc}</p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700"><WhatsAppIcon className="size-4" />{t.features.items[9]?.title}</p>
            </div>
            <div className="flex flex-col gap-3 rounded-3xl border border-border bg-surface p-5 shadow-lift lg:order-1">
              <div className="flex items-center gap-3 rounded-2xl bg-surface-muted p-3">
                <div className="size-14 shrink-0 rounded-xl bg-[linear-gradient(150deg,#ffd1dc,#c4b5fd)]" />
                <div className="min-w-0 flex-1">
                  <div className="h-2 w-3/4 rounded-full bg-border" />
                  <div className="mt-2 h-2 w-1/2 rounded-full bg-border" />
                </div>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{dict.status.WAITING_APPROVAL}</span>
              </div>
              <div className="ms-auto max-w-[80%] rounded-2xl rounded-se-sm bg-brand px-4 py-2.5 text-sm text-white">{t.demos.approvalChatUser}</div>
              <div className="me-auto flex max-w-[80%] items-start gap-2 rounded-2xl rounded-ss-sm bg-surface-muted px-4 py-2.5 text-sm"><Sparkles className="mt-0.5 size-4 shrink-0 text-brand" />{t.demos.approvalChatAi}</div>
              <div className="mt-1 grid grid-cols-3 gap-2 text-center text-xs font-semibold">
                <span className="rounded-xl bg-emerald-500 py-2 text-white">✓ {dict.status.APPROVED}</span>
                <span className="rounded-xl bg-surface-muted py-2">✎ {dict.ui.edit}</span>
                <span className="rounded-xl bg-surface-muted py-2 text-danger">✕ {dict.status.REJECTED}</span>
              </div>
            </div>
          </div>

          {/* Analytics */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.demos.analyticsTitle}</h3>
              <p className="mt-3 text-lg leading-relaxed text-muted">{t.demos.analyticsDesc}</p>
            </div>
            <div className="flex flex-col gap-3 rounded-3xl border border-border bg-surface p-5 shadow-lift">
              {[t.demos.insight1, t.demos.insight2, t.demos.insight3].map((x) => (
                <div key={x} className="flex items-start gap-3 rounded-2xl border border-border p-3.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700"><Lightbulb className="size-4" /></span>
                  <p className="text-sm font-medium leading-relaxed">{x}</p>
                </div>
              ))}
              <p className="text-end text-[11px] text-muted">{t.demos.sampleNote}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ───── Before / After ───── */}
      <section className="py-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <SectionHead eyebrow={t.example.eyebrow} title={t.example.title} />
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-border bg-surface p-7">
              <h3 className="mb-5 text-lg font-semibold text-muted">{t.example.before}</h3>
              <ul className="flex flex-col gap-3.5">
                {t.example.beforeItems.map((x) => <li key={x} className="flex items-start gap-3 text-muted"><XCircle className="mt-0.5 size-5 shrink-0 text-rose-400" />{x}</li>)}
              </ul>
            </div>
            <div className="rounded-3xl border-2 border-brand/30 bg-brand-50 p-7 shadow-lift">
              <h3 className="mb-5 text-lg font-semibold text-brand-700">{t.example.after}</h3>
              <ul className="flex flex-col gap-3.5">
                {t.example.afterItems.map((x) => <li key={x} className="flex items-start gap-3 font-medium"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />{x}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ───── Pricing ───── */}
      <section id="pricing" className="scroll-mt-20 bg-surface-muted/60 py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.pricing.eyebrow} title={t.pricing.title} subtitle={t.pricing.subtitle} />
          <Pricing plans={plans} t={t.pricing} locale={locale} trialDays={days} />
          <p className="mt-8 text-center text-sm text-muted">
            {t.pricing.agency} <Link href="/contact" className="font-semibold text-brand hover:underline">{t.pricing.agencyCta}</Link>
          </p>
        </div>
      </section>

      {/* ───── Testimonials (admin-managed; hidden until real ones are published) ───── */}
      {testimonials.length > 0 && (
        <section className="py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <SectionHead eyebrow={t.testimonials.eyebrow} title={t.testimonials.title} />
            <div className="grid gap-5 md:grid-cols-3">
              {testimonials.map((r) => (
                <figure key={r.id} className="flex flex-col rounded-3xl border border-border bg-surface p-6 shadow-soft">
                  <Quote className="size-6 text-brand/40" />
                  <div className="mt-3 flex gap-0.5" aria-label={`${r.rating}/5`}>
                    {Array.from({ length: 5 }, (_, i) => <Star key={i} className={cn("size-4", i < r.rating ? "fill-amber-400 text-amber-400" : "text-border")} />)}
                  </div>
                  <blockquote className="mt-3 flex-1 leading-relaxed">{r.review}</blockquote>
                  {r.result && <p className="mt-4 inline-flex w-fit rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">{r.result}</p>}
                  <figcaption className="mt-5 flex items-center gap-3 border-t border-border pt-4">
                    {r.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.photoUrl} alt="" className="size-10 rounded-full object-cover" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">{r.ownerName.slice(0, 1)}</span>
                    )}
                    <div>
                      <div className="text-sm font-semibold">{r.ownerName}</div>
                      <div className="text-xs text-muted">{r.businessName}</div>
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ───── FAQ ───── */}
      {faq.length > 0 && (
        <section id="faq" className="scroll-mt-20 py-24">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHead eyebrow={t.faq.eyebrow} title={t.faq.title} />
            <div className="flex flex-col gap-3">
              {faq.map((f) => (
                <details key={f.id} className="group rounded-2xl border border-border bg-surface px-5 shadow-soft open:shadow-lift">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="size-5 shrink-0 text-muted transition group-open:rotate-180" />
                  </summary>
                  <p className="pb-5 leading-relaxed text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ───── Final CTA ───── */}
      <section className="px-4 pb-24 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-[linear-gradient(120deg,var(--brand),var(--brand-accent))] px-6 py-16 text-center text-white shadow-lift sm:px-12">
          <div className="bg-grid absolute inset-0 opacity-20" aria-hidden />
          <div className="relative mx-auto flex max-w-2xl flex-col items-center gap-5">
            <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{t.final.title}</h2>
            <p className="text-lg text-white/85">{t.final.subtitle}</p>
            <Link href="/signup" className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "bg-white text-brand-700 shadow-lift hover:bg-white/90")}>
              {t.final.cta} <Arrow className="size-4" />
            </Link>
            <p className="text-sm text-white/75">{t.hero.trust}</p>
          </div>
        </div>
      </section>
      <span className="sr-only">{brand.name}</span>
    </>
  );
}
