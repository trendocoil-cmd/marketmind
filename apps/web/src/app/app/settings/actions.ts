"use server";

import { AppError, PRESENTER_OPTIONS, VOICE_OPTIONS } from "@marketmind/core";
import { prisma, type NotificationType } from "@marketmind/db";
import { audit } from "@marketmind/services/audit";
import { changePassword, deleteAccount, deleteAllSessions, deleteBusinessData, inviteMember } from "@marketmind/services/auth";
import { assertFeature, assertLimitCount } from "@marketmind/services/entitlements";
import { rateLimit } from "@marketmind/services/rate-limit";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { LOCALE_COOKIE } from "@/i18n/config";
import { action, formAction } from "@/lib/action";
import { removePushSubscription, savePushSubscription, sendPush } from "@marketmind/services/push";
import { businessCtx, endSession, requireUser, sessionToken } from "@/lib/session";

const bool = z.literal("on").optional().transform((v) => v === "on");
const ROLES = ["ADMIN", "MARKETING_MANAGER", "VIEWER"] as const;
export type PrefType = Exclude<NotificationType, "TEAM_INVITE" | "SYSTEM">;

export const saveAutomationAction = formAction(
  z.object({
    approvalMode: z.enum(["ALWAYS_REQUIRE", "AUTO_PUBLISH_APPROVED_TEMPLATES"]),
    requireOwnerApproval: bool,
    allowTeamApproval: bool,
    autoGenerateMonthly: bool,
    autoSchedule: bool,
    autoAnalyze: bool,
    autoNextMonthPlan: bool,
    autoNotifyApproval: bool,
    whatsappApprovals: bool,
    defaultPostTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    timezone: z.string().max(60).refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC"),
  }),
  async (d) => {
    const ctx = await businessCtx("settings.manage");
    if (d.whatsappApprovals && !ctx.business.whatsappApprovals) await assertFeature(ctx.business.id, "feature.whatsapp_approval");
    await prisma.business.update({ where: { id: ctx.business.id }, data: d });
    await audit({ action: "business.automation_updated", actorId: ctx.user.id, businessId: ctx.business.id, metadata: d });
    revalidatePath("/app", "layout");
  },
);

/** Only ids from the curated catalog, and only of the matching gender, can be stored. */
const optionId = (list: readonly { id: string; gender: string }[], gender: "female" | "male") =>
  z.string().refine((id) => list.some((o) => o.id === id && o.gender === gender));

export const saveSpeakerAction = formAction(
  z.object({
    speakerGender: z.enum(["female", "male"]),
    voiceFemaleId: optionId(VOICE_OPTIONS, "female"),
    voiceMaleId: optionId(VOICE_OPTIONS, "male"),
    presenterFemaleId: optionId(PRESENTER_OPTIONS, "female"),
    presenterMaleId: optionId(PRESENTER_OPTIONS, "male"),
  }),
  async (d) => {
    const ctx = await businessCtx("brand.edit");
    await prisma.business.update({ where: { id: ctx.business.id }, data: d });
    await audit({ action: "business.speaker_updated", actorId: ctx.user.id, businessId: ctx.business.id, metadata: d });
    revalidatePath("/app/settings/voice");
  },
);

/** Checked boxes arrive as "TYPE:CHANNEL"; everything unchecked is stored as disabled. */
export const saveNotificationPrefsAction = formAction(
  z.object({ on: z.array(z.string().regex(/^[A-Z_]+:(EMAIL|WHATSAPP|PUSH)$/)).max(60).optional(), types: z.string().max(1000) }),
  async (d) => {
    const ctx = await businessCtx();
    const types = d.types.split(",").filter((t) => /^[A-Z_]+$/.test(t)) as NotificationType[];
    const on = new Set(d.on ?? []);
    await prisma.$transaction(
      types.flatMap((type) =>
        (["EMAIL", "WHATSAPP", "PUSH"] as const).map((channel) =>
          prisma.notificationPreference.upsert({
            where: { businessId_userId_type_channel: { businessId: ctx.business.id, userId: ctx.user.id, type, channel } },
            create: { businessId: ctx.business.id, userId: ctx.user.id, type, channel, enabled: on.has(`${type}:${channel}`) },
            update: { enabled: on.has(`${type}:${channel}`) },
          }),
        ),
      ),
    );
    revalidatePath("/app/settings/notifications");
  },
);

export const inviteAction = formAction(z.object({ email: z.string().trim().toLowerCase().email().max(200), role: z.enum(ROLES) }), async ({ email, role }) => {
  const ctx = await businessCtx("team.manage");
  await rateLimit("signup", `invite:${ctx.business.id}`);
  const members = await prisma.teamMember.count({ where: { businessId: ctx.business.id } });
  await assertLimitCount(ctx.business.id, "team_members", members);
  const exists = await prisma.teamMember.findFirst({ where: { businessId: ctx.business.id, user: { email } } });
  if (exists) throw new AppError("CONFLICT", "Already a member");
  await inviteMember(ctx.business.id, ctx.user.id, email, role);
});

