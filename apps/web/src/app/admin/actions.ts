"use server";

import { AppError, LIMIT_KEYS } from "@marketmind/core";
import { encrypt } from "@marketmind/core/crypto";
import { prisma, type AIProviderKind, type Prisma } from "@marketmind/db";
import { audit } from "@marketmind/services/audit";
import { deleteAllSessions } from "@marketmind/services/auth";
import { adminSetSubscription } from "@marketmind/services/billing";
import { grantCredits } from "@marketmind/services/entitlements";
import { setInstagramAssisted } from "@marketmind/services/social/assisted";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formAction } from "@/lib/action";
import { adminCtx } from "@/lib/session";

/**
 * Platform-admin mutations. SUPPORT staff can handle tickets/errors and look around;
 * anything touching money, providers, roles or account state requires SUPER_ADMIN.
 */
const id = z.string().min(1).max(40);
const bool = z.literal("on").optional().transform((v) => v === "on");
const shekels = z.coerce.number().min(0).max(1_000_000).transform((v) => Math.round(v * 100));
const i18n = z.object({ he: z.string().trim().max(2000), en: z.string().trim().max(2000).optional(), ar: z.string().trim().max(2000).optional() });

async function done(actorId: string, action: string, meta: Record<string, unknown>, path: string) {
  await audit({ action: `admin.${action}`, actorId, metadata: meta as Prisma.InputJsonValue });
  revalidatePath(path);
}

// ───── Businesses & users ─────

export const suspendBusinessAction = formAction(z.object({ businessId: id, suspend: z.enum(["1", "0"]) }), async ({ businessId, suspend }) => {
  const a = await adminCtx({ superOnly: true });
  await prisma.business.update({ where: { id: businessId }, data: { suspendedAt: suspend === "1" ? new Date() : null } });
  await done(a.user.id, suspend === "1" ? "business_suspended" : "business_unsuspended", { businessId }, "/admin/businesses");
});

export const grantPlanAction = formAction(z.object({ businessId: id, planKey: z.string().max(40), months: z.coerce.number().int().min(1).max(36) }), async (d) => {
  const a = await adminCtx({ superOnly: true });
  await adminSetSubscription(a.user.id, d.businessId, d.planKey, d.months);
  revalidatePath("/admin/businesses");
});

export const grantCreditsAction = formAction(z.object({ businessId: id, type: z.enum(["GENERATION", "IMAGE", "VIDEO"]), amount: z.coerce.number().int().min(1).max(100_000) }), async (d) => {
  const a = await adminCtx({ superOnly: true });
  await grantCredits(d.businessId, d.type, d.amount, "ADMIN_GRANT", `Granted by admin ${a.user.email}`);
  await done(a.user.id, "credits_granted", d, "/admin/businesses");
});

export const setUserStatusAction = formAction(z.object({ userId: id, status: z.enum(["ACTIVE", "SUSPENDED"]) }), async ({ userId, status }) => {
  const a = await adminCtx({ superOnly: true });
  if (userId === a.user.id) throw new AppError("FORBIDDEN", "Cannot change your own status");
  await prisma.user.update({ where: { id: userId }, data: { status } });
  if (status === "SUSPENDED") await deleteAllSessions(userId);
  await done(a.user.id, `user_${status.toLowerCase()}`, { userId }, "/admin/users");
});

export const setUserRoleAction = formAction(z.object({ userId: id, role: z.enum(["USER", "SUPPORT", "SUPER_ADMIN"]) }), async ({ userId, role }) => {
  const a = await adminCtx({ superOnly: true });
  if (userId === a.user.id) throw new AppError("FORBIDDEN", "Cannot change your own role");
  await prisma.user.update({ where: { id: userId }, data: { systemRole: role } });
  await done(a.user.id, "user_role_changed", { userId, role }, "/admin/users");
});

// ───── Plans, trial, credit packs ─────

