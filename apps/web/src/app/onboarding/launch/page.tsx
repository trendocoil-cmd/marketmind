import { redirect } from "next/navigation";
import { getLocale, getMessages } from "@/i18n/server";
import { getMembership } from "@/lib/session";
import { AiWorking } from "@/components/ai/ai-working";

export default async function LaunchPage({ searchParams }: PageProps<"/onboarding/launch">) {
  const sp = await searchParams;
  const m = await getMembership();
  if (!m?.business) redirect("/onboarding");
  const runId = typeof sp.run === "string" ? sp.run : null;
  if (!runId) redirect("/app");
  const locale = await getLocale();
  const t = await getMessages("onboarding", locale);
  return (
    <div className="rounded-3xl border border-border bg-surface p-6 shadow-soft sm:p-10">
      <AiWorking runId={runId} locale={locale} title={t.launch.title} subtitle={t.launch.subtitle} steps={t.launch.steps} doneTitle={t.launch.done} doneSubtitle={t.launch.doneSubtitle} failed={t.launch.failed} goLabel={t.launch.go} goHref="/app" />
    </div>
  );
}
