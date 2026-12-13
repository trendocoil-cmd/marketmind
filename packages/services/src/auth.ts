import { hash, verify } from "@node-rs/argon2";
import { AppError, brand } from "@marketmind/core";
import { randomToken, sha256 } from "@marketmind/core/crypto";
import { prisma, type Locale, type TeamRole, type TokenPurpose, type User } from "@marketmind/db";
import { audit } from "./audit";
import { sendTransactionalEmail } from "./notifications";
import { safeStorage } from "./storage";

/**
 * Authentication primitives: argon2id password hashing, opaque DB-backed sessions (only the SHA-256 of the
 * token is stored), single-use hashed tokens for email verification / password reset / team invites.
 */

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const; // OWASP argon2id baseline
const SESSION_DAYS = 30;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON);
}

export async function verifyPassword(hashStr: string, password: string): Promise<boolean> {
  try {
    return await verify(hashStr, password);
  } catch {
    return false;
  }
}

// Dummy hash so a login for an unknown email costs the same time as a real one (no user enumeration by timing).
let dummyHash: string | null = null;
async function burnTime(password: string) {
  dummyHash ??= await hashPassword("dummy-password-for-timing");
  await verifyPassword(dummyHash, password);
}

export function validatePasswordStrength(password: string): void {
  if (password.length < 8 || password.length > 128 || !/[A-Za-z֐-׿؀-ۿ]/.test(password) || !/\d/.test(password)) {
    throw new AppError("VALIDATION", "Weak password", { userMessageKey: "auth.weakPassword" });
  }
}

const normalizeEmail = (e: string) => e.trim().toLowerCase();

// ───────────── Sessions ─────────────

export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null } = {}) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const membership = await prisma.teamMember.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
  await prisma.session.create({ data: { id: sha256(token), userId, expiresAt, ipAddress: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null, activeBusinessId: membership?.businessId } });
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  return { token, expiresAt };
}

export async function validateSession(token: string) {
  if (!token || token.length > 100) return null;
  const session = await prisma.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!session) return null;
  if (session.expiresAt < new Date() || session.user.status !== "ACTIVE") {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  // Sliding expiration: extend when less than half the lifetime is left.
  if (session.expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * 86400_000) {
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
    await prisma.session.update({ where: { id: session.id }, data: { expiresAt } });
    session.expiresAt = expiresAt;
  }
  return session;
}

export async function deleteSession(token: string) {
  await prisma.session.deleteMany({ where: { id: sha256(token) } });
}

export async function deleteAllSessions(userId: string, exceptToken?: string) {
  await prisma.session.deleteMany({ where: { userId, ...(exceptToken ? { id: { not: sha256(exceptToken) } } : {}) } });
}

// ───────────── Tokens ─────────────

const TOKEN_TTL: Record<TokenPurpose, number> = { EMAIL_VERIFICATION: 48 * 3600_000, PASSWORD_RESET: 3600_000, TEAM_INVITE: 7 * 86400_000 };

export async function createToken(purpose: TokenPurpose, email: string, extra: { userId?: string; businessId?: string; role?: TeamRole } = {}) {
  const raw = randomToken(32);
  await prisma.verificationToken.create({ data: { purpose, email: normalizeEmail(email), tokenHash: sha256(raw), userId: extra.userId, businessId: extra.businessId, role: extra.role, expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]) } });
  return raw;
}

export async function consumeToken(raw: string, purpose: TokenPurpose) {
  const t = await prisma.verificationToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!t || t.purpose !== purpose || t.usedAt || t.expiresAt < new Date()) throw new AppError("VALIDATION", "Invalid or expired link", { userMessageKey: "auth.invalidLink" });
  await prisma.verificationToken.update({ where: { id: t.id }, data: { usedAt: new Date() } });
  return t;
}

export async function peekToken(raw: string, purpose: TokenPurpose) {
  const t = await prisma.verificationToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!t || t.purpose !== purpose || t.usedAt || t.expiresAt < new Date()) return null;
  return t;
}

// ───────────── Accounts ─────────────

const AUTH_EMAILS = {
  verify: {
    title: { he: "אימות כתובת המייל", en: "Verify your email", ar: "تأكيد البريد الإلكتروني" },
    body: { he: "ברוכים הבאים! לחצו לאימות כתובת המייל שלכם.", en: "Welcome! Click to verify your email address.", ar: "أهلًا بك! اضغط لتأكيد بريدك الإلكتروني." },
    cta: { he: "אימות מייל", en: "Verify email", ar: "تأكيد البريد" },
  },
  reset: {
    title: { he: "איפוס סיסמה", en: "Reset your password", ar: "إعادة تعيين كلمة المرور" },
    body: { he: "ביקשתם לאפס סיסמה. הקישור תקף לשעה. אם לא ביקשתם — אפשר להתעלם.", en: "You asked to reset your password. The link is valid for one hour. If it wasn't you, ignore this email.", ar: "طلبت إعادة تعيين كلمة المرور. الرابط صالح لساعة. إن لم تكن أنت فتجاهل الرسالة." },
    cta: { he: "בחירת סיסמה חדשה", en: "Choose a new password", ar: "اختيار كلمة مرور جديدة" },
  },
} satisfies Record<string, Record<string, Record<Locale, string>>>;

