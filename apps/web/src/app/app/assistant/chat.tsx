"use client";

import { Bot, MessageSquarePlus, Send, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/primitives";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";
import { createContentAction, sendAssistantMessage } from "../content-actions";

type Action = { type: string; label: string; topic: string; goal: string };
type Msg = { id: string; author: "USER" | "AI"; body: string; actions: Action[] };

export function AssistantChat({ t, threads, threadId: initialThread, initial, canCreate }: {
  t: Messages<"app">["assistant"]; threads: { id: string; title: string }[]; threadId: string | null; initial: Msg[]; canCreate: boolean;
}) {
  const router = useRouter();
  const [threadId, setThreadId] = useState(initialThread);
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const send = (message: string) => {
    const m = message.trim();
    if (!m || pending) return;
    setText("");
    setError(null);
    setMessages((cur) => [...cur, { id: `tmp-${Date.now()}`, author: "USER", body: m, actions: [] }]);
    start(async () => {
      const r = await sendAssistantMessage({ threadId: threadId ?? undefined, message: m });
      if (!r.ok) { setError(r.error); return; }
      if (!threadId) { setThreadId(r.data.threadId); router.replace(`/app/assistant?thread=${r.data.threadId}`, { scroll: false }); }
      const meta = r.data.reply.meta as { actions?: Action[] } | null;
      setMessages((cur) => [...cur, { id: r.data.reply.id, author: "AI", body: r.data.reply.body, actions: meta?.actions ?? [] }]);
    });
  };

  const runAction = (a: Action) => {
    if (a.type === "open_calendar") return router.push("/app/calendar");
    if (a.type === "open_analytics") return router.push("/app/analytics");
    if (a.type === "create_campaign") return router.push("/app/campaigns#new");
    const type = a.type === "create_reel" ? "REEL" : a.type === "create_story" ? "STORY" : "POST";
    start(async () => {
      const r = await createContentAction({ type, mode: "ai", topic: a.topic.slice(0, 300), goal: a.goal as never });
      if (!r.ok) setError(r.error);
      else { setNotice(t.created); router.push(`/app/content/${r.data.contentItemId}`); }
    });
  };

  return (
    <div className="grid h-[calc(100dvh-8.5rem)] gap-4 lg:grid-cols-[16rem_1fr]">
      <aside className="hidden flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-surface p-3 lg:flex">
        <Link href="/app/assistant" className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700"><MessageSquarePlus className="size-4" />{t.newChat}</Link>
        <p className="mt-2 px-3 text-xs font-semibold text-muted">{t.history}</p>
        {threads.map((th) => (
          <Link key={th.id} href={`/app/assistant?thread=${th.id}`} className={cn("truncate rounded-xl px-3 py-2 text-sm hover:bg-surface-muted", th.id === threadId && "bg-surface-muted font-medium")}>{th.title}</Link>
        ))}
      </aside>

      <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        <div className="flex items-center gap-3 border-b border-border px-5 py-3">
          <span className="grid size-9 place-items-center rounded-xl bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] text-white"><Bot className="size-5" /></span>
          <div><h1 className="font-semibold">{t.title}</h1><p className="text-xs text-muted">{t.subtitle}</p></div>
          <Link href="/app/assistant" className="ms-auto rounded-lg p-2 text-muted hover:bg-surface-muted lg:hidden" aria-label={t.newChat}><MessageSquarePlus className="size-5" /></Link>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {messages.length === 0 && (
            <div className="mx-auto flex max-w-lg flex-col items-center gap-5 py-10 text-center">
              <Sparkles className="size-10 text-brand" />
              <p className="text-muted">{t.subtitle}</p>
              <div className="grid w-full gap-2 sm:grid-cols-2">
                {t.suggestions.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-2xl border border-border p-3 text-start text-sm transition hover:border-brand/40 hover:bg-brand-50/40">{s}</button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-4">
            {messages.map((m) => (
              <div key={m.id} className={cn("flex max-w-[88%] flex-col gap-2", m.author === "USER" ? "ms-auto items-end" : "me-auto items-start")}>
                <div className={cn("whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed", m.author === "USER" ? "rounded-se-sm bg-brand text-white" : "rounded-ss-sm bg-surface-muted")}>{m.body}</div>
                {canCreate && m.actions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.actions.map((a, i) => (
                      <Button key={i} size="sm" variant="secondary" disabled={pending} onClick={() => runAction(a)}><Sparkles className="size-3.5 text-brand" />{a.label}</Button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {pending && <div className="me-auto flex items-center gap-2 rounded-2xl bg-surface-muted px-4 py-3 text-sm text-muted"><Sparkles className="size-4 animate-pulse text-brand" />{t.thinking}</div>}
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
            {notice && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
            <div ref={bottom} />
          </div>
        </div>

        <form className="flex items-end gap-2 border-t border-border p-3 sm:p-4" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t.placeholder} rows={1} maxLength={4000} className="max-h-40 min-h-11 flex-1 resize-none"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} />
          <Button type="submit" variant="gradient" size="icon" disabled={!text.trim() || pending} aria-label={t.send}><Send className="size-4 rtl:-scale-x-100" /></Button>
        </form>
      </section>
    </div>
  );
}