export const updatePlanAction = formAction(
  z.object({
    planId: id,
    nameHe: z.string().trim().min(1).max(60),
    monthlyPrice: shekels,
    yearlyPrice: z.union([z.literal("").transform(() => null), shekels]).optional(),
    isActive: bool,
    isPublic: bool,
    isPopular: bool,
    generationCredits: z.coerce.number().int().min(0).max(1_000_000),
    imageCredits: z.coerce.number().int().min(0).max(1_000_000),
    videoCredits: z.coerce.number().int().min(0).max(1_000_000),
    limits: z.record(z.string(), z.coerce.number().int().min(-1).max(1_000_000)).optional(),
  }),
  async (d) => {
    const a = await adminCtx({ superOnly: true });
    const plan = await prisma.plan.findUniqueOrThrow({ where: { id: d.planId } });
    // Existing subscribers keep their locked price; new prices apply to new checkouts and renewals of new subs.
    await prisma.plan.update({
      where: { id: d.planId },
      data: {
        nameI18n: { ...((plan.nameI18n as Record<string, string>) ?? {}), he: d.nameHe },
        monthlyPrice: d.monthlyPrice, yearlyPrice: d.yearlyPrice ?? null, isActive: d.isActive, isPublic: d.isPublic, isPopular: d.isPopular,
        generationCredits: d.generationCredits, imageCredits: d.imageCredits, videoCredits: d.videoCredits,
      },
    });
    for (const [key, value] of Object.entries(d.limits ?? {})) {
      if (!(LIMIT_KEYS as readonly string[]).includes(key)) continue;
      await prisma.planLimit.upsert({ where: { planId_key: { planId: d.planId, key } }, create: { planId: d.planId, key, value }, update: { value } });
    }
    await done(a.user.id, "plan_updated", { plan: plan.key, monthlyPrice: d.monthlyPrice, yearlyPrice: d.yearlyPrice }, "/admin/plans");
  },
);

export const updateTrialAction = formAction(
  z.object({ mode: z.enum(["days", "none"]), days: z.coerce.number().int().min(0).max(90), freePosts: z.coerce.number().int().min(0).max(50), freeReels: z.coerce.number().int().min(0).max(50), requireCard: bool }),
  async (d) => {
    const a = await adminCtx({ superOnly: true });
    await prisma.appSetting.upsert({ where: { key: "trial" }, create: { key: "trial", value: d }, update: { value: d } });
    await done(a.user.id, "trial_updated", d, "/admin/plans");
  },
);

export const updatePackAction = formAction(z.object({ packId: id, price: shekels, amount: z.coerce.number().int().min(1).max(1_000_000), isActive: bool }), async (d) => {
  const a = await adminCtx({ superOnly: true });
  await prisma.creditPack.update({ where: { id: d.packId }, data: { price: d.price, amount: d.amount, isActive: d.isActive } });
  await done(a.user.id, "credit_pack_updated", d, "/admin/plans");
});

// ───── AI providers ─────

const KINDS = ["TEXT", "IMAGE", "VIDEO", "VOICE", "PRESENTER"] as const;

export const saveProviderAction = formAction(
  z.object({
    providerId: id.optional(),
    kind: z.enum(KINDS),
    key: z.string().regex(/^[a-z0-9-]{2,40}$/),
    name: z.string().trim().min(1).max(80),
    model: z.string().trim().max(120).optional(),
    priority: z.coerce.number().int().min(0).max(1000),
    isEnabled: bool,
    apiKey: z.string().trim().max(500).optional(),
    clearKey: bool,
    costUsd: z.coerce.number().min(0).max(1000).default(0),
    costUnit: z.string().regex(/^[a-z0-9_]{1,20}$/).default("request"),
  }),
  async (d) => {
    const a = await adminCtx({ superOnly: true });
    const data = {
      name: d.name, model: d.model || null, priority: d.priority, isEnabled: d.isEnabled, costUnit: d.costUnit,
      costPerUnit: Math.round(d.costUsd * 10_000), // stored in 1/10,000 USD
      ...(d.clearKey ? { apiKeyEncrypted: null } : d.apiKey ? { apiKeyEncrypted: encrypt(d.apiKey) } : {}),
    };
    if (d.providerId) await prisma.aIProvider.update({ where: { id: d.providerId }, data });
    else await prisma.aIProvider.upsert({ where: { kind_key: { kind: d.kind as AIProviderKind, key: d.key } }, create: { kind: d.kind, key: d.key, ...data }, update: data });
    // The key itself is never logged.
    await done(a.user.id, "provider_saved", { kind: d.kind, key: d.key, enabled: d.isEnabled, priority: d.priority, keyChanged: !!d.apiKey || d.clearKey }, "/admin/providers");
  },
);

