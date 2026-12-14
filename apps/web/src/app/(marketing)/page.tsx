import { AGENTS, brand } from "@marketmind/core";
import { ArrowLeft, ArrowRight, BadgeCheck, Camera, CheckCircle2, ChevronDown, Quote, ShieldCheck, Star, XCircle } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { AgentIcon } from "@/components/icons";
import { Marquee } from "@/components/landing/marquee";
import { Rail } from "@/components/landing/rail";
import { BrowserShot, PhoneShot, shotSrc } from "@/components/landing/shots";
import { Pricing } from "@/components/landing/pricing";
import { Reveal } from "@/components/motion/motion";
import { buttonVariants } from "@/components/ui/button";
import { dirOf } from "@/i18n/config";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { faqItems, pricingPlans, publishedTestimonials, trialDays } from "@/lib/public-data";

function SectionHead({ eyebrow, title, subtitle, className }: { eyebrow?: string; title: string; subtitle?: string; className?: string }) {
  return (
    <Reveal className={cn("mx-auto mb-10 flex max-w-2xl flex-col items-center gap-3 text-center sm:mb-12", className)}>
      {eyebrow && <span className="text-sm font-semibold text-brand">{eyebrow}</span>}
      <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{title}</h2>
      {subtitle && <p className="text-lg text-pretty text-muted">{subtitle}</p>}
    </Reveal>
  );
}

