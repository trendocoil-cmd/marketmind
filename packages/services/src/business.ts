import { AppError } from "@marketmind/core";
import { randomToken } from "@marketmind/core/crypto";
import { prisma, type BrandAssetType, type Locale, type Prisma } from "@marketmind/db";
import { createAgentRun } from "./agents/run";
import { audit } from "./audit";
import { dispatch } from "./jobs/dispatch";
import { occasionsForBusiness } from "./occasions";

/** Business (tenant) lifecycle: onboarding wizard steps, Brand Brain edits, brand assets, campaigns. */

function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "biz"}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5)}`;
}

export interface BusinessInfo {
  name: string;
  industry?: string;
  category?: string;
  description?: string;
  website?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  city?: string;
  country?: string;
  serviceArea?: string;
  languages?: Locale[];
  timezone?: string;
}

export async function createBusiness(userId: string, info: BusinessInfo) {
  const business = await prisma.business.create({
    data: {
      ...info, slug: slugify(info.name), languages: info.languages?.length ? info.languages : ["he"], onboardingStep: 1,
      members: { create: { userId, role: "OWNER" } },
      profile: { create: { contentLanguage: info.languages?.[0] ?? "he" } },
    },
  });
  await audit({ action: "business.created", actorId: userId, businessId: business.id, targetType: "Business", targetId: business.id });
  return business;
}

export async function updateBusinessInfo(businessId: string, info: Partial<BusinessInfo>) {
  return prisma.business.update({ where: { id: businessId }, data: { ...info, ...(info.languages?.length ? {} : { languages: undefined }) } });
}

export async function updateProfile(businessId: string, data: Prisma.BusinessProfileUpdateInput) {
  return prisma.businessProfile.upsert({ where: { businessId }, create: { business: { connect: { id: businessId } }, ...(data as Omit<Prisma.BusinessProfileCreateInput, "business">) }, update: data });
}

export async function setOnboardingStep(businessId: string, step: number) {
  await prisma.business.update({ where: { id: businessId }, data: { onboardingStep: { set: step } } });
}

export async function addBrandAsset(businessId: string, mediaId: string, type: BrandAssetType, label?: string) {
  const media = await prisma.mediaFile.findFirst({ where: { id: mediaId, businessId } });
  if (!media) throw new AppError("NOT_FOUND", "Media not found");
  const asset = await prisma.brandAsset.create({ data: { businessId, mediaId, type, label } });
  if (type === "LOGO") {
    await prisma.business.update({ where: { id: businessId }, data: { logoMediaId: mediaId } });
    // Tagged for good: even after it stops being the logo it is never reused as a post photo / Reel scene.
    if (!media.tags.includes("logo")) await prisma.mediaFile.update({ where: { id: mediaId }, data: { tags: { push: "logo" } } });
  }
  return asset;
}

export async function removeBrandAsset(businessId: string, assetId: string) {
  const a = await prisma.brandAsset.findFirst({ where: { id: assetId, businessId } });
  if (!a) throw new AppError("NOT_FOUND", "Asset not found");
  await prisma.brandAsset.delete({ where: { id: a.id } });
  if (a.type === "LOGO") await prisma.business.update({ where: { id: businessId }, data: { logoMediaId: null } });
}

/** Final onboarding step → the AI team starts working immediately ("Your First AI Marketing Plan"). */
export async function completeOnboarding(businessId: string, userId: string) {
  await prisma.business.update({ where: { id: businessId }, data: { onboardingCompleted: true, onboardingStep: 7 } });
  const run = await createAgentRun(businessId, "MARKETING_STRATEGIST", { kind: "firstPlan" });
  await dispatch("onboarding.firstPlan", { businessId, agentRunId: run.id }, { priority: 1 });
  await audit({ action: "business.onboarded", actorId: userId, businessId });
  return run.id;
}

export async function generateMonthlyPlanNow(businessId: string, month: string) {
  const run = await createAgentRun(businessId, "MARKETING_STRATEGIST", { month });
  await dispatch("strategy.monthly", { businessId, month, agentRunId: run.id });
  return run.id;
}

// ───────────── Campaigns ─────────────

export interface CampaignInput {
  name: string;
  goal?: string;
  offer?: string;
  products?: string[];
  startDate: Date;
  endDate: Date;
  occasionKey?: string;
  posts?: number;
  reels?: number;
  stories?: number;
}

export async function createCampaign(businessId: string, userId: string, input: CampaignInput) {
  if (input.endDate < input.startDate) throw new AppError("VALIDATION", "End date before start date");
  const campaign = await prisma.campaign.create({
    data: { businessId, name: input.name, goal: input.goal, offer: input.offer, products: input.products ?? [], startDate: input.startDate, endDate: input.endDate, occasionKey: input.occasionKey, status: "ACTIVE" },
  });
  // Plan campaign content as ideas spread across the campaign window (generated on demand / by the monthly cycle).
  const total = (input.posts ?? 0) + (input.reels ?? 0) + (input.stories ?? 0);
  const span = Math.max(1, input.endDate.getTime() - input.startDate.getTime());
  const types = [...Array(input.reels ?? 0).fill("REEL"), ...Array(input.posts ?? 0).fill("POST"), ...Array(input.stories ?? 0).fill("STORY")] as ("POST" | "REEL" | "STORY")[];
  for (const [i, type] of types.entries()) {
    const at = new Date(input.startDate.getTime() + Math.round(((i + 0.5) / total) * span));
    await prisma.contentItem.create({
      data: {
        businessId, type, status: "IDEA", origin: "AI", goal: input.offer ? "OFFER" : "PROMOTE_PRODUCT", campaignId: campaign.id, scheduledAt: at,
        title: `${input.name} #${i + 1}`, topic: `${input.name}${input.offer ? ` — ${input.offer}` : ""}${input.goal ? ` (${input.goal})` : ""}`,
        versions: { create: { number: 0, caption: [input.goal, input.offer, (input.products ?? []).join(", ")].filter(Boolean).join(" | "), createdBy: "USER", createdById: userId, changeSummary: "Campaign brief" } },
      },
    });
  }
  await audit({ action: "campaign.created", actorId: userId, businessId, targetType: "Campaign", targetId: campaign.id });
  return campaign;
}

/** Occasions in the next 60 days → campaign suggestions on the Campaigns page and dashboard. */
export async function campaignSuggestions(businessId: string) {
  const b = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, include: { profile: true } });
  const now = new Date();
  const occasions = occasionsForBusiness(now, new Date(now.getTime() + 60 * 86400_000), b, b.profile);
  const existing = await prisma.campaign.findMany({ where: { businessId, occasionKey: { not: null }, endDate: { gte: now } }, select: { occasionKey: true } });
  return occasions.filter((o) => o.commercial && !existing.some((e) => e.occasionKey === o.key));
}
