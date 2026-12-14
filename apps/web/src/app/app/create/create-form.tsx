"use client";

import { Clapperboard, Image as ImageIcon, Layers, PenLine, Smartphone, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AiWorking } from "@/components/ai/ai-working";
import { MediaThumb, Uploader, type UploadedMedia } from "@/components/media/uploader";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form";
import { Input, Label, Textarea } from "@/components/ui/primitives";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { fmt } from "@/i18n/messages/define";
import { cn } from "@/lib/cn";
import { createContentAction } from "../content-actions";

type T = Messages<"content">["create"];
type Type = "POST" | "CAROUSEL" | "REEL" | "STORY";
const TYPE_ICONS = { POST: ImageIcon, CAROUSEL: Layers, REEL: Clapperboard, STORY: Smartphone };

const select = "h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-ring";

export function CreateForm({ t, goals, uploadLabels, locale, initialType, initialDate, initialTopic, initialGoal, initialCampaign, library, campaigns, storiesEnabled, usage }: {
  t: T; goals: Record<string, string>; uploadLabels: { drop: string; formats: string; uploading: string; failed: string }; locale: Locale;
  initialType: Type; initialDate?: string; initialTopic?: string; initialGoal?: string; initialCampaign?: string;
  library: UploadedMedia[]; campaigns: { id: string; name: string }[]; storiesEnabled: boolean;
  usage: Record<"POST" | "REEL" | "STORY", { used: number; limit: number }>;
}) {
  const [type, setType] = useState<Type>(initialType);
  const [mode, setMode] = useState<"ai" | "manual">("ai");
  const [reelSeconds, setReelSeconds] = useState<15 | 30 | 45 | 60>(30);
  const [media, setMedia] = useState<UploadedMedia[]>([]);
  const [showLib, setShowLib] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ contentItemId: string; agentRunId: string | null } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  if (result?.agentRunId) {
    return (
      <div className="rounded-3xl border border-border bg-surface p-6 shadow-soft sm:p-10">
        <AiWorking runId={result.agentRunId} locale={locale} title={t.generating} subtitle="" steps={t.generatingSteps} doneTitle={t.ready} doneSubtitle={t.readyDesc} failed={t.generating} goLabel={t.view} goHref={`/app/content/${result.contentItemId}`} />
      </div>
    );
  }

  const u = usage[type === "CAROUSEL" ? "POST" : type];
  const types: Type[] = storiesEnabled ? ["POST", "CAROUSEL", "REEL", "STORY"] : ["POST", "CAROUSEL", "REEL"];

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const str = (k: string) => (fd.get(k) as string | null)?.trim() || undefined;
      const r = await createContentAction({
        type, mode, goal: str("goal") as never, topic: str("topic"), instructions: str("instructions"), caption: str("caption"), hashtags: str("hashtags"),
        mediaIds: media.map((m) => m.id), date: str("date"), time: str("time"), campaignId: str("campaignId"),
        reelSeconds: type === "REEL" && mode === "ai" ? reelSeconds : undefined,
      });
      if (!r.ok) setError(r.error);
      else if (r.data.agentRunId) setResult(r.data);
      else router.push(`/app/content/${r.data.contentItemId}`);
    });
  }

  return (
    <form action={submit} className="flex flex-col gap-6">
      {error && <FormAlert state={{ ok: false, error }} />}

      <section className="flex flex-col gap-3">
        <Label>{t.typeLabel}</Label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup">
          {types.map((x) => {
            const Icon = TYPE_ICONS[x];
            return (
              <button key={x} type="button" role="radio" aria-checked={type === x} onClick={() => setType(x)}
                className={cn("flex flex-col items-start gap-2 rounded-2xl border-2 bg-surface p-4 text-start transition", type === x ? "border-brand shadow-lift" : "border-border hover:border-brand/40")}>
                <Icon className={cn("size-5", type === x ? "text-brand" : "text-muted")} />
                <span className="font-semibold">{t.types[x]}</span>
                <span className="text-xs text-muted">{t.typeDesc[x]}</span>
              </button>
            );
          })}
        </div>
        {u.limit >= 0 && <p className="text-xs text-muted">{fmt(t.limitNote, { used: u.used, limit: u.limit })}</p>}
      </section>

      <section className="flex flex-col gap-3">
        <Label>{t.modeLabel}</Label>
        <div className="grid grid-cols-2 gap-3">
          {(["ai", "manual"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
              className={cn("flex items-center gap-3 rounded-2xl border-2 bg-surface p-4 text-start font-medium transition", mode === m ? "border-brand shadow-lift" : "border-border hover:border-brand/40")}>
              {m === "ai" ? <Sparkles className="size-5 text-brand" /> : <PenLine className="size-5 text-muted" />}
              {t.modes[m]}
            </button>
          ))}
        </div>
      </section>

      <div className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-5 shadow-soft sm:p-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="goal">{t.goal}</Label>
            <select id="goal" name="goal" defaultValue={initialGoal ?? (type === "REEL" ? "BEHIND_THE_SCENES" : "PROMOTE_PRODUCT")} className={select}>
              {Object.entries(goals).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {campaigns.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campaignId">{t.campaign}</Label>
              <select id="campaignId" name="campaignId" defaultValue={initialCampaign ?? ""} className={select}>
                <option value="">{t.noCampaign}</option>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}
        </div>

        {type === "REEL" && mode === "ai" && (
          <div className="flex flex-col gap-2">
            <Label id="reel-length">{t.reelLength}</Label>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-labelledby="reel-length">
              {([15, 30, 45, 60] as const).map((n) => (
                <button key={n} type="button" role="radio" aria-checked={reelSeconds === n} onClick={() => setReelSeconds(n)}
                  className={cn("h-11 rounded-xl border-2 text-sm font-semibold tabular-nums transition", reelSeconds === n ? "border-brand bg-brand/5 text-brand" : "border-border bg-surface hover:border-brand/40")}>
                  {fmt(t.reelSeconds, { n })}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">{t.reelLengthHint}</p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="topic">{t.topic}</Label>
          <Input id="topic" name="topic" defaultValue={initialTopic} placeholder={t.topicPlaceholder} required={mode === "ai"} maxLength={300} />
        </div>

        {mode === "ai" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="instructions">{t.instructions}</Label>
            <Textarea id="instructions" name="instructions" placeholder={t.instructionsPlaceholder} rows={3} className="min-h-0" maxLength={2000} />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="caption">{t.caption}</Label>
              <Textarea id="caption" name="caption" rows={6} maxLength={2200} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="hashtags">{t.hashtags}</Label>
              <Input id="hashtags" name="hashtags" dir="ltr" placeholder="#coffee #haifa" />
            </div>
          </>
        )}

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label>{t.media}</Label>
            {library.length > 0 && <button type="button" className="text-sm font-medium text-brand hover:underline" onClick={() => setShowLib((v) => !v)}>{t.pickFromLibrary}</button>}
          </div>
          {mode === "ai" && <p className="-mt-1 text-xs text-muted">{t.mediaHint}</p>}
          {media.length > 0 && (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {media.map((m) => <MediaThumb key={m.id} media={m} onRemove={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))} />)}
            </div>
          )}
          {showLib && (
            <div className="relative rounded-2xl border border-border bg-surface-muted/50 p-3">
              <button type="button" className="absolute end-2 top-2 rounded-lg p-1 hover:bg-surface" onClick={() => setShowLib(false)} aria-label="close"><X className="size-4" /></button>
              <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto pt-6 sm:grid-cols-6">
                {library.map((m) => {
                  const on = media.some((x) => x.id === m.id);
                  return (
                    <button type="button" key={m.id} onClick={() => setMedia((cur) => (on ? cur.filter((x) => x.id !== m.id) : [...cur, m].slice(0, 10)))} className={cn("rounded-xl ring-offset-2 transition", on && "ring-2 ring-brand")}>
                      <MediaThumb media={m} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <Uploader compact labels={uploadLabels} accept={type === "REEL" ? "video/*,image/*" : "image/*,video/*"} onUploaded={(m) => setMedia((cur) => [...cur, m].slice(0, 10))} />
        </div>

        <div className="flex flex-col gap-2">
          <Label>{t.when}</Label>
          <div className="grid grid-cols-2 gap-3">
            <Input type="date" name="date" defaultValue={initialDate} aria-label={t.date} />
            <Input type="time" name="time" aria-label={t.time} />
          </div>
          <p className="text-xs text-muted">{t.whenHint}</p>
        </div>
      </div>

      <Button type="submit" variant="gradient" size="lg" loading={pending} className="w-full sm:w-auto sm:self-end">
        {mode === "ai" ? t.submitAi : t.submitManual}
      </Button>
    </form>
  );
}
