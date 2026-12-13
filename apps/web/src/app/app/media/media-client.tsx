"use client";

import { Download, Film, Sparkles, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Uploader } from "@/components/media/uploader";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { bytes, dateOnly } from "@/lib/format";
import { deleteMediaAction } from "../growth-actions";

type T = Messages<"growth">["media"];
export type MediaItem = {
  id: string; kind: string; source: string; fileName: string; url: string; thumbUrl: string;
  sizeBytes: number; width: number | null; height: number | null; tags: string[]; createdAt: string;
};

export function MediaUpload({ labels }: { labels: T["upload"] }) {
  const router = useRouter();
  return <Uploader labels={labels} onUploaded={() => router.refresh()} />;
}

export function MediaGrid({ items, canDelete, t, locale }: { items: MediaItem[]; canDelete: boolean; t: T; locale: Locale }) {
  const [open, setOpen] = useState<MediaItem | null>(null);
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {items.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => setOpen(m)} className="group relative block aspect-square w-full overflow-hidden rounded-2xl border border-border bg-surface-muted focus-visible:ring-2 focus-visible:ring-brand">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs */}
              <img src={m.thumbUrl} alt={m.fileName} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" />
              {m.kind === "VIDEO" && <span className="absolute end-2 top-2 grid size-7 place-items-center rounded-full bg-black/60 text-white"><Film className="size-3.5" /></span>}
              {m.source === "GENERATED" && <span className="absolute start-2 top-2 grid size-7 place-items-center rounded-full bg-brand/90 text-white"><Sparkles className="size-3.5" /></span>}
            </button>
          </li>
        ))}
      </ul>
      {open && <Preview item={open} onClose={() => setOpen(null)} canDelete={canDelete} t={t} locale={locale} />}
    </>
  );
}

function Preview({ item, onClose, canDelete, t, locale }: { item: MediaItem; onClose: () => void; canDelete: boolean; t: T; locale: Locale }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal onClick={onClose}>
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-surface shadow-lift md:flex-row" onClick={(e) => e.stopPropagation()}>
        <div className="grid min-h-64 flex-1 place-items-center bg-black">
          {item.kind === "VIDEO" ? (
            <video src={item.url} controls playsInline className="max-h-[70dvh] w-full" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URLs
            <img src={item.url} alt={item.fileName} className="max-h-[70dvh] w-full object-contain" />
          )}
        </div>
        <aside className="flex w-full flex-col gap-4 p-5 md:w-72">
          <div className="flex items-start justify-between gap-2">
            <h3 className="break-all font-semibold">{item.fileName}</h3>
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-surface-muted" aria-label="Close"><X className="size-5" /></button>
          </div>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">{t.size}</dt><dd>{bytes(item.sizeBytes, locale)}</dd>
            {item.width && item.height && <><dt className="text-muted">{t.dimensions}</dt><dd dir="ltr" className="text-end md:text-start">{item.width}×{item.height}</dd></>}
            <dt className="text-muted">{t.created}</dt><dd>{dateOnly(item.createdAt, locale)}</dd>
            <dt className="text-muted">{t.details}</dt><dd>{t.sources[item.source as keyof T["sources"]] ?? item.source}</dd>
          </dl>
          {item.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">{item.tags.map((tag) => <span key={tag} className="rounded-full bg-surface-muted px-2 py-0.5 text-xs">#{tag}</span>)}</div>
          )}
          <div className="mt-auto flex flex-col gap-2">
            <a href={item.url} download={item.fileName} target="_blank" rel="noopener" className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border text-sm font-medium hover:bg-surface-muted">
              <Download className="size-4" /> {t.download}
            </a>
            {canDelete && (
              <Button
                variant="ghost"
                className="text-danger"
                loading={pending}
                onClick={() => {
                  if (!window.confirm(t.deleteConfirm)) return;
                  start(async () => {
                    const r = await deleteMediaAction({ id: item.id });
                    if (!r.ok) return setError(r.error);
                    onClose();
                    router.refresh();
                  });
                }}
              >
                <Trash2 className="size-4" /> {t.delete}
              </Button>
            )}
            {error && <p className="text-xs text-danger" role="alert">{error}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
