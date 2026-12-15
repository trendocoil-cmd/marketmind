"use client";

import type { ContentStatus } from "@marketmind/core";
import {
  AlertTriangle, Archive, Bookmark, CalendarClock, Check, ChevronLeft, ChevronRight, Clapperboard, ExternalLink, Heart, History, Loader2, MessageCircle, MoreHorizontal, Music, PenLine, Send,
  ShieldCheck, Sparkles, X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { StatusBadge } from "@/components/content/status-badge";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form";
import { Card, CardContent, CardHeader, CardTitle, Input, Label, Textarea } from "@/components/ui/primitives";
import type { Dictionary } from "@/i18n/dictionaries/he";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { fmt } from "@/i18n/messages/define";
import { cn } from "@/lib/cn";
import { dateTime, num, relativeTime } from "@/lib/format";
import {
  approveAction, archiveAction, editAction, generateIdeaAction, publishNowAction, rejectAction, requestChangesAction, rescheduleAction, tweakAction,
} from "../../content-actions";

type T = Messages<"content">["detail"];
type Media = { id: string; kind: string; url: string; thumbUrl: string; fileName: string };
type Scene = { visual?: string; voiceover?: string; overlay?: string; durationSec?: number };

export interface DetailData {
  id: string; type: "POST" | "CAROUSEL" | "REEL" | "STORY"; status: string; title: string; topic: string | null; goal: string | null; origin: string; lastError: string | null;
  scheduledAt: string | null; publishedAt: string | null; currentVersionId: string | null;
  scores: { hook: number | null; visual: number | null; cta: number | null; brand: number | null; potential: number | null };
  versions: {
    id: string; number: number; hook: string | null; headline: string | null; caption: string | null; cta: string | null; hashtags: string[]; textOverlay: string | null;
    script: { scenes?: Scene[]; voiceover?: string; subtitles?: string; music?: string; durationSec?: number } | null;
    changeRequest: string | null; changeSummary: string | null; createdBy: string; createdAt: string; media: Media[];
  }[];
  chat: { id: string; author: string; body: string; channel: string; createdAt: string }[];
  publication: { status: string; permalink: string | null; lastError: string | null; attempts: number } | null;
  metrics: Record<"reach" | "views" | "likes" | "comments" | "shares" | "saves", number> | null;
  reel: { renderStatus: string | null; durationSec: number | null; musicSuggestion: string | null } | null;
  campaign: { id: string; name: string } | null;
  account: { name: string; avatar: string | null };
  tz: string;
  defaultTime: string;
  can: { approve: boolean; edit: boolean; publish: boolean; delete: boolean; create: boolean };
}

type D = Pick<Dictionary, "status" | "contentType" | "goal" | "ui">;
const BUSY = ["GENERATING", "RESEARCHING", "CHANGES_REQUESTED", "PUBLISHING"];

function localParts(iso: string | null, tz: string, fallbackTime: string) {
  if (!iso) return { date: "", time: fallbackTime };
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { date, time };
}

export function ContentDetail({ data, t, dict, locale }: { data: DetailData; t: T; dict: D; locale: Locale }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [viewVersion, setViewVersion] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const status = data.status as ContentStatus;
  const busy = BUSY.includes(status) || (data.type === "REEL" && data.reel?.renderStatus === "RUNNING");
  const real = data.versions.filter((v) => v.number >= 1);
  const current = real.find((v) => v.id === data.currentVersionId) ?? real[0];
  const shown = real.find((v) => v.id === viewVersion) ?? current;
  const brief = data.versions.find((v) => v.number === 0);

  // Live updates while the AI or the publisher is working.
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [busy, router]);

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? dict.ui.somethingWrong);
      router.refresh();
    });
  };

  const sched = localParts(data.scheduledAt, data.tz, data.defaultTime);
  const [date, setDate] = useState(sched.date);
  const [time, setTime] = useState(sched.time);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
      {/* ───── Preview ───── */}
      <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
        <InstagramPreview data={data} version={shown} t={t} />
        {real.length > 1 && (
          <p className="text-center text-xs text-muted">{fmt(t.version, { n: shown?.number ?? 1 })}{shown?.id === current?.id ? ` · ${t.current}` : ""}</p>
        )}
      </div>

      {/* ───── Controls ───── */}
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={status} />
              <span className="text-sm text-muted">{dict.contentType[data.type]}</span>
              {data.goal && <span className="text-sm text-muted">· {dict.goal[data.goal as keyof D["goal"]]}</span>}
              {data.campaign && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs">{data.campaign.name}</span>}
            </div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{data.title || shown?.headline || dict.contentType[data.type]}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <CalendarClock className="size-4" />
              {data.publishedAt ? `${t.published}${dateTime(data.publishedAt, locale, data.tz, "long")}` : data.scheduledAt ? `${t.scheduled}${dateTime(data.scheduledAt, locale, data.tz, "long")}` : t.notScheduled}
            </p>
          </div>
        </div>

        {error && <FormAlert state={{ ok: false, error }} />}

        {busy && (
          <div className="flex items-center gap-3 rounded-2xl border border-brand/20 bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700">
            <Loader2 className="size-4 animate-spin" /> {status === "PUBLISHING" ? dict.status.PUBLISHING : data.reel?.renderStatus === "RUNNING" ? t.rendering : t.working}
          </div>
        )}

        {status === "FAILED" && (
          <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div><p className="font-semibold">{t.failedTitle}</p>{data.publication?.lastError && <p className="mt-0.5 opacity-80">{data.publication.lastError}</p>}</div>
          </div>
        )}

        {/* IDEA → generate */}
        {status === "IDEA" && (
          <Card>
            <CardContent className="flex flex-col gap-3">
              <p className="font-semibold">{t.ideaTitle}</p>
              <p className="text-sm text-muted">{t.ideaDesc}</p>
              {brief?.caption && <p className="rounded-xl bg-surface-muted p-3 text-sm"><span className="font-medium">{t.brief}: </span>{brief.caption}</p>}
              {data.can.create && <Button variant="gradient" loading={pending} onClick={() => act(() => generateIdeaAction({ id: data.id }))} className="self-start"><Sparkles className="size-4" />{t.generate}</Button>}
            </CardContent>
          </Card>
        )}

        {/* Approval bar */}
        {status === "WAITING_APPROVAL" && data.can.approve && (
          <Card className="border-amber-200 bg-amber-50/40">
            <CardContent className="flex flex-col gap-4">
              <p className="flex items-center gap-2 text-sm font-medium text-amber-900"><ShieldCheck className="size-4" />{t.approvalRequired}</p>
              <div className="grid grid-cols-2 gap-3">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="date" />
                <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="time" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="gradient" loading={pending} onClick={() => act(() => approveAction({ id: data.id, date: date || undefined, time: time || undefined }))}><Check className="size-4" />{date ? t.approveSchedule : t.approve}</Button>
                <Button variant="secondary" disabled={pending} onClick={() => setEditing((v) => !v)}><PenLine className="size-4" />{t.edit}</Button>
                <Button variant="ghost" className="text-danger" disabled={pending} onClick={() => act(() => rejectAction({ id: data.id }), t.rejectConfirm)}><X className="size-4" />{t.reject}</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Scheduled / approved / failed actions */}
        {["APPROVED", "SCHEDULED", "FAILED", "DRAFT", "REJECTED"].includes(status) && (
          <Card>
            <CardContent className="flex flex-col gap-3">
              {["APPROVED", "SCHEDULED"].includes(status) && data.can.edit && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1.5"><Label>{t.reschedule}</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" /></div>
                  <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-auto" />
                  <Button variant="secondary" disabled={pending || !date} onClick={() => act(() => rescheduleAction({ id: data.id, date, time }))}>{t.reschedule}</Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {["APPROVED", "SCHEDULED", "FAILED"].includes(status) && data.can.publish && (
                  <Button variant="gradient" loading={pending} onClick={() => act(() => publishNowAction({ id: data.id }), t.publishConfirm)}><Send className="size-4" />{status === "FAILED" ? t.retry : t.publishNow}</Button>
                )}
                {data.can.edit && status !== "FAILED" && <Button variant="secondary" disabled={pending} onClick={() => setEditing((v) => !v)}><PenLine className="size-4" />{t.edit}</Button>}
                {data.can.delete && <Button variant="ghost" className="text-muted" disabled={pending} onClick={() => act(() => archiveAction({ id: data.id }), t.archiveConfirm)}><Archive className="size-4" />{t.archive}</Button>}
              </div>
            </CardContent>
          </Card>
        )}

        {editing && current && <EditPanel t={t} contentId={data.id} version={current} onDone={() => { setEditing(false); router.refresh(); }} />}

        {/* Quick tweaks */}
        {data.can.edit && ["WAITING_APPROVAL", "DRAFT", "REJECTED", "FAILED"].includes(status) && current && (
          <Card>
            <CardHeader><CardTitle>{t.quick}</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2 pt-3">
              {(Object.entries(t.tweaks) as [keyof T["tweaks"], string][]).filter(([k]) => data.type !== "REEL" || !["new_visual", "change_style"].includes(k)).map(([k, label]) => (
                <button key={k} disabled={pending || busy} onClick={() => act(() => tweakAction({ id: data.id, kind: k }))}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium transition hover:border-brand hover:text-brand disabled:opacity-50">
                  <Sparkles className="size-3.5" />{label}
                </button>
              ))}
            </CardContent>
          </Card>
        )}

        {/* AI chat (change requests) */}
        {(data.chat.length > 0 || status === "WAITING_APPROVAL") && (
          <ChangeChat t={t} data={data} locale={locale} canEdit={data.can.edit && status === "WAITING_APPROVAL"} disabled={pending || busy} onSent={() => router.refresh()} onError={setError} />
        )}

        {/* Caption details */}
        {shown && (
          <Card>
            <CardHeader><CardTitle>{t.caption}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3 pt-3 text-sm">
              {shown.hook && <Detail label={t.hook} value={shown.hook} />}
              {shown.caption && <p className="whitespace-pre-wrap leading-relaxed">{shown.caption}</p>}
              {shown.cta && <Detail label={t.cta} value={shown.cta} />}
              {shown.hashtags.length > 0 && <p className="text-brand" dir="auto">{shown.hashtags.map((h) => `#${h}`).join(" ")}</p>}
            </CardContent>
          </Card>
        )}

        {/* Reel script */}
        {data.type === "REEL" && shown?.script && <ReelScript t={t} script={shown.script} music={data.reel?.musicSuggestion} />}

        {/* Scores */}
        {data.scores.potential !== null && (
          <Card>
            <CardHeader><CardTitle>{t.scores}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3 pt-3">
              {(["hook", "visual", "cta", "brand", "potential"] as const).map((k) => data.scores[k] !== null && (
                <div key={k} className="flex items-center gap-3 text-sm">
                  <span className="w-32 shrink-0 text-muted">{t.scoreLabels[k]}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted"><div className="h-full rounded-full bg-[linear-gradient(90deg,var(--brand),var(--brand-accent))]" style={{ width: `${data.scores[k]}%` }} /></div>
                  <span className="w-8 text-end font-semibold">{data.scores[k]}</span>
                </div>
              ))}
              <p className="text-xs text-muted">{t.scoreNote}</p>
            </CardContent>
          </Card>
        )}

        {/* Published + metrics */}
        {data.publication?.permalink && (
          <a href={data.publication.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-brand hover:underline">
            <ExternalLink className="size-4" />{t.viewOnInstagram}
          </a>
        )}
        {data.metrics && (
          <Card>
            <CardHeader><CardTitle>{t.metrics}</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-3 gap-3 pt-3 sm:grid-cols-6">
              {(Object.keys(t.metricLabels) as (keyof T["metricLabels"])[]).map((k) => (
                <div key={k} className="rounded-xl bg-surface-muted p-3 text-center">
                  <div className="text-lg font-bold">{num(data.metrics![k], locale, true)}</div>
                  <div className="text-xs text-muted">{t.metricLabels[k]}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Versions */}
        {real.length > 1 && (
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" />{t.versions}</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-1 pt-3">
              {real.map((v) => (
                <button key={v.id} onClick={() => setViewVersion(v.id)} className={cn("flex items-start gap-3 rounded-xl p-3 text-start transition hover:bg-surface-muted", shown?.id === v.id && "bg-brand-50")}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-muted text-xs font-bold">v{v.number}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {v.createdBy === "AI" ? t.byAi : t.byUser}
                      {v.id === current?.id && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">{t.current}</span>}
                      <span className="text-xs font-normal text-muted">{relativeTime(v.createdAt, locale)}</span>
                    </p>
                    {(v.changeRequest || v.changeSummary) && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{v.changeRequest ? `“${v.changeRequest}”` : v.changeSummary}</p>}
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <p><span className="font-semibold">{label}: </span>{value}</p>;
}

function InstagramPreview({ data, version, t }: { data: DetailData; version: DetailData["versions"][number] | undefined; t: T }) {
  const [idx, setIdx] = useState(0);
  const media = version?.media ?? [];
  const m = media[Math.min(idx, media.length - 1)];
  const tall = data.type === "REEL" || data.type === "STORY";
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-lift">
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        {data.account.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.account.avatar} alt="" className="size-8 rounded-full object-cover ring-2 ring-pink-400 ring-offset-1" />
        ) : (
          <span className="size-8 rounded-full bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))]" />
        )}
        <span className="truncate text-sm font-semibold" dir="ltr">{data.account.name}</span>
        <MoreHorizontal className="ms-auto size-5 text-muted" />
      </div>
      <div className={cn("relative bg-surface-muted", tall ? "aspect-[9/16] max-h-[640px]" : "aspect-[4/5]")}>
        {m ? (
          m.kind === "VIDEO" ? (
            <video key={m.id} src={m.url} controls playsInline className="size-full bg-black object-contain" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={m.id} src={m.url} alt={version?.headline ?? ""} className="size-full object-cover" />
          )
        ) : (
          <div className="grid size-full place-items-center text-sm text-muted">
            {["GENERATING", "RESEARCHING"].includes(data.status) ? <Loader2 className="size-8 animate-spin text-brand" /> : data.type === "REEL" ? <Clapperboard className="size-8" /> : t.noMedia}
          </div>
        )}
        {media.length > 1 && (
          <>
            <button onClick={() => setIdx((i) => Math.max(0, i - 1))} className="absolute start-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/85 shadow-soft rtl:rotate-180" aria-label="prev"><ChevronLeft className="size-4" /></button>
            <button onClick={() => setIdx((i) => Math.min(media.length - 1, i + 1))} className="absolute end-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/85 shadow-soft rtl:rotate-180" aria-label="next"><ChevronRight className="size-4" /></button>
            <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1">{media.map((x, i) => <span key={x.id} className={cn("size-1.5 rounded-full", i === idx ? "bg-white" : "bg-white/50")} />)}</div>
          </>
        )}
      </div>
      <div className="flex items-center gap-4 px-3.5 pt-3 text-foreground">
        <Heart className="size-5" /><MessageCircle className="size-5" /><Send className="size-5" /><Bookmark className="ms-auto size-5" />
      </div>
      <div className="px-3.5 pb-4 pt-2 text-sm leading-relaxed">
        {version?.caption ? (
          <p className="line-clamp-6 whitespace-pre-wrap"><span className="font-semibold" dir="ltr">{data.account.name}</span>{" "}{version.caption}</p>
        ) : (
          <div className="flex flex-col gap-1.5"><div className="h-2 w-4/5 rounded-full bg-surface-muted" /><div className="h-2 w-3/5 rounded-full bg-surface-muted" /></div>
        )}
        {version && version.hashtags.length > 0 && <p className="mt-1 line-clamp-2 text-sky-700" dir="auto">{version.hashtags.map((h) => `#${h}`).join(" ")}</p>}
      </div>
    </div>
  );
}

function ChangeChat({ t, data, locale, canEdit, disabled, onSent, onError }: { t: T; data: DetailData; locale: Locale; canEdit: boolean; disabled: boolean; onSent: () => void; onError: (e: string) => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const send = () => {
    const message = text.trim();
    if (!message) return;
    start(async () => {
      const r = await requestChangesAction({ id: data.id, message });
      if (!r.ok) onError(r.error);
      else setText("");
      onSent();
    });
  };
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><MessageCircle className="size-4" />{t.chatTitle}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 pt-3">
        {data.chat.length === 0 && <p className="text-sm text-muted">{t.chatEmpty}</p>}
        <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
          {data.chat.map((m) => (
            <div key={m.id} className={cn("max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm", m.author === "USER" ? "ms-auto rounded-se-sm bg-brand text-white" : m.author === "AI" ? "me-auto rounded-ss-sm bg-surface-muted" : "mx-auto bg-transparent text-xs text-muted")}>
              {m.author === "AI" && <Sparkles className="mb-1 size-3.5 text-brand" />}
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p suppressHydrationWarning className={cn("mt-1 text-[10px]", m.author === "USER" ? "text-white/70" : "text-muted")}>{relativeTime(m.createdAt, locale)}{m.channel === "WHATSAPP" ? " · WhatsApp" : ""}</p>
            </div>
          ))}
        </div>
        {canEdit && (
          <div className="flex items-end gap-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t.chatPlaceholder} rows={2} className="min-h-0 flex-1" maxLength={2000}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <Button variant="gradient" size="icon" loading={pending} disabled={disabled || !text.trim()} onClick={send} aria-label={t.send}><Send className="size-4 rtl:-scale-x-100" /></Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EditPanel({ t, contentId, version, onDone }: { t: T; contentId: string; version: DetailData["versions"][number]; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ hook: version.hook ?? "", caption: version.caption ?? "", cta: version.cta ?? "", hashtags: version.hashtags.map((h) => `#${h}`).join(" ") });
  return (
    <Card className="border-brand/30">
      <CardHeader><CardTitle>{t.edit}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4 pt-3">
        {error && <FormAlert state={{ ok: false, error }} />}
        <div className="flex flex-col gap-1.5"><Label>{t.hook}</Label><Input value={f.hook} onChange={(e) => setF({ ...f, hook: e.target.value })} maxLength={300} /></div>
        <div className="flex flex-col gap-1.5"><Label>{t.caption}</Label><Textarea value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} rows={8} maxLength={2200} /></div>
        <div className="flex flex-col gap-1.5"><Label>{t.cta}</Label><Input value={f.cta} onChange={(e) => setF({ ...f, cta: e.target.value })} maxLength={300} /></div>
        <div className="flex flex-col gap-1.5"><Label>{t.hashtags}</Label><Input value={f.hashtags} onChange={(e) => setF({ ...f, hashtags: e.target.value })} dir="ltr" /></div>
        <Button variant="gradient" loading={pending} className="self-start" onClick={() => start(async () => {
          const r = await editAction({ id: contentId, ...f });
          if (!r.ok) setError(r.error); else onDone();
        })}>{t.save}</Button>
      </CardContent>
    </Card>
  );
}

function ReelScript({ t, script, music }: { t: T; script: NonNullable<DetailData["versions"][number]["script"]>; music?: string | null }) {
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Clapperboard className="size-4" />{t.script}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 pt-3 text-sm">
        {(script.scenes ?? []).map((s, i) => (
          <div key={i} className="rounded-xl border border-border p-3">
            <p className="mb-1 text-xs font-semibold text-brand">{fmt(t.scene, { n: i + 1 })}{s.durationSec ? ` · ${s.durationSec}s` : ""}</p>
            {s.visual && <p>{s.visual}</p>}
            {s.overlay && <p className="mt-1 font-semibold">“{s.overlay}”</p>}
            {s.voiceover && <p className="mt-1 text-muted">🎙 {s.voiceover}</p>}
          </div>
        ))}
        {script.voiceover && <p><span className="font-semibold">{t.voiceover}: </span>{script.voiceover}</p>}
        {(script.music || music) && <p className="flex items-center gap-1.5"><Music className="size-4 text-muted" /><span className="font-semibold">{t.music}: </span>{script.music ?? music}</p>}
      </CardContent>
    </Card>
  );
}