function newReferralCode() {
  return randomToken(6).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
}

export async function signUp(input: { email: string; password: string; name: string; locale: Locale; referralCode?: string; ip?: string | null }): Promise<User> {
  const email = normalizeEmail(input.email);
  validatePasswordStrength(input.password);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError("CONFLICT", "Email already registered", { userMessageKey: "auth.emailTaken" });
  const referrer = input.referralCode ? await prisma.user.findUnique({ where: { referralCode: input.referralCode.toUpperCase() } }) : null;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(input.password), name: input.name.trim().slice(0, 100), locale: input.locale, referralCode: newReferralCode(), referredById: referrer?.id },
  });
  const raw = await createToken("EMAIL_VERIFICATION", email, { userId: user.id });
  const e = AUTH_EMAILS.verify;
  await sendTransactionalEmail(email, input.locale, e.title[input.locale], e.body[input.locale], e.cta[input.locale], `${brand.appUrl}/verify-email?token=${raw}`).catch(() => undefined);
  await audit({ action: "user.signup", actorId: user.id, metadata: { method: "password", referred: Boolean(referrer) }, ipAddress: input.ip });
  return user;
}

export async function logIn(emailInput: string, password: string): Promise<User> {
  const email = normalizeEmail(emailInput);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.passwordHash) {
    await burnTime(password);
    throw new AppError("UNAUTHENTICATED", "Invalid credentials", { userMessageKey: "auth.invalidCredentials" });
  }
  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) throw new AppError("UNAUTHENTICATED", "Invalid credentials", { userMessageKey: "auth.invalidCredentials" });
  if (user.status === "SUSPENDED") throw new AppError("FORBIDDEN", "Account suspended", { userMessageKey: "auth.suspended" });
  if (user.status === "DELETED") throw new AppError("UNAUTHENTICATED", "Invalid credentials", { userMessageKey: "auth.invalidCredentials" });
  return user;
}

/** Google sign-in: link by verified email or create the account. */
export async function upsertGoogleUser(profile: { sub: string; email: string; emailVerified: boolean; name?: string; picture?: string }, locale: Locale): Promise<User> {
  const linked = await prisma.oAuthAccount.findUnique({ where: { provider_providerAccountId: { provider: "google", providerAccountId: profile.sub } }, include: { user: true } });
  if (linked) return linked.user;
  if (!profile.emailVerified) throw new AppError("FORBIDDEN", "Google email not verified");
  const email = normalizeEmail(profile.email);
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({ data: { email, name: profile.name ?? email.split("@")[0], avatarUrl: profile.picture, emailVerifiedAt: new Date(), locale, referralCode: newReferralCode() } });
    await audit({ action: "user.signup", actorId: user.id, metadata: { method: "google" } });
  } else if (!user.emailVerifiedAt) {
    user = await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  }
  await prisma.oAuthAccount.create({ data: { userId: user.id, provider: "google", providerAccountId: profile.sub } });
  return user;
}

/** Re-send the verification email (rate limited by the caller). */
export async function resendVerification(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.emailVerifiedAt) return;
  const raw = await createToken("EMAIL_VERIFICATION", user.email, { userId: user.id });
  const e = AUTH_EMAILS.verify;
  await sendTransactionalEmail(user.email, user.locale, e.title[user.locale], e.body[user.locale], e.cta[user.locale], `${brand.appUrl}/verify-email?token=${raw}`);
}

export async function verifyEmail(raw: string) {
  const t = await consumeToken(raw, "EMAIL_VERIFICATION");
  if (t.userId) await prisma.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: new Date() } });
}

export async function requestPasswordReset(emailInput: string) {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(emailInput) } });
  // Same response whether or not the account exists (no enumeration).
  if (!user || user.status !== "ACTIVE") return;
  const raw = await createToken("PASSWORD_RESET", user.email, { userId: user.id });
  const e = AUTH_EMAILS.reset;
  await sendTransactionalEmail(user.email, user.locale, e.title[user.locale], e.body[user.locale], e.cta[user.locale], `${brand.appUrl}/reset-password?token=${raw}`);
}

