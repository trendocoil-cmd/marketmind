"use server";

import { AppError } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { resendVerification } from "@marketmind/services/auth";
import { rateLimit } from "@marketmind/services/rate-limit";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { action } from "@/lib/action";
import { NEW_BUSINESS, getMembership, getSession } from "@/lib/session";

export const switchBusiness = action(z.object({ businessId: z.string().max(40) }), async ({ businessId }) => {
  const m = await getMembership();
  if (!m) throw new AppError("UNAUTHENTICATED");
  if (!m.memberships.some((x) => x.businessId === businessId)) throw new AppError("FORBIDDEN");
  await prisma.session.update({ where: { id: m.session.id }, data: { activeBusinessId: businessId } });
  redirect("/app");
});

export const markNotificationsRead = action(z.object({ id: z.string().max(40).optional() }), async ({ id }) => {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED");
  await prisma.notification.updateMany({ where: { userId: s.userId, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  revalidatePath("/app", "layout");
});

export const resendVerificationEmail = action(z.object({}), async () => {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED");
  await rateLimit("passwordReset", `verify:${s.userId}`);
  await resendVerification(s.userId);
});

export async function startNewBusiness() {
  // A user can own several businesses (agency later): clear the active one and run onboarding again.
  const m = await getMembership();
  if (!m) redirect("/login");
  await prisma.session.update({ where: { id: m.session.id }, data: { activeBusinessId: NEW_BUSINESS } });
  redirect("/onboarding");
}

export async function cancelNewBusiness() {
  const m = await getMembership();
  if (!m) redirect("/login");
  const first = m.memberships[0];
  await prisma.session.update({ where: { id: m.session.id }, data: { activeBusinessId: first?.businessId ?? null } });
  redirect(first ? "/app" : "/onboarding");
}
