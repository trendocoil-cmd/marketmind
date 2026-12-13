import type { ContentStatus, ContentType } from "@marketmind/db";
import { prisma } from "@marketmind/db";
import { Clapperboard, ImageIcon, Plus, Search } from "lucide-react";
import Link from "next/link";
import { ContentCard } from "@/components/content/content-card";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { listContent } from "@/lib/content-data";
import { requireBusiness } from "@/lib/session";

const FILTERS: Record<string, ContentStatus[] | null> = {
  all: null,
  waiting: ["WAITING_APPROVAL", "CHANGES_REQUESTED"],
  scheduled: ["SCHEDULED", "APPROVED"],
  published: ["PUBLISHED"],
  ideas: ["IDEA"],
  drafts: ["DRAFT", "GENERATING", "RESEARCHING", "REJECTED"],
  failed: ["FAILED"],
};
const PAGE = 24;

export async function ContentListPage({ kind, searchParams }: { kind: "posts" | "reels"; searchParams: Record<string, string | string[] | undefined> }) {
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("content", locale), getDictionary(locale)]);
  const types: ContentType[] = kind === "reels" ? ["REEL"] : ["POST", "CAROUSEL", "STORY"];
  const statusParam = typeof searchParams.status === "string" ? searchParams.status : "";
  const filterKey = Object.keys(FILTERS).find((k) => k === statusParam) ?? (statusParam === "WAITING_APPROVAL" ? "waiting" : "all");
  const q = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Number(searchParams.page) || 1);
  const statuses = FILTERS[filterKey];
  const where = {
    businessId: ctx.business.id,
    type: { in: types },
    status: statuses ? { in: statuses } : { not: "ARCHIVED" as const },
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { topic: { contains: q, mode: "insensitive" as const } }, { currentVersion: { caption: { contains: q, mode: "insensitive" as const } } }] } : {}),
  };
  const [items, total, counts] = await Promise.all([
    listContent(where, { take: PAGE * page, orderBy: [{ updatedAt: "desc" }] }),
    prisma.contentItem.count({ where }),
    prisma.contentItem.groupBy({ by: ["status"], where: { businessId: ctx.business.id, type: { in: types } }, _count: true }),
  ]);
  const countOf = (k: string) => {
    const s = FILTERS[k];
    return counts.filter((c) => (s ? s.includes(c.status) : c.status !== "ARCHIVED")).reduce((a, c) => a + c._count, 0);
  };
  const base = `/app/${kind}`;
  const href = (p: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ status: filterKey === "all" ? undefined : filterKey, q: q || undefined, ...p })) if (v !== undefined && v !== "") sp.set(k, String(v));
    const s = sp.toString();
    return s ? `${base}?${s}` : base;
  };
  const canCreate = ctx.permissions.includes("content.create");
  const Icon = kind === "reels" ? Clapperboard : ImageIcon;

  return (
    <div>
      <PageHeader
        title={kind === "reels" ? t.list.reels : t.list.posts}
        subtitle={kind === "reels" ? t.list.reelsSubtitle : t.list.postsSubtitle}
        actions={canCreate && <Link href={`/app/create?type=${kind === "reels" ? "REEL" : "POST"}`} className={buttonVariants({ variant: "gradient" })}><Plus className="size-4" />{t.list.create}</Link>}
      />
      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
          {Object.keys(FILTERS).map((k) => (
            <Link key={k} href={href({ status: k === "all" ? undefined : k, page: undefined })} scroll={false}
              className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition", filterKey === k ? "border-foreground bg-foreground text-background" : "border-border bg-surface hover:border-brand/40")}>
              {t.list.filters[k as keyof typeof t.list.filters]}
              <span className={cn("text-xs", filterKey === k ? "text-background/70" : "text-muted")}>{countOf(k)}</span>
            </Link>
          ))}
        </div>
        <form className="relative lg:w-72" action={base}>
          {filterKey !== "all" && <input type="hidden" name="status" value={filterKey} />}
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={q} placeholder={t.list.search} className="h-10 w-full rounded-xl border border-border bg-surface ps-9 pe-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-ring" />
        </form>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={Icon} title={t.list.empty} description={t.list.emptyDesc}
          action={canCreate && <Link href={`/app/create?type=${kind === "reels" ? "REEL" : "POST"}`} className={buttonVariants({ variant: "gradient" })}>{t.list.create}</Link>} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((i) => <ContentCard key={i.id} item={i} dict={dict} locale={locale} tz={ctx.business.timezone} />)}
          </div>
          {total > items.length && (
            <div className="mt-8 flex justify-center">
              <Link href={href({ page: page + 1 })} scroll={false} className={buttonVariants({ variant: "secondary" })}>{t.list.loadMore}</Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}
