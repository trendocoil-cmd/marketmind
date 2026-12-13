"use client";

import { Film, Loader2, UploadCloud, X } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";

export interface UploadedMedia {
  id: string;
  kind: string;
  fileName: string;
  url: string;
  thumbUrl: string;
  assetId?: string;
}

type Pending = { key: string; name: string; error?: string };

/** Drag & drop uploader → POST /api/media/upload (validated server-side by magic bytes). */
export function Uploader({ assetType, accept = "image/*,video/*", multiple = true, labels, onUploaded, compact, className }: {
  assetType?: string;
  accept?: string;
  multiple?: boolean;
  labels: { drop: string; formats: string; uploading: string; failed: string };
  onUploaded?: (m: UploadedMedia) => void;
  compact?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);

  async function upload(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      setPending((p) => [...p, { key, name: file.name }]);
      const fd = new FormData();
      fd.append("file", file);
      if (assetType) fd.append("assetType", assetType);
      try {
        const res = await fetch("/api/media/upload", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? labels.failed);
        onUploaded?.({ ...json.media, assetId: json.assetId });
        setPending((p) => p.filter((x) => x.key !== key));
      } catch (e) {
        setPending((p) => p.map((x) => (x.key === key ? { ...x, error: e instanceof Error ? e.message : labels.failed } : x)));
      }
    }
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-center transition",
          compact ? "px-4 py-5" : "px-6 py-10",
          drag ? "border-brand bg-brand-50" : "border-border bg-surface-muted/50 hover:border-brand/50 hover:bg-brand-50/50",
        )}
      >
        <UploadCloud className={cn("text-brand", compact ? "size-6" : "size-8")} />
        <span className="text-sm font-medium">{labels.drop}</span>
        <span className="text-xs text-muted">{labels.formats}</span>
      </button>
      <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }} />
      {pending.map((p) => (
        <div key={p.key} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", p.error ? "bg-red-50 text-red-800" : "bg-surface-muted")}>
          {p.error ? <X className="size-4" /> : <Loader2 className="size-4 animate-spin" />}
          <span className="truncate">{p.name}</span>
          <span className="ms-auto shrink-0 text-xs">{p.error ?? labels.uploading}</span>
          {p.error && <button type="button" className="text-xs underline" onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))}>✕</button>}
        </div>
      ))}
    </div>
  );
}

export function MediaThumb({ media, className, onRemove }: { media: Pick<UploadedMedia, "kind" | "thumbUrl" | "url" | "fileName">; className?: string; onRemove?: () => void }) {
  return (
    <div className={cn("group relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-muted", className)}>
      {media.kind === "VIDEO" ? (
        <div className="grid size-full place-items-center text-muted"><Film className="size-6" /></div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={media.thumbUrl || media.url} alt={media.fileName} className="size-full object-cover" loading="lazy" />
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-black/60 text-white opacity-0 transition group-hover:opacity-100" aria-label="remove">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
