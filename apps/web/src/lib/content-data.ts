import "server-only";
import { prisma, type Prisma } from "@marketmind/db";
import { thumbUrl } from "@marketmind/services/media";

const include = {
  currentVersion: { include: { media: { include: { media: true }, orderBy: { position: "asc" as const } } } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.ContentItemInclude;

export type ContentCardData = {
  id: string;
  type: "POST" | "CAROUSEL" | "REEL" | "STORY";
  status: string;
  title: string;
  caption: string | null;
  goal: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  thumb: string | null;
  isVideo: boolean;
  scorePotential: number | null;
  campaign: string | null;
  origin: string;
};

/** Content items with a signed thumbnail URL for cards, lists and the calendar. */
export async function listContent(where: Prisma.ContentItemWhereInput, opts: { take?: number; skip?: number; orderBy?: Prisma.ContentItemOrderByWithRelationInput[] } = {}): Promise<ContentCardData[]> {
  const rows = await prisma.contentItem.findMany({ where, include, take: opts.take ?? 50, skip: opts.skip, orderBy: opts.orderBy ?? [{ scheduledAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] });
  return Promise.all(rows.map(toCard));
}

async function toCard(r: Prisma.ContentItemGetPayload<{ include: typeof include }>): Promise<ContentCardData> {
  const media = r.currentVersion?.media[0]?.media;
  return {
    id: r.id,
    type: r.type,
    status: r.status,
    title: r.title ?? r.currentVersion?.headline ?? r.topic ?? "",
    caption: r.currentVersion?.caption ?? null,
    goal: r.goal,
    scheduledAt: r.scheduledAt?.toISOString() ?? null,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    thumb: media ? await thumbUrl(media).catch(() => null) : null,
    isVideo: media?.kind === "VIDEO",
    scorePotential: r.scorePotential,
    campaign: r.campaign?.name ?? null,
    origin: r.origin,
  };
}