export default async function LandingPage() {
  const locale = await getLocale();
  const [t, plans, days, testimonials, faq] = await Promise.all([
    getMessages("landing", locale),
    pricingPlans(locale),
    trialDays(),
    publishedTestimonials(locale),
    faqItems(locale),
  ]);
  const Arrow = dirOf(locale) === "rtl" ? ArrowLeft : ArrowRight;

  return (
    <>
      {/* ───── Hero: clear headline, two actions, the real product ───── */}
      <section className="relative overflow-hidden border-b border-border">
        <div className="bg-grid absolute inset-0 -z-10 opacity-60 [mask-image:linear-gradient(180deg,black,transparent_55%)]" aria-hidden />
        <div className="mx-auto flex max-w-6xl flex-col items-center px-5 pt-8 text-center sm:px-6 sm:pt-14 lg:pt-20">
          <span className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted sm:text-sm">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
            {t.hero.badge}
          </span>
          <h1 className="mt-5 animate-fade-up text-[2.6rem] font-bold leading-[1.04] tracking-tight text-balance [animation-delay:60ms] max-[380px]:text-[2.25rem] sm:text-6xl lg:text-7xl">
            {t.hero.title}
            <br />
            <span className="text-brand">{t.hero.titleHighlight}</span>
          </h1>
          <p className="mt-5 max-w-2xl animate-fade-up text-[1.05rem] leading-relaxed text-pretty text-muted [animation-delay:120ms] sm:text-xl">{t.hero.subtitle}</p>
          <div className="mt-7 flex w-full animate-fade-up flex-col gap-3 [animation-delay:180ms] sm:w-auto sm:flex-row">
            <Link href="/signup" className={buttonVariants({ variant: "primary", size: "lg" })}>
              {t.hero.primary} <Arrow className="size-4" />
            </Link>
            <a href="#how" className={buttonVariants({ variant: "secondary", size: "lg" })}>{t.hero.secondary}</a>
          </div>
          <p className="mt-4 flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-emerald-600" />{t.hero.trust}</p>

          {/* Small screens: the approval screen in a phone, cut by the section edge */}
          <div className="relative mt-10 h-[19rem] w-[15rem] animate-fade-up overflow-hidden [animation-delay:240ms] sm:hidden">
            <PhoneShot locale={locale} name="approval-m" alt={t.tour.approval} className="shadow-lift" />
          </div>
          {/* Larger screens: dashboard + phone */}
          <div className="relative mt-14 hidden w-full max-w-5xl animate-fade-up [animation-delay:240ms] sm:block">
            <div className="h-[22rem] overflow-hidden rounded-t-2xl md:h-[30rem] lg:h-[34rem]">
              <BrowserShot locale={locale} name="dashboard" alt={t.tour.dashboard} priority className="rounded-b-none" />
            </div>
            <div className="absolute -bottom-px end-4 h-[78%] w-[22%] max-w-[230px] overflow-hidden lg:end-8">
              <PhoneShot locale={locale} name="approval-m" alt={t.tour.approval} className="rounded-b-none border-b-0" />
            </div>
          </div>
        </div>
      </section>

      {/* ───── Industries ───── */}
      <section className="py-10" aria-label={t.industries.title}>
        <p className="mb-5 text-center text-sm font-medium text-muted">{t.industries.title}</p>
        <Marquee
          className="[mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]"
          repeat={3}
          itemDir={dirOf(locale)}
          items={t.industries.list.map((x) => (
            <span key={x} className="block whitespace-nowrap rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium">{x}</span>
          ))}
        />
      </section>

      {/* ───── How it works ───── */}
      <section id="how" className="scroll-mt-20 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.how.eyebrow} title={t.how.title} subtitle={t.how.subtitle} />
          <Reveal>
            <Rail label={t.how.eyebrow} grid="md:grid-cols-2 lg:grid-cols-3">
              {t.how.steps.map((s, i) => (
                <div key={s.title} className="flex w-full flex-col rounded-2xl border border-border bg-surface p-6">
                  <span className="text-sm font-semibold tabular-nums text-brand" dir="ltr">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 leading-relaxed text-muted">{s.desc}</p>
                </div>
              ))}
            </Rail>
          </Reveal>
        </div>
      </section>

      {/* ───── Product: three real screens ───── */}
      <section className="border-y border-border bg-surface-muted/60 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.tour.eyebrow} title={t.tour.title} subtitle={t.tour.subtitle} />
          <Reveal>
            <Rail label={t.tour.eyebrow} breakpoint="lg" grid="lg:grid-cols-3">
              {([
                ["calendar", t.demos.calendarTitle, t.demos.calendarDesc, t.tour.calendar],
                ["approval", t.demos.approvalTitle, t.demos.approvalDesc, t.tour.approval],
                ["analytics", t.demos.analyticsTitle, t.demos.analyticsDesc, t.tour.analytics],
              ] as const).map(([name, title, desc, alt]) => (
                <article key={name} className="flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface">
                  {/* Phone-size screenshot on small screens, desktop one from sm up; lazy, so only the visible one is fetched */}
                  <div className="relative aspect-[5/4] overflow-hidden border-b border-border bg-surface-muted sm:aspect-[16/11]">
                    <Image src={shotSrc(locale, `${name}-m`)} alt={alt} fill sizes="85vw" className="object-cover object-top sm:hidden" />
                    <Image src={shotSrc(locale, name)} alt={alt} fill sizes="(min-width: 1024px) 33vw, 46vw" className="hidden object-cover object-top sm:block" />
                  </div>
                  <div className="p-5 sm:p-6">
                    <h3 className="text-lg font-semibold">{title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{desc}</p>
                  </div>
                </article>
              ))}
            </Rail>
          </Reveal>
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted"><Camera className="size-3.5" />{t.demos.shotNote}</p>
        </div>
      </section>

      {/* ───── AI team ───── */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.team.eyebrow} title={t.team.title} subtitle={t.team.subtitle} />
          <Reveal>
            <Rail label={t.team.eyebrow} grid="md:grid-cols-2 lg:grid-cols-4">
              {AGENTS.map((a) => (
                <div key={a.key} className="w-full rounded-2xl border border-border bg-surface p-5">
                  <span className="mb-4 grid size-10 place-items-center rounded-xl" style={{ background: `${a.color}1f`, color: a.color }}>
                    <AgentIcon name={a.icon} className="size-5" />
                  </span>
                  <h3 className="font-semibold">{a.title[locale]}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{a.description[locale]}</p>
                </div>
              ))}
            </Rail>
          </Reveal>
        </div>
      </section>

      {/* ───── Features ───── */}
      <section id="features" className="scroll-mt-20 border-t border-border py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <SectionHead eyebrow={t.features.eyebrow} title={t.features.title} />
          <Reveal>
            <Rail label={t.features.eyebrow} grid="md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {t.features.items.map((f) => (
                <div key={f.title} className="w-full rounded-2xl border border-border bg-surface p-5">
                  <h3 className="flex items-center gap-2 font-semibold"><BadgeCheck className="size-4.5 shrink-0 text-brand" />{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.desc}</p>
                </div>
              ))}
            </Rail>
          </Reveal>
        </div>
      </section>

      {/* ───── Before / After ───── */}
      <section className="border-t border-border py-16 sm:py-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <SectionHead eyebrow={t.example.eyebrow} title={t.example.title} />
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-border bg-surface p-7">
              <h3 className="mb-5 text-lg font-semibold text-muted">{t.example.before}</h3>
              <ul className="flex flex-col gap-3.5">
                {t.example.beforeItems.map((x) => <li key={x} className="flex items-start gap-3 text-muted"><XCircle className="mt-0.5 size-5 shrink-0 text-rose-400" />{x}</li>)}
              </ul>
            </div>
            <div className="rounded-3xl border border-brand/30 bg-brand-50 p-7">
              <h3 className="mb-5 text-lg font-semibold text-brand-700">{t.example.after}</h3>
              <ul className="flex flex-col gap-3.5">
                {t.example.afterItems.map((x) => <li key={x} className="flex items-start gap-3 font-medium"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />{x}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ───── Pricing ───── */}
      <section id="pricing" className="scroll-mt-20 border-y border-border bg-surface-muted/60 py-16 sm:py-24">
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
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <SectionHead eyebrow={t.testimonials.eyebrow} title={t.testimonials.title} />
            <Rail label={t.testimonials.eyebrow}>
              {testimonials.map((r) => (
                <figure key={r.id} className="flex w-full flex-col rounded-3xl border border-border bg-surface p-6">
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
            </Rail>
          </div>
        </section>
      )}

      {/* ───── FAQ ───── */}
      {faq.length > 0 && (
        <section id="faq" className="scroll-mt-20 py-16 sm:py-24">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHead eyebrow={t.faq.eyebrow} title={t.faq.title} />
            <div className="flex flex-col gap-3">
              {faq.map((f) => (
                <details key={f.id} className="group rounded-2xl border border-border bg-surface px-5">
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
      <section className="px-4 pb-16 sm:px-6 sm:pb-24">
        <Reveal className="mx-auto flex max-w-6xl flex-col items-center gap-5 rounded-[2rem] bg-foreground px-6 py-14 text-center text-background sm:px-12 sm:py-16">
          <h2 className="max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">{t.final.title}</h2>
          <p className="max-w-xl text-lg text-background/70">{t.final.subtitle}</p>
          <Link href="/signup" className={cn(buttonVariants({ size: "lg" }), "w-full bg-background text-foreground hover:bg-background/90 sm:w-auto")}>
            {t.final.cta} <Arrow className="size-4" />
          </Link>
          <p className="text-sm text-background/60">{t.hero.trust}</p>
        </Reveal>
      </section>
      <span className="sr-only">{brand.name}</span>
    </>
  );
}