export const changeRoleAction = formAction(z.object({ memberId: z.string().max(40), role: z.enum(ROLES) }), async ({ memberId, role }) => {
  const ctx = await businessCtx("team.manage");
  const m = await prisma.teamMember.findFirst({ where: { id: memberId, businessId: ctx.business.id } });
  if (!m || m.role === "OWNER" || m.userId === ctx.user.id) throw new AppError("FORBIDDEN", "Cannot change this member");
  await prisma.teamMember.update({ where: { id: m.id }, data: { role } });
  await audit({ action: "team.role_changed", actorId: ctx.user.id, businessId: ctx.business.id, targetType: "TeamMember", targetId: m.id, metadata: { from: m.role, to: role } });
  revalidatePath("/app/settings/team");
});

export const removeMemberAction = formAction(z.object({ memberId: z.string().max(40) }), async ({ memberId }) => {
  const ctx = await businessCtx("team.manage");
  const m = await prisma.teamMember.findFirst({ where: { id: memberId, businessId: ctx.business.id } });
  if (!m || m.role === "OWNER" || m.userId === ctx.user.id) throw new AppError("FORBIDDEN", "Cannot remove this member");
  await prisma.teamMember.delete({ where: { id: m.id } });
  // Their sessions pointing at this business fall back to another membership automatically.
  await audit({ action: "team.removed", actorId: ctx.user.id, businessId: ctx.business.id, targetType: "User", targetId: m.userId });
  revalidatePath("/app/settings/team");
});

export const updateAccountAction = formAction(
  z.object({
    name: z.string().trim().min(1).max(100),
    phone: z.string().trim().regex(/^\+?[\d\s-]{7,20}$/).optional(),
    locale: z.enum(["he", "en", "ar"]),
  }),
  async (d) => {
    const s = await requireUser();
    await prisma.user.update({ where: { id: s.user.id }, data: { name: d.name, phone: d.phone?.replace(/[\s-]/g, "") ?? null, locale: d.locale } });
    (await cookies()).set(LOCALE_COOKIE, d.locale, { path: "/", maxAge: 31536000, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    revalidatePath("/", "layout");
  },
);

export const changePasswordAction = formAction(z.object({ current: z.string().max(200).optional(), next: z.string().min(8).max(200) }), async (d) => {
  const s = await requireUser();
  await rateLimit("login", `pwchange:${s.user.id}`);
  const token = await sessionToken();
  if (!token) throw new AppError("UNAUTHENTICATED");
  await changePassword(s.user.id, d.current ?? "", d.next, token);
});

export const signOutOthersAction = formAction(z.object({}), async () => {
  const s = await requireUser();
  const token = await sessionToken();
  if (!token) throw new AppError("UNAUTHENTICATED");
  await deleteAllSessions(s.user.id, token);
  await audit({ action: "user.sessions_revoked", actorId: s.user.id });
  revalidatePath("/app/settings/account");
});

export const deleteBusinessAction = formAction(z.object({ confirm: z.string().max(200) }), async ({ confirm }) => {
  const ctx = await businessCtx("business.delete");
  if (confirm.trim() !== ctx.business.name.trim()) throw new AppError("VALIDATION", "Confirmation mismatch", { userMessageKey: "errors.CONFIRM_MISMATCH" });
  await rateLimit("passwordReset", `delete:${ctx.user.id}`);
  await deleteBusinessData(ctx.business.id, ctx.user.id);
  await prisma.session.update({ where: { id: ctx.session.id }, data: { activeBusinessId: null } });
  redirect("/app");
});

export const deleteAccountAction = formAction(z.object({ confirm: z.string().max(20) }), async ({ confirm }) => {
  const s = await requireUser();
  if (confirm.trim() !== "DELETE") throw new AppError("VALIDATION", "Confirmation mismatch", { userMessageKey: "errors.CONFIRM_MISMATCH" });
  await rateLimit("passwordReset", `delete:${s.user.id}`);
  await deleteAccount(s.user.id);
  await endSession();
  redirect("/?deleted=1");
});

// ── Phone / computer notifications (installed app) ──
const pushSub = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) });

export const savePushAction = action(z.object({ sub: pushSub, ua: z.string().max(300).optional() }), async ({ sub, ua }) => {
  const s = await requireUser();
  await rateLimit("api", `push:${s.user.id}`);
  await savePushSubscription(s.user.id, sub, ua);
});

export const removePushAction = action(z.object({ endpoint: z.string().url().max(1000) }), async ({ endpoint }) => {
  const s = await requireUser();
  await removePushSubscription(s.user.id, endpoint);
});

export const testPushAction = action(z.object({ title: z.string().max(120), body: z.string().max(300) }), async ({ title, body }) => {
  const s = await requireUser();
  await rateLimit("api", `pushtest:${s.user.id}`);
  const sent = await sendPush(s.user.id, { title, body, url: "/app", tag: "test" });
  if (!sent) throw new AppError("NOT_FOUND", "No device");
});
