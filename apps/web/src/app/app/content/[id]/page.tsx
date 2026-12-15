import { prisma } from "@marketmind/db";
import { withUrls } from "@marketmind/services/media";
import { can } from "@marketmind/services/permissions";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { dirOf } from "@/i18n/config";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { ContentDetail, type DetailData } from "./detail";

export const metadata: Metadata = { title: "Content" };

export default async function ContentPage({ params }: PageProps<"/app/content/[id]">) {
  const { id } = await params;
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("content", locale), getDictionary(locale)]);
  const item = await prisma.contentItem.findFirst({
    where: { id, businessId: ctx.business.id },
    include: {
      versions: { orderBy: { number: "desc" }, include: { media: { include: { media: true }, orderBy: { position: "asc" } } } },
      approvals: { orderBy: { createdAt: "asc" }, include: { messages: { orderBy: { createdAt: "asc" } } } },
      publications: { orderBy: { createdAt: "desc" }, take: 3 },
      metrics: { orderBy: { capturedAt: "desc" }, take: 1 },
      reel: true,
      campaign: { select: { id: true, name: true } },
    },
  });
  if (!item) notFound();
  const [conn, logo] = await Promise.all([
    prisma.socialConnection.findFirst({ where: { businessId: ctx.business.id, platform: "INSTAGRAM", status: "CONNECTED" }, select: { username: true, profileImageUrl: true } }),
    ctx.business.logoMediaId ? prisma.mediaFile.findUnique({ where: { id: ctx.business.logoMediaId } }) : null,
  ]);

  const versions = await Promise.all(
    item.versions.map(async (v) => ({
      id: v.id, number: v.number, hook: v.hook, headline: v.headline, caption: v.caption, cta: v.cta, hashtags: v.hashtags, textOverlay: v.textOverlay,
      script: v.script as DetailData["versions"][number]["script"], changeRequest: v.changeRequest, changeSummary: v.changeSummary, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(),
      media: (await withUrls(v.media.map((m) => m.media))).map((m) => ({ id: m.id, kind: m.kind, url: m.url, thumbUrl: m.thumbUrl, fileName: m.fileName })),
    })),
  );
  const logoUrl = logo ? (await withUrls([logo]))[0]!.thumbUrl : null;
  const m = item.metrics[0];
  const data: DetailData = {
    id: item.id, type: item.type, status: item.status, title: item.title ?? item.topic ?? "", topic: item.topic, goal: item.goal, origin: item.origin, lastError: item.lastError,
    scheduledAt: item.scheduledAt?.toISOString() ?? null, publishedAt: item.publishedAt?.toISOString() ?? null, currentVersionId: item.currentVersionId,
    scores: { hook: item.scoreHook, visual: item.scoreVisual, cta: item.scoreCta, brand: item.scoreBrandMatch, potential: item.scorePotential },
    versions,
    // Each new approval round carries the conversation so far (copied with its original timestamps): show every message once.
    chat: item.approvals
      .flatMap((a) => a.messages.map((msg) => ({ id: msg.id, author: msg.author, body: msg.body, channel: msg.channel, createdAt: msg.createdAt.toISOString() })))
      .filter((m, i, all) => all.findIndex((x) => x.author === m.author && x.body === m.body && x.createdAt === m.createdAt) === i),
    publication: item.publications[0] ? { status: item.publications[0].status, permalink: item.publications[0].permalink, lastError: item.publications[0].lastError, attempts: item.publications[0].attempts } : null,
    metrics: m ? { reach: m.reach, views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, saves: m.saves } : null,
    reel: item.reel ? { renderStatus: item.reel.renderStatus, durationSec: item.reel.durationSec, musicSuggestion: item.reel.musicSuggestion } : null,
    campaign: item.campaign,
    account: { name: conn?.username ?? ctx.business.name, avatar: conn?.profileImageUrl ?? logoUrl },
    tz: ctx.business.timezone,
    defaultTime: ctx.business.defaultPostTime,
    can: {
      approve: can(ctx.role, "content.approve", ctx.business),
      edit: ctx.permissions.includes("content.edit"),
      publish: ctx.permissions.includes("content.publish"),
      delete: ctx.permissions.includes("content.delete"),
      create: ctx.permissions.includes("content.create"),
    },
  };
  const Back = dirOf(locale) === "rtl" ? ArrowRight : ArrowLeft;
  return (
    <div className="flex flex-col gap-4">
      <Link href={item.type === "REEL" ? "/app/reels" : "/app/posts"} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-foreground"><Back className="size-4" />{t.detail.back}</Link>
      <ContentDetail data={data} t={t.detail} dict={{ status: dict.status, contentType: dict.contentType, goal: dict.goal, ui: dict.ui }} locale={locale} />
    </div>
  );
}
