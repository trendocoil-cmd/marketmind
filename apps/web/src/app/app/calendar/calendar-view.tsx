"use client";

import { ChevronLeft, ChevronRight, Clapperboard, Image as ImageIcon, Layers, Plus, Smartphone, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/ui/form";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { fmt } from "@/i18n/messages/define";
import { cn } from "@/lib/cn";
import { addDays, addMonths, daysBetween, startOfMonth } from "@/lib/dates";
import { intlLocale } from "@/lib/format";
import { rescheduleAction } from "../content-actions";

export interface CalItem { id: string; type: "POST" | "CAROUSEL" | "REEL" | "STORY"; status: string; title: string; day: string; time: string; thumb: string | null; isVideo: boolean; preparesOn?: string }
export interface CalEvent { id: string; day: string; title: string; kind: "holiday" | "campaign" | "custom" }

const STATUS_DOT: Record<string, string> = {
  IDEA: "bg-slate-300", RESEARCHING: "bg-sky-400", GENERATING: "bg-violet-400", DRAFT: "bg-slate-400", WAITING_APPROVAL: "bg-amber-400", CHANGES_REQUESTED: "bg-orange-400",
  APPROVED: "bg-emerald-400", SCHEDULED: "bg-blue-500", PUBLISHING: "bg-indigo-500", PUBLISHED: "bg-green-500", FAILED: "bg-red-500", REJECTED: "bg-rose-400",
};
const TYPE_ICON = { POST: ImageIcon, CAROUSEL: Layers, REEL: Clapperboard, STORY: Smartphone };
const LOCKED = ["PUBLISHED", "PUBLISHING"];

export function CalendarView({ view, anchor, today, from, to, items, events, locale, t, statusLabels, canEdit, canCreate }: {
  view: "month" | "week" | "day"; anchor: string; today: string; from: string; to: string; items: CalItem[]; events: CalEvent[]; locale: Locale;
  t: Messages<"content">["calendar"]; statusLabels: Record<string, string>; canEdit: boolean; canCreate: boolean;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [local, setLocal] = useState(items);
  const [prevItems, setPrevItems] = useState(items);
  if (prevItems !== items) {
    // Fresh server data (navigation / refresh) replaces optimistic state.
    setPrevItems(items);
    setLocal(items);
  }
  const byDay = (d: string) => local.filter((i) => i.day === d).sort((a, b) => a.time.localeCompare(b.time));
  const evByDay = (d: string) => events.filter((e) => e.day === d);
  const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  const L = intlLocale(locale);
  const fmtDay = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(L, { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const title = view === "month" ? fmtDay(anchor, { month: "long", year: "numeric" }) : view === "week" ? `${fmtDay(from, { day: "numeric", month: "short" })} – ${fmtDay(to, { day: "numeric", month: "short", year: "numeric" })}` : fmtDay(anchor, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const step = (n: number) => (view === "month" ? addMonths(anchor, n) : addDays(anchor, view === "week" ? 7 * n : n));
  const href = (p: { view?: string; date?: string }) => `/app/calendar?view=${p.view ?? view}&date=${p.date ?? anchor}`;

  const move = (id: string, day: string) => {
    const item = local.find((i) => i.id === id);
    if (!item || item.day === day || LOCKED.includes(item.status)) return;
    if (day < today) return;
    setLocal((cur) => cur.map((i) => (i.id === id ? { ...i, day } : i)));
    setError(null);
    start(async () => {
      const r = await rescheduleAction({ id, date: day, time: item.time });
      if (!r.ok) { setError(r.error); setLocal(items); }
      router.refresh();
    });
  };

  const Chip = ({ i, compact }: { i: CalItem; compact?: boolean }) => {
    const Icon = TYPE_ICON[i.type];
    return (
      <Link
        href={`/app/content/${i.id}`}
        draggable={canEdit && !LOCKED.includes(i.status)}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", i.id)}
        title={`${i.time} · ${i.preparesOn ? fmt(t.preparesOn, { date: i.preparesOn }) : statusLabels[i.status]} · ${i.title}`}
        className={cn("group flex items-center gap-1.5 rounded-lg border border-border bg-surface px-1.5 py-1 text-[11px] leading-tight shadow-xs transition hover:border-brand/50", !LOCKED.includes(i.status) && canEdit && "cursor-grab active:cursor-grabbing")}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[i.status] ?? "bg-slate-300")} />
        {!compact && i.thumb && !i.isVideo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={i.thumb} alt="" className="size-5 shrink-0 rounded object-cover" />
        ) : (
          <Icon className="size-3 shrink-0 text-muted" />
        )}
        <span className="shrink-0 font-medium tabular-nums" dir="ltr">{i.time}</span>
        <span className="truncate">{i.title}</span>
      </Link>
    );
  };

  const dropProps = (day: string) => canEdit ? {
    onDragOver: (e: React.DragEvent) => { if (day >= today) { e.preventDefault(); setDragOver(day); } },
    onDragLeave: () => setDragOver((d) => (d === day ? null : d)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragOver(null); move(e.dataTransfer.getData("text/plain"), day); },
  } : {};

  const weekdays = days.slice(0, 7).map((d) => fmtDay(d, { weekday: "short" }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href({ date: step(-1) })} className="grid size-9 place-items-center rounded-xl border border-border bg-surface hover:bg-surface-muted" aria-label={t.prev}><ChevronRight className="size-4 ltr:rotate-180" /></Link>
          <Link href={href({ date: step(1) })} className="grid size-9 place-items-center rounded-xl border border-border bg-surface hover:bg-surface-muted" aria-label={t.next}><ChevronLeft className="size-4 ltr:rotate-180" /></Link>
          <Link href={href({ date: today })} className="rounded-xl border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:bg-surface-muted">{t.today}</Link>
          <h2 className="ms-2 text-lg font-semibold">{title}</h2>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-surface p-1">
          {(["month", "week", "day"] as const).map((v) => (
            <Link key={v} href={href({ view: v })} className={cn("rounded-lg px-3 py-1.5 text-sm font-medium transition", view === v ? "bg-foreground text-background" : "text-muted hover:text-foreground")}>{t.views[v]}</Link>
          ))}
        </div>
      </div>
      {error && <FormAlert state={{ ok: false, error }} />}
      {canEdit && view !== "day" && <p className="text-xs text-muted">{t.dragHint}</p>}

      {view === "month" && (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <div className="grid grid-cols-7 border-b border-border bg-surface-muted/60 text-center text-xs font-semibold text-muted">
            {weekdays.map((w) => <div key={w} className="py-2">{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const list = byDay(d);
              const ev = evByDay(d);
              const outside = d.slice(0, 7) !== startOfMonth(anchor).slice(0, 7);
              return (
                <div key={d} {...dropProps(d)} className={cn("group relative flex min-h-24 flex-col gap-1 border-b border-e border-border p-1.5 sm:min-h-32", outside && "bg-surface-muted/40", dragOver === d && "bg-brand-50 ring-2 ring-inset ring-brand")}>
                  <div className="flex items-center justify-between">
                    <Link href={href({ view: "day", date: d })} className={cn("grid size-6 place-items-center rounded-full text-xs font-medium", d === today ? "bg-brand text-white" : outside ? "text-muted/60" : "")}>{Number(d.slice(8))}</Link>
                    {canCreate && d >= today && <Link href={`/app/create?date=${d}`} className="hidden size-5 place-items-center rounded text-muted hover:bg-surface-muted group-hover:grid" aria-label={t.addHere}><Plus className="size-3.5" /></Link>}
                  </div>
                  {ev.map((e) => <span key={e.id} className={cn("truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium", e.kind === "holiday" ? "bg-amber-100 text-amber-800" : "bg-pink-100 text-pink-800")}>{e.title}</span>)}
                  <div className="hidden flex-col gap-1 sm:flex">
                    {list.slice(0, 3).map((i) => <Chip key={i.id} i={i} compact />)}
                    {list.length > 3 && <Link href={href({ view: "day", date: d })} className="px-1 text-[11px] font-medium text-brand">{fmt(t.more, { count: list.length - 3 })}</Link>}
                  </div>
                  {list.length > 0 && (
                    <div className="flex flex-wrap gap-0.5 sm:hidden">{list.map((i) => <span key={i.id} className={cn("size-1.5 rounded-full", STATUS_DOT[i.status])} />)}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "week" && (
        <div className="grid gap-3 md:grid-cols-7">
          {days.map((d) => (
            <div key={d} {...dropProps(d)} className={cn("flex min-h-40 flex-col gap-2 rounded-2xl border border-border bg-surface p-2.5 shadow-soft", d === today && "ring-2 ring-brand/40", dragOver === d && "bg-brand-50 ring-2 ring-brand")}>
              <Link href={href({ view: "day", date: d })} className="flex items-baseline justify-between text-sm">
                <span className="font-semibold">{fmtDay(d, { weekday: "short" })}</span>
                <span className="text-muted">{fmtDay(d, { day: "numeric", month: "short" })}</span>
              </Link>
              {evByDay(d).map((e) => <span key={e.id} className="truncate rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">{e.title}</span>)}
              {byDay(d).map((i) => <Chip key={i.id} i={i} />)}
              {canCreate && d >= today && <Link href={`/app/create?date=${d}`} className="mt-auto flex items-center justify-center gap-1 rounded-lg border border-dashed border-border py-1.5 text-xs text-muted hover:border-brand hover:text-brand"><Plus className="size-3.5" />{t.addHere}</Link>}
            </div>
          ))}
        </div>
      )}

      {view === "day" && (
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
          {evByDay(anchor).map((e) => <p key={e.id} className="mb-3 inline-flex rounded-lg bg-amber-100 px-2.5 py-1 text-sm font-medium text-amber-800">{e.title}</p>)}
          {byDay(anchor).length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center text-muted">
              <Sparkles className="size-8 text-brand/60" />
              <p>{t.empty}</p>
              {canCreate && anchor >= today && <Link href={`/app/create?date=${anchor}`} className="text-sm font-semibold text-brand hover:underline">{t.addHere}</Link>}
            </div>
          ) : (
            <ol className="flex flex-col divide-y divide-border">
              {byDay(anchor).map((i) => {
                const Icon = TYPE_ICON[i.type];
                return (
                  <li key={i.id}>
                    <Link href={`/app/content/${i.id}`} className="flex items-center gap-4 py-3 hover:bg-surface-muted/50">
                      <span className="w-14 shrink-0 text-sm font-semibold tabular-nums" dir="ltr">{i.time}</span>
                      {i.thumb && !i.isVideo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={i.thumb} alt="" className="size-14 rounded-xl object-cover" />
                      ) : (
                        <span className="grid size-14 place-items-center rounded-xl bg-surface-muted"><Icon className="size-5 text-muted" /></span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{i.title}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted"><span className={cn("size-2 rounded-full", STATUS_DOT[i.status])} />{i.preparesOn ? fmt(t.preparesOn, { date: i.preparesOn }) : statusLabels[i.status]}</p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
        <span className="font-medium">{t.legend}:</span>
        {["IDEA", "WAITING_APPROVAL", "SCHEDULED", "PUBLISHED", "FAILED"].map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", STATUS_DOT[s])} />{statusLabels[s]}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-300" />{t.holiday}</span>
      </div>
    </div>
  );
}