// ───── Testimonials & FAQ ─────

export const saveTestimonialAction = formAction(
  z.object({ id: id.optional(), businessName: z.string().trim().min(1).max(100), ownerName: z.string().trim().min(1).max(100), review: i18n, result: i18n.partial().optional(), rating: z.coerce.number().int().min(1).max(5), sortOrder: z.coerce.number().int().min(0).max(1000).default(0), isPublished: bool }),
  async ({ id: tid, ...d }) => {
    const a = await adminCtx({ superOnly: true });
    if (tid) await prisma.testimonial.update({ where: { id: tid }, data: d });
    else await prisma.testimonial.create({ data: d });
    await done(a.user.id, "testimonial_saved", { businessName: d.businessName }, "/admin/content");
    revalidatePath("/");
  },
);

export const saveFaqAction = formAction(
  z.object({ id: id.optional(), question: i18n, answer: i18n, category: z.string().trim().max(40).default("general"), sortOrder: z.coerce.number().int().min(0).max(1000).default(0), isPublished: bool }),
  async ({ id: fid, ...d }) => {
    const a = await adminCtx({ superOnly: true });
    if (fid) await prisma.faqItem.update({ where: { id: fid }, data: d });
    else await prisma.faqItem.create({ data: d });
    await done(a.user.id, "faq_saved", {}, "/admin/content");
    revalidatePath("/");
  },
);

export const deleteContentAction = formAction(z.object({ kind: z.enum(["testimonial", "faq"]), id }), async ({ kind, id: rid }) => {
  const a = await adminCtx({ superOnly: true });
  if (kind === "testimonial") await prisma.testimonial.delete({ where: { id: rid } });
  else await prisma.faqItem.delete({ where: { id: rid } });
  await done(a.user.id, `${kind}_deleted`, { id: rid }, "/admin/content");
});

// ───── Support & errors (SUPPORT role allowed) ─────

export const setTicketStatusAction = formAction(z.object({ ticketId: id, status: z.enum(["open", "pending", "closed"]) }), async ({ ticketId, status }) => {
  const a = await adminCtx();
  await prisma.supportTicket.update({ where: { id: ticketId }, data: { status } });
  await done(a.user.id, "ticket_status", { ticketId, status }, "/admin/support");
});

/** Assisted Instagram connection on/off (off once Meta approves the app and anyone can log in). */
export const setInstagramModeAction = formAction(z.object({ assisted: z.enum(["1", "0"]) }), async ({ assisted }) => {
  const a = await adminCtx({ superOnly: true });
  await setInstagramAssisted(assisted === "1");
  await done(a.user.id, "instagram_mode", { assisted }, "/admin/support");
});

export const resolveErrorAction = formAction(z.object({ errorId: id.optional(), all: z.literal("1").optional() }), async ({ errorId, all }) => {
  const a = await adminCtx();
  if (all) await prisma.systemError.updateMany({ where: { resolved: false }, data: { resolved: true } });
  else if (errorId) await prisma.systemError.update({ where: { id: errorId }, data: { resolved: true } });
  await done(a.user.id, "errors_resolved", { errorId: errorId ?? "all" }, "/admin/errors");
});
