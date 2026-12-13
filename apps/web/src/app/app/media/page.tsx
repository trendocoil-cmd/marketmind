import { prisma, type Prisma } from "@marketmind/db";
import { getEntitlements } from "@marketmind/services/entitlements";
import { storageUsedBytes, withUrls } from "@marketmind/services/media";
import { FolderOpen, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Progress } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { bytes } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { MediaGrid, MediaUpload } from "./media-client";

export const metadata: Metadata = { title: "Media library" };

const FILTERS = ["all", "IMAGE", "VIDEO", "ai", "uploads", "brand"] as const;
type Filter = (typeof FILTERS)[number];
const PAGE = 60;

export default async function MediaPage({ searchParams }: PageProps<"/app/media">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const locale = await getLocale();
  const t = (await getMessages("growth", locale)).media;
  const b = ctx.business;
  const filter: Filter = FILTERS.find((f) => f === sp.filter) ?? "all";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const page = Math.max(1, Math.min(200, Number(sp.page) || 1));

  const where: Prisma.MediaFileWhereInput = {
    businessId: b.id,
    deletedAt: null,
    kind: { in: ["IMAGE", "VIDEO"] },
    ...(filter === "IMAGE" || filter === "VIDEO" ? { kind: filter } : {}),
    ...(filter === "ai" ? { source: "GENERATED" } : {}),
    ...(filter === "uploads" ? { source: "UPLOADED" } : {}),
    ...(filter === "brand" ? { brandAssets: { some: {} } } : {}),
    ...(q ? { OR: [{ fileName: { contains: q, mode: "insensitive" } }, { tags: { has: q.toLowerCase() } }] } : {}),
  };
  const [rows, total, used, ent] = await Promise.all([
    prisma.mediaFile.findMany({ where, orderBy: { createdAt: "desc" }, take: PAGE, skip: (page - 1) * PAGE }),
    prisma.mediaFile.count({ where }),
    storageUsedBytes(b.id),
    getEntitlements(b.id),
  ]);
  const items = (await withUrls(rows)).map((m) => ({
    id: m.id, kind: m.kind, source: m.source, fileName: m.fileName, url: m.url, thumbUrl: m.thumbUrl,
    sizeBytes: m.sizeBytes, width: m.width, height: m.height, tags: m.tags, createdAt: m.createdAt.toISOString(),
  }));
  const quota = (ent.limits.storage_mb ?? 0) * 1024 * 1024;
  const href = (p: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams();
    const all = { filter: filter === "all" ? undefined : filter, q: q || undefined, ...p };
    for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== "" && !(k === "page" && String(v) === "1")) s.set(k, String(v));
    return `/app/media${s.size ? `?${s}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={quota > 0 && (
          <div className="w-56">
            <p className="mb-1 text-xs text-muted">{fmt(t.used, { used: bytes(used, locale), total: quota < 0 ? "∞" : bytes(quota, locale) })}</p>
            <Progress value={used} max={quota < 0 ? Number.MAX_SAFE_INTEGER : quota} />
          </div>
        )}
      />

      {ctx.permissions.includes("media.upload") && <MediaUpload labels={t.upload} />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link key={f} href={href({ filter: f === "all" ? undefined : f, page: undefined })} className={cn("rounded-full border px-3.5 py-1.5 text-sm transition", filter === f ? "border-foreground bg-foreground text-background" : "border-border bg-surface text-muted hover:text-foreground")}>
              {t.filters[f]}
            </Link>
          ))}
        </nav>
        <form className="relative sm:w-72" action="/app/media">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={q} placeholder={t.search} className="h-10 w-full rounded-xl border border-border bg-surface ps-9 pe-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20" />
        </form>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={FolderOpen} title={t.empty} description={t.emptyDesc} />
      ) : (
        <>
          <p className="text-sm text-muted">{fmt(t.count, { count: total })}</p>
          <MediaGrid items={items} canDelete={ctx.permissions.includes("media.delete")} t={t} locale={locale} />
          {total > PAGE && (
            <div className="flex justify-center gap-2">
              {page > 1 && <Link href={href({ page: page - 1 })} className="rounded-xl border border-border px-4 py-2 text-sm">‹</Link>}
              <span className="px-3 py-2 text-sm text-muted">{page} / {Math.ceil(total / PAGE)}</span>
              {page * PAGE < total && <Link href={href({ page: page + 1 })} className="rounded-xl border border-border px-4 py-2 text-sm">›</Link>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