export async function resetPassword(raw: string, newPassword: string) {
  validatePasswordStrength(newPassword);
  const t = await consumeToken(raw, "PASSWORD_RESET");
  if (!t.userId) throw new AppError("VALIDATION", "Invalid link", { userMessageKey: "auth.invalidLink" });
  await prisma.user.update({ where: { id: t.userId }, data: { passwordHash: await hashPassword(newPassword) } });
  await deleteAllSessions(t.userId);
  await audit({ action: "user.password_reset", actorId: t.userId });
}

export async function changePassword(userId: string, current: string, next: string, keepToken: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.passwordHash && !(await verifyPassword(user.passwordHash, current))) throw new AppError("VALIDATION", "Wrong password", { userMessageKey: "auth.wrongPassword" });
  validatePasswordStrength(next);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
  await deleteAllSessions(userId, keepToken);
  await audit({ action: "user.password_changed", actorId: userId });
}

// ───────────── Data deletion (privacy) ─────────────

/** Deletes a business and ALL its data: media in storage, social tokens, content, analytics, billing records. */
export async function deleteBusinessData(businessId: string, actorId: string) {
  await prisma.subscription.updateMany({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE", "INCOMPLETE"] } }, data: { status: "CANCELED", canceledAt: new Date() } });
  await prisma.socialConnection.updateMany({ where: { businessId }, data: { accessTokenEncrypted: "", refreshTokenEncrypted: null, status: "REVOKED" } });
  await safeStorage("deletePrefix", (s) => s.deletePrefix(`businesses/${businessId}/`)).catch(() => undefined);
  await audit({ action: "business.deleted", actorId, businessId: null, targetType: "Business", targetId: businessId });
  await prisma.business.delete({ where: { id: businessId } });
}

/** Account deletion: removes businesses the user solely owns, then anonymises the user row. */
export async function deleteAccount(userId: string) {
  const owned = await prisma.teamMember.findMany({ where: { userId, role: "OWNER" } });
  for (const m of owned) {
    const otherOwners = await prisma.teamMember.count({ where: { businessId: m.businessId, role: "OWNER", userId: { not: userId } } });
    if (otherOwners === 0) await deleteBusinessData(m.businessId, userId);
  }
  await prisma.teamMember.deleteMany({ where: { userId } });
  await prisma.session.deleteMany({ where: { userId } });
  await prisma.oAuthAccount.deleteMany({ where: { userId } });
  await prisma.user.update({
    where: { id: userId },
    data: { email: `deleted+${userId}@deleted.invalid`, name: null, phone: null, avatarUrl: null, passwordHash: null, status: "DELETED", deletedAt: new Date(), referralCode: null },
  });
  await audit({ action: "user.deleted", actorId: userId });
}

// ───────────── Team invites ─────────────

export async function inviteMember(businessId: string, inviterId: string, email: string, role: TeamRole) {
  if (role === "OWNER") throw new AppError("VALIDATION", "Cannot invite as owner");
  const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
  const inviter = await prisma.user.findUniqueOrThrow({ where: { id: inviterId } });
  const raw = await createToken("TEAM_INVITE", email, { businessId, role });
  const L = inviter.locale;
  const title = { he: `הוזמנת לצוות של ${business.name}`, en: `You're invited to ${business.name}'s team`, ar: `تمت دعوتك إلى فريق ${business.name}` }[L];
  const body = { he: `${inviter.name ?? inviter.email} הזמין/ה אותך לנהל יחד את השיווק ב-${brand.name}.`, en: `${inviter.name ?? inviter.email} invited you to manage marketing together on ${brand.name}.`, ar: `دعاك ${inviter.name ?? inviter.email} لإدارة التسويق معًا على ${brand.name}.` }[L];
  await sendTransactionalEmail(email, L, title, body, { he: "הצטרפות", en: "Join the team", ar: "انضمام" }[L], `${brand.appUrl}/invite?token=${raw}`);
  await audit({ action: "team.invited", actorId: inviterId, businessId, metadata: { email: normalizeEmail(email), role } });
}

export async function acceptInvite(raw: string, userId: string) {
  const t = await consumeToken(raw, "TEAM_INVITE");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (normalizeEmail(user.email) !== t.email) throw new AppError("FORBIDDEN", "Invite was sent to a different email", { userMessageKey: "auth.inviteOtherEmail" });
  if (!t.businessId) throw new AppError("VALIDATION", "Invalid invite");
  await prisma.teamMember.upsert({ where: { businessId_userId: { businessId: t.businessId, userId } }, create: { businessId: t.businessId, userId, role: t.role ?? "VIEWER" }, update: { role: t.role ?? "VIEWER" } });
  await audit({ action: "team.joined", actorId: userId, businessId: t.businessId, metadata: { role: t.role } });
  return t.businessId;
}
