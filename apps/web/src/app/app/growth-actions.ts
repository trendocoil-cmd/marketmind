"use server";

import { assertMonth, generateMonthlyReport } from "@marketmind/services/analytics";
import { buyCreditPack, cancelSubscription, changePlan, resumeSubscription, startCheckout } from "@marketmind/services/billing";
import { getActiveSubscription } from "@marketmind/services/entitlements";
import { deleteMedia } from "@marketmind/services/media";
import { rateLimit } from "@marketmind/services/rate-limit";
import { disconnect } from "@marketmind/services/social/connections";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { action } from "@/lib/action";
import { businessCtx } from "@/lib/session";

const id = z.string().min(1).max(40);
const key = z.string().regex(/^[a-z0-9_-]{1,40}$/);

export const deleteMediaAction = action(z.object({ id }), async ({ id }) => {
  const ctx = await businessCtx("media.delete");
  await deleteMedia(ctx.business.id, id);
  revalidatePath("/app/media");
  return null;
});

export const disconnectSocialAction = action(z.object({ id }), async ({ id }) => {
  const ctx = await businessCtx("social.manage");
  await disconnect(ctx.business.id, id, ctx.user.id);
  revalidatePath("/app", "layout");
  return null;
});

export const generateReportAction = action(z.object({ month: z.string() }), async ({ month }) => {
  assertMonth(month);
  const ctx = await businessCtx("content.create");
  await rateLimit("aiGenerate", ctx.business.id);
  const r = await generateMonthlyReport(ctx.business.id, month);
  revalidatePath("/app/analytics");
  return { month: r.month };
});

/** Returns a hosted-checkout URL to redirect to, or `scheduled` for downgrades applied at renewal. */
export const changePlanAction = action(z.object({ planKey: key, interval: z.enum(["MONTH", "YEAR"]).default("MONTH") }), async ({ planKey, interval }) => {
  const ctx = await businessCtx("billing.manage");
  await rateLimit("api", ctx.user.id);
  const live = await getActiveSubscription(ctx.business.id);
  const res = live ? await changePlan(ctx.business.id, ctx.user.id, planKey) : { checkoutUrl: await startCheckout(ctx.business.id, ctx.user.id, planKey, interval) };
  revalidatePath("/app", "layout");
  return res;
});

export const cancelSubscriptionAction = action(z.object({ reason: z.string().trim().max(500).optional() }), async ({ reason }) => {
  const ctx = await businessCtx("billing.manage");
  await cancelSubscription(ctx.business.id, ctx.user.id, reason);
  revalidatePath("/app", "layout");
  return null;
});

export const resumeSubscriptionAction = action(z.object({}), async () => {
  const ctx = await businessCtx("billing.manage");
  await resumeSubscription(ctx.business.id, ctx.user.id);
  revalidatePath("/app", "layout");
  return null;
});

export const buyCreditsAction = action(z.object({ packKey: key }), async ({ packKey }) => {
  const ctx = await businessCtx("billing.manage");
  await rateLimit("api", ctx.user.id);
  const url = await buyCreditPack(ctx.business.id, ctx.user.id, packKey);
  revalidatePath("/app/billing");
  return { checkoutUrl: url };
});
