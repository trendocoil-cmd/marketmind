import { AGENTS } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { currentMonth } from "@marketmind/services/agents/planning";
import { getEntitlements } from "@marketmind/services/entitlements";
import { auditView, competitorsView, localize, playbookView, researchView, strategyView } from "@marketmind/services/localize";
import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AgentIcon } from "@/components/icons";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { PlanMonthButton } from "../plan-month-button";
import { RerunResearch, RunWatcher } from "./team-client";

export const metadata: Metadata = { title: "AI Team" };

type Pillar = { name: string; description: string; share: number };
type Mix = { key: string; percent: number };
type Idea = { name: string; idea: string; timing: string };
type Posting = { postsPerWeek: number; reelsPerWeek: number; bestTimes: string[] };

export default async function TeamPage({ searchParams }: PageProps<"/app/team">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const locale = await getLocale();
  const t = await getMessages("app", locale);
  const b = ctx.business;
  const month = currentMonth(b.timezone);
  const [agentRuns, agentCounts, ent, rawStrategy, rawProfile, activeRun, images, imageCount, pubs, pubCount] = await Promise.all([
    prisma.agentRun.findMany({ where: { businessId: b.id }, orderBy: { createdAt: "desc" }, distinct: ["agent"], select: { agent: true, status: true, createdAt: true, progressMsg: true } }),
    prisma.agentRun.groupBy({ by: ["agent"], where: { businessId: b.id }, _count: true }),
    getEntitlements(b.id),
    prisma.marketingStrategy.findFirst({ where: { businessId: b.id, isActive: true }, orderBy: [{ month: "desc" }, { createdAt: "desc" }] }),
    prisma.businessProfile.findUnique({ where: { businessId: b.id }, select: { aiSummary: true, aiInsights: true, lastResearchedAt: true, instagramAudit: true, instagramAuditAt: true, competitorReport: true, competitorsAt: true, creativePlaybook: true, creativePlaybookAt: true } }),
    typeof sp.run === "string" ? prisma.agentRun.findFirst({ where: { id: sp.run, businessId: b.id, status: { in: ["QUEUED", "RUNNING"] } }, select: { id: true } }) : null,
    // The designer and the social manager work inside other agents' runs (images are made in the post's run,
    // publishing is a job, not a run), so their activity comes from image usage and publications.
    prisma.aIUsage.findFirst({ where: { businessId: b.id, agent: "IMAGE_CREATOR" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, success: true } }),
    prisma.aIUsage.count({ where: { businessId: b.id, agent: "IMAGE_CREATOR" } }),
    prisma.publication.findFirst({ where: { contentItem: { businessId: b.id } }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true, status: true } }),
    prisma.publication.count({ where: { contentItem: { businessId: b.id } } }),
  ]);
  const runs = [...agentRuns];
  const counts = [...agentCounts];
  if (images && !runs.some((r) => r.agent === "IMAGE_CREATOR")) {
    runs.push({ agent: "IMAGE_CREATOR", status: images.success ? "SUCCEEDED" : "FAILED", createdAt: images.createdAt, progressMsg: null });
    counts.push({ agent: "IMAGE_CREATOR", _count: imageCount } as (typeof counts)[number]);
  }
  if (pubs && !runs.some((r) => r.agent === "SOCIAL_MEDIA_MANAGER")) {
    runs.push({ agent: "SOCIAL_MEDIA_MANAGER", status: pubs.status, createdAt: pubs.updatedAt, progressMsg: null });
    counts.push({ agent: "SOCIAL_MEDIA_MANAGER", _count: pubCount } as (typeof counts)[number]);
  }
  // The agents write in the content language; the owner reads the plan and research in the interface language.
  const [strategyText, research, auditText, compText, igConn, pbText] = await Promise.all([
    rawStrategy ? localize(b.id, strategyView(rawStrategy), locale) : null,
    rawProfile ? localize(b.id, researchView(rawProfile), locale) : null,
    rawProfile?.instagramAudit ? localize(b.id, auditView(rawProfile), locale) : null,
    rawProfile?.competitorReport ? localize(b.id, competitorsView(rawProfile), locale) : null,
    prisma.socialConnection.findFirst({ where: { businessId: b.id, platform: "INSTAGRAM", status: "CONNECTED" }, select: { id: true } }),
    rawProfile?.creativePlaybook ? localize(b.id, playbookView(rawProfile), locale) : null,
  ]);
  const pb = pbText?.creativePlaybook ?? null;
  type Audit = { summary?: string; whatWorks?: string[]; whatDoesnt?: string[]; recommendations?: string[]; posts?: number };
  type Comp = { competitors?: { name: string; instagramHandle?: string; website?: string; strengths?: string; weaknesses?: string }[]; howToWin?: string[]; gaps?: string[] };
  const igAudit = (auditText?.instagramAudit ?? null) as Audit | null;
  const comp = (compText?.competitorReport ?? null) as Comp | null;
  const compAllowed = (ent.limits["feature.competitor_research"] ?? 0) > 0;
  const canEditBrand = ctx.permissions.includes("brand.edit");
  const strategy = rawStrategy && { ...rawStrategy, ...strategyText };
  const profile = rawProfile && { ...rawProfile, ...research };
  const canPlan = ctx.permissions.includes("content.create");
  const insights = profile?.aiInsights as { uniqueSellingPoints?: string[]; opportunities?: string[]; contentAngles?: string[]; seasonality?: string[]; audiencePersona?: string } | null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t.team.title} subtitle={t.team.subtitle} />
      {activeRun && <RunWatcher runId={activeRun.id} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {AGENTS.map((a) => {
          const last = runs.find((r) => r.agent === a.key);
          const locked = a.requires ? (ent.limits[a.requires] ?? 0) <= 0 : false;
          const running = last?.status === "RUNNING" || last?.status === "QUEUED";
          return (
            <div key={a.key} className={cn("relative flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-soft", locked && "opacity-70")}>
              <div className="flex items-center gap-3">
                <span className={cn("grid size-11 place-items-center rounded-xl", running && "animate-pulse-ring")} style={{ background: `${a.color}1F`, color: a.color }}>
                  <AgentIcon name={a.icon} className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{a.title[locale]}</h3>
                  <p className="text-xs text-muted">{last ? `${t.team.lastRun}: ${relativeTime(last.createdAt, locale)}` : t.team.never}</p>
                </div>
                {locked ? <Lock className="size-4 text-muted" /> : last && <Badge tone={running ? "violet" : last.status === "FAILED" ? "red" : "emerald"}>{t.team.status[last.status]}</Badge>}
              </div>
              <p className="text-sm leading-relaxed text-muted">{running ? (last?.progressMsg ?? a.working[locale]) : a.description[locale]}</p>
              <p className="mt-auto text-xs text-muted">{locked ? t.team.locked : fmt(t.team.runs, { count: counts.find((c) => c.agent === a.key)?._count ?? 0 })}</p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card id="strategy" className="scroll-mt-24">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t.team.strategyTitle}{strategy ? ` · ${strategy.month}` : ""}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-5 pt-3">
            {!strategy ? (
              <div className="flex flex-col items-start gap-3 rounded-2xl bg-brand p-5 text-white">
                <p>{t.team.noStrategy}</p>
                {canPlan && <PlanMonthButton label={t.team.buildStrategy} month={month} />}
              </div>
            ) : (
              <>
                {strategy.title && <h3 className="text-lg font-semibold">{strategy.title}</h3>}
                {strategy.summary && <p className="leading-relaxed text-muted">{strategy.summary}</p>}
                {Array.isArray(strategy.goals) && (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold">{t.team.goals}</h4>
                    <ul className="flex flex-col gap-1.5 text-sm">{(strategy.goals as string[]).map((g) => <li key={g} className="flex gap-2"><span className="text-brand">◆</span>{g}</li>)}</ul>
                  </div>
                )}
                {Array.isArray(strategy.contentPillars) && (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold">{t.team.pillars}</h4>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(strategy.contentPillars as Pillar[]).map((p) => (
                        <div key={p.name} className="rounded-xl border border-border p-3">
                          <div className="flex items-center justify-between"><span className="font-medium">{p.name}</span><span className="text-xs font-semibold text-brand">{p.share}%</span></div>
                          <p className="mt-1 text-xs text-muted">{p.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {Array.isArray(strategy.contentMix) && (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold">{t.team.mix}</h4>
                    <div className="flex h-3 overflow-hidden rounded-full">
                      {(strategy.contentMix as Mix[]).map((m, i) => <span key={m.key} style={{ width: `${m.percent}%`, background: ["#6D4AFF", "#FF5C8A", "#10B981", "#F59E0B", "#0EA5E9", "#8B5CF6"][i % 6] }} title={`${m.key} ${m.percent}%`} />)}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                      {(strategy.contentMix as Mix[]).map((m, i) => (
                        <span key={m.key} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: ["#6D4AFF", "#FF5C8A", "#10B981", "#F59E0B", "#0EA5E9", "#8B5CF6"][i % 6] }} />{t.team.mixLabels[m.key as keyof typeof t.team.mixLabels] ?? m.key} {m.percent}%</span>
                      ))}
                    </div>
                  </div>
                )}
                {strategy.postingPlan && (
                  <div className="rounded-xl bg-surface-muted p-3 text-sm">
                    <span className="font-semibold">{t.team.postingPlan}: </span>
                    {fmt(t.team.perWeek, { posts: (strategy.postingPlan as Posting).postsPerWeek, reels: (strategy.postingPlan as Posting).reelsPerWeek })}
                    {(strategy.postingPlan as Posting).bestTimes?.length > 0 && <> · {t.team.bestTimes}: <span dir="ltr">{(strategy.postingPlan as Posting).bestTimes.join(", ")}</span></>}
                  </div>
                )}
                {Array.isArray(strategy.campaignIdeas) && (strategy.campaignIdeas as Idea[]).length > 0 && (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold">{t.team.campaignIdeas}</h4>
                    <ul className="flex flex-col gap-2 text-sm">{(strategy.campaignIdeas as Idea[]).map((c) => <li key={c.name}><span className="font-medium">{c.name}</span> <span className="text-muted">— {c.idea} ({c.timing})</span></li>)}</ul>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t.team.research}</CardTitle>
            {ctx.permissions.includes("brand.edit") && <RerunResearch label={t.team.rerun} runningLabel={t.team.researchRunning} />}
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-3 text-sm">
            {profile?.aiSummary ? <p className="leading-relaxed">{profile.aiSummary}</p> : <p className="text-muted">{t.team.never}</p>}
            {insights?.audiencePersona && <p className="rounded-xl bg-surface-muted p-3 text-muted">{insights.audiencePersona}</p>}
            {insights && (["uniqueSellingPoints", "opportunities", "contentAngles", "seasonality"] as const).map((k) => Array.isArray(insights[k]) && insights[k]!.length > 0 && (
              <ul key={k} className="flex flex-col gap-1.5 border-t border-border pt-3">{insights[k]!.slice(0, 4).map((x) => <li key={x} className="flex gap-2"><span className="text-brand">•</span>{x}</li>)}</ul>
            ))}
            {profile?.lastResearchedAt && <p className="text-xs text-muted">{relativeTime(profile.lastResearchedAt, locale)}</p>}
          </CardContent>
        </Card>
      </div>


      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>{t.team.cdTitle}</CardTitle>
          {canEditBrand && <RerunResearch kind="creative" label={pb ? t.team.rerun : t.team.cdRun} runningLabel={t.team.researchRunning} />}
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pt-3 text-sm">
          {pb ? (
            <>
              {pb.positioning && <p className="leading-relaxed">{pb.positioning}</p>}
              <div className="grid gap-5 md:grid-cols-2">
                {pb.specialties.length > 0 && (
                  <div>
                    <p className="mb-1.5 font-medium">{t.team.cdSpecialties}</p>
                    <ul className="flex flex-col gap-1.5">{pb.specialties.slice(0, 8).map((x) => <li key={x} className="flex gap-2"><span className="text-brand">•</span>{x}</li>)}</ul>
                  </div>
                )}
                {pb.pillars.length > 0 && (
                  <div>
                    <p className="mb-1.5 font-medium">{t.team.cdPillars}</p>
                    <ul className="flex flex-col gap-2">
                      {pb.pillars.map((x) => (
                        <li key={x.name} className="flex flex-col gap-1">
                          <div className="flex justify-between gap-3"><span>{x.name}</span><span className="shrink-0 text-muted tabular-nums">{x.share}%</span></div>
                          <div className="h-1.5 rounded-full bg-surface-muted"><div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(0, x.share))}%` }} /></div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {pb.series.length > 0 && (
                  <div className="border-t border-border pt-3 md:border-t-0 md:pt-0">
                    <p className="mb-1.5 font-medium">{t.team.cdSeries}</p>
                    <ul className="flex flex-col gap-2">{pb.series.map((x) => <li key={x.name}><span className="font-medium">{x.name}</span> <span className="text-muted">· {x.cadence}</span><p className="text-muted">{x.idea}</p></li>)}</ul>
                  </div>
                )}
                {pb.direction && (
                  <div className="border-t border-border pt-3 md:border-t-0 md:pt-0">
                    <p className="mb-1.5 font-medium">{t.team.cdLook}</p>
                    <p className="leading-relaxed text-muted">{pb.direction}</p>
                  </div>
                )}
              </div>
              {pb.shotList.length > 0 && (
                <div className="border-t border-border pt-3">
                  <p className="mb-1.5 font-medium">{t.team.cdShots}</p>
                  <ol className="flex list-decimal flex-col gap-1.5 ps-5">{pb.shotList.slice(0, 10).map((x) => <li key={x}>{x}</li>)}</ol>
                  <Link href="/app/media" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">{t.team.cdUpload}</Link>
                </div>
              )}
              {rawProfile?.creativePlaybookAt && <p className="text-xs text-muted">{relativeTime(rawProfile.creativePlaybookAt, locale)}</p>}
            </>
          ) : (
            <p className="text-muted">{t.team.cdEmpty}</p>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t.team.igTitle}</CardTitle>
            {canEditBrand && igConn && <RerunResearch kind="instagram" label={t.team.rerun} runningLabel={t.team.researchRunning} />}
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-3 text-sm">
            {igAudit?.summary ? (
              <>
                <p className="leading-relaxed">{igAudit.summary}</p>
                {([["whatWorks", t.team.igWorks], ["whatDoesnt", t.team.igDoesnt], ["recommendations", t.team.igDo]] as const).map(([k, label]) => (igAudit[k]?.length ?? 0) > 0 && (
                  <div key={k} className="border-t border-border pt-3">
                    <p className="mb-1.5 font-medium">{label}</p>
                    <ul className="flex flex-col gap-1.5">{igAudit[k]!.slice(0, 5).map((x) => <li key={x} className="flex gap-2"><span className="text-brand">•</span>{x}</li>)}</ul>
                  </div>
                ))}
                {rawProfile?.instagramAuditAt && <p className="text-xs text-muted">{fmt(t.team.igPosts, { count: igAudit.posts ?? 0 })} · {relativeTime(rawProfile.instagramAuditAt, locale)}</p>}
              </>
            ) : (
              <div className="flex flex-col items-start gap-3">
                <p className="text-muted">{t.team.igEmpty}</p>
                {!igConn && canEditBrand && <Link href="/app/social" className="text-sm font-medium text-brand hover:underline">{t.team.igConnect}</Link>}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t.team.compTitle}</CardTitle>
            {canEditBrand && compAllowed && <RerunResearch kind="competitors" label={comp ? t.team.rerun : t.team.compRun} runningLabel={t.team.researchRunning} />}
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-3 text-sm">
            {comp?.competitors?.length || comp?.howToWin?.length ? (
              <>
                {(comp.competitors?.length ?? 0) > 0 && (
                  <ul className="flex flex-col gap-3">
                    {comp.competitors!.slice(0, 5).map((c) => (
                      <li key={c.name} className="rounded-xl bg-surface-muted p-3">
                        <p className="font-medium">{c.name}{c.instagramHandle ? <span className="ms-2 text-xs font-normal text-muted" dir="ltr">@{c.instagramHandle}</span> : null}</p>
                        {c.strengths && <p className="mt-1 text-muted">+ {c.strengths}</p>}
                        {c.weaknesses && <p className="mt-0.5 text-muted">− {c.weaknesses}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                {([["howToWin", t.team.compWin], ["gaps", t.team.compGaps]] as const).map(([k, label]) => (comp[k]?.length ?? 0) > 0 && (
                  <div key={k} className="border-t border-border pt-3">
                    <p className="mb-1.5 font-medium">{label}</p>
                    <ul className="flex flex-col gap-1.5">{comp[k]!.slice(0, 5).map((x) => <li key={x} className="flex gap-2"><span className="text-brand">•</span>{x}</li>)}</ul>
                  </div>
                ))}
                {rawProfile?.competitorsAt && <p className="text-xs text-muted">{relativeTime(rawProfile.competitorsAt, locale)}</p>}
              </>
            ) : (
              <p className="text-muted">{compAllowed ? t.team.compEmpty : `${t.team.compEmpty} ${t.team.compLocked}.`}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
