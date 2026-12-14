"use server";

import { cookies } from "next/headers";
import { AppError } from "@marketmind/core";
import { acceptInvite, logIn, requestPasswordReset, resetPassword, signUp } from "@marketmind/services/auth";
import { rateLimit, resetRateLimit } from "@marketmind/services/rate-limit";
import { prisma } from "@marketmind/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getLocale } from "@/i18n/server";
import { formAction, run } from "@/lib/action";
import { clientIp } from "@/lib/request";
import { endSession, getSession, startSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";

const email = z.string().trim().toLowerCase().email().max(200);

export const loginAction = formAction(
  z.object({ email, password: z.string().min(1).max(200), next: z.string().optional() }),
  async ({ email, password, next }) => {
    const ip = await clientIp();
    await rateLimit("login", `${ip}:${email}`);
    const user = await logIn(email, password);
    resetRateLimit("login", `${ip}:${email}`);
    await startSession(user.id);
    redirect(safeNext(next) ?? (user.systemRole === "SUPER_ADMIN" && !(await prisma.teamMember.count({ where: { userId: user.id } })) ? "/admin" : "/app"));
  },
);

export const signupAction = formAction(
  z.object({ name: z.string().trim().min(2).max(100), email, password: z.string().min(8).max(200), next: z.string().optional(), plan: z.string().max(20).optional(), ref: z.string().max(20).optional() }),
  async ({ name, email, password, next, plan, ref }) => {
    const ip = await clientIp();
    await rateLimit("signup", ip);
    const user = await signUp({ name, email, password, locale: await getLocale(), referralCode: ref, ip });
    await startSession(user.id);
    if (plan && /^[a-z0-9_-]{1,20}$/.test(plan)) (await cookies()).set("mm_plan", plan, { path: "/onboarding", maxAge: 86400, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    redirect(safeNext(next) ?? `/onboarding${plan ? `?plan=${encodeURIComponent(plan)}` : ""}`);
  },
);

export const forgotPasswordAction = formAction(z.object({ email }), async ({ email }) => {
  await rateLimit("passwordReset", `${await clientIp()}:${email}`);
  await requestPasswordReset(email);
});

export const resetPasswordAction = formAction(z.object({ token: z.string().min(10).max(200), password: z.string().min(8).max(200) }), async ({ token, password }) => {
  await rateLimit("passwordReset", await clientIp());
  await resetPassword(token, password);
  redirect("/login?reset=1");
});

export async function logoutAction() {
  await endSession();
  redirect("/");
}

export async function acceptInviteAction(token: string) {
  const res = await run(async () => {
    const s = await getSession();
    if (!s) throw new AppError("UNAUTHENTICATED");
    const businessId = await acceptInvite(token, s.userId);
    await prisma.session.update({ where: { id: s.id }, data: { activeBusinessId: businessId } });
  });
  if (res.ok) redirect("/app");
  return res;
}
