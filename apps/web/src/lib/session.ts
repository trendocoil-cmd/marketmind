import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { AppError } from "@marketmind/core";
import { prisma, type TeamRole } from "@marketmind/db";
import { createSession, deleteSession, validateSession } from "@marketmind/services/auth";
import { assertCan, permissionsFor, type Permission } from "@marketmind/services/permissions";
import { clientIp, userAgent } from "./request";

export const SESSION_COOKIE = "mm_session";
export const NEW_BUSINESS = "__new__";

export async function startSession(userId: string) {
  const { token, expiresAt } = await createSession(userId, { ip: await clientIp(), userAgent: await userAgent() });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token);
  jar.delete(SESSION_COOKIE);
}

export async function sessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/** Current session + user (null when signed out). Cached per request. */
export const getSession = cache(async () => {
  const token = await sessionToken();
  if (!token) return null;
  return validateSession(token);
});

export type SessionWithUser = NonNullable<Awaited<ReturnType<typeof getSession>>>;

export async function requireUser(): Promise<SessionWithUser> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export const isPlatformAdmin = (role: string) => role === "SUPER_ADMIN" || role === "SUPPORT";

export async function requireAdmin(opts: { superOnly?: boolean } = {}): Promise<SessionWithUser> {
  const s = await requireUser();
  const ok = opts.superOnly ? s.user.systemRole === "SUPER_ADMIN" : isPlatformAdmin(s.user.systemRole);
  if (!ok) redirect("/app");
  return s;
}

/**
 * The active business of the signed-in user, with their role. Picks the session's active business
 * if the user is still a member, otherwise their first membership.
 */
export const getMembership = cache(async () => {
  const s = await getSession();
  if (!s) return null;
  const memberships = await prisma.teamMember.findMany({
    where: { userId: s.userId, business: { deletedAt: null } },
    include: { business: true },
    orderBy: { createdAt: "asc" },
  });
  // "__new__" = the user is onboarding an additional business.
  if (!memberships.length || s.activeBusinessId === NEW_BUSINESS) return { session: s, user: s.user, memberships, member: null, business: null, role: null as TeamRole | null };
  const member = memberships.find((m) => m.businessId === s.activeBusinessId) ?? memberships[0]!;
  return { session: s, user: s.user, memberships, member, business: member.business, role: member.role as TeamRole };
});

export type Ctx = {
  session: SessionWithUser;
  user: SessionWithUser["user"];
  business: NonNullable<NonNullable<Awaited<ReturnType<typeof getMembership>>>["business"]>;
  role: TeamRole;
  memberships: NonNullable<Awaited<ReturnType<typeof getMembership>>>["memberships"];
  permissions: Permission[];
  actor: { userId: string; role: TeamRole; businessId: string; ip?: string };
};

/** For pages under /app: signed in + has a business (else → onboarding). */
export async function requireBusiness(opts: { allowOnboarding?: boolean } = {}): Promise<Ctx> {
  const m = await getMembership();
  if (!m) redirect("/login");
  if (!m.business || !m.role) redirect("/onboarding");
  if (!opts.allowOnboarding && !m.business.onboardingCompleted) redirect("/onboarding");
  return {
    session: m.session,
    user: m.user,
    business: m.business,
    role: m.role,
    memberships: m.memberships,
    permissions: permissionsFor(m.role),
    actor: { userId: m.user.id, role: m.role, businessId: m.business.id },
  };
}

/** For server actions / route handlers: throws instead of redirecting. */
export async function businessCtx(permission?: Permission): Promise<Ctx> {
  const m = await getMembership();
  if (!m) throw new AppError("UNAUTHENTICATED");
  if (!m.business || !m.role) throw new AppError("FORBIDDEN", "No business");
  if (m.business.suspendedAt) throw new AppError("FORBIDDEN", "Business suspended");
  if (permission) assertCan(m.role, permission, m.business);
  return {
    session: m.session,
    user: m.user,
    business: m.business,
    role: m.role,
    memberships: m.memberships,
    permissions: permissionsFor(m.role),
    actor: { userId: m.user.id, role: m.role, businessId: m.business.id, ip: await clientIp() },
  };
}

export async function adminCtx(opts: { superOnly?: boolean } = {}) {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED");
  const ok = opts.superOnly ? s.user.systemRole === "SUPER_ADMIN" : isPlatformAdmin(s.user.systemRole);
  if (!ok) throw new AppError("FORBIDDEN");
  return { session: s, user: s.user, ip: await clientIp() };
}
