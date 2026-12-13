import * as Icons from "lucide-react";
import { AGENTS, type ContentStatus } from "@marketmind/core";
import { Logo } from "@/components/brand/logo";
import { StatusBadge } from "@/components/content/status-badge";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, Skeleton } from "@/components/ui/primitives";
import { getDictionary, getLocale } from "@/i18n/server";

/** Temporary foundation preview — replaced by the full landing page in stage 3. */
export default async function FoundationPage() {
  const locale = await getLocale();
  const dict = await getDictionary(locale);
  const statuses: ContentStatus[] = ["IDEA", "GENERATING", "WAITING_APPROVAL", "CHANGES_REQUESTED", "APPROVED", "SCHEDULED", "PUBLISHED", "FAILED"];

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex items-center justify-between">
        <Logo />
        <LanguageSwitcher />
      </header>

      <section className="animate-fade-up flex flex-col gap-4">
        <p className="text-sm font-medium text-brand">{dict.common.yourAiMarketingTeam}</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
          <span className="text-gradient">{dict.foundation.title}</span>
        </h1>
        <p className="max-w-2xl text-muted sm:text-lg">{dict.foundation.subtitle}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="gradient" size="lg">{dict.common.getStarted}</Button>
          <Button variant="secondary" size="lg">{dict.nav.howItWorks}</Button>
        </div>
      </section>

      <section className="flex flex-wrap gap-2">
        {statuses.map((s) => <StatusBadge key={s} status={s} />)}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {AGENTS.map((agent, i) => {
          const Icon = (Icons as unknown as Record<string, Icons.LucideIcon>)[agent.icon] ?? Icons.Sparkles;
          return (
            <Card key={agent.key} className="animate-fade-up transition hover:-translate-y-0.5 hover:shadow-lift" style={{ animationDelay: `${i * 40}ms` }}>
              <CardContent className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl text-white" style={{ background: agent.color }}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{agent.title[locale]}</h3>
                  <p className="text-sm leading-relaxed text-muted">{agent.description[locale]}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <Card>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted">{AGENTS[0]!.working[locale]}</p>
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-32 w-full" />
        </CardContent>
      </Card>
    </main>
  );
}
