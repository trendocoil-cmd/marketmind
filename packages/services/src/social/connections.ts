import { AppError, createLogger, type ConnectedAccount, type Platform, type SocialCredentials } from "@marketmind/core";
import { decrypt, encrypt } from "@marketmind/core/crypto";
import { getSocialProvider, mockInstagram, registerSocialProvider } from "@marketmind/core/providers/social/registry";
import { prisma, type SocialConnection } from "@marketmind/db";
import { audit } from "../audit";
import { assertLimitCount } from "../entitlements";
import { notify } from "../notifications";
import { facebookProvider, instagramProvider } from "./instagram";
import { createAgentRun } from "../agents/run";
import { dispatch } from "../jobs/dispatch";

const log = createLogger("social");

let registered = false;

/** SOCIAL_PROVIDER=mock (tests) uses the mock Instagram even when real Meta keys are configured. Never in production. */
const forceMock = () => process.env.SOCIAL_PROVIDER === "mock" && process.env.NODE_ENV !== "production";

/** Real Instagram when INSTAGRAM_APP_ID/SECRET (or META_APP_ID/SECRET) are set; the mock provider in development otherwise. */
export function ensureSocialProviders() {
  if (registered) return;
  registered = true;
  if (!forceMock() && (instagramProvider.isConfigured() || process.env.NODE_ENV === "production")) registerSocialProvider(instagramProvider);
  else registerSocialProvider(mockInstagram);
  registerSocialProvider(facebookProvider);
}

export function socialProvider(platform: Platform) {
  ensureSocialProviders();
  return getSocialProvider(platform);
}

export function isMockSocial(): boolean {
  ensureSocialProviders();
  return forceMock() || (!instagramProvider.isConfigured() && process.env.NODE_ENV !== "production");
}

export async function saveConnections(businessId: string, platform: Platform, accounts: ConnectedAccount[], userId: string) {
  const existing = await prisma.socialConnection.count({ where: { businessId, status: { in: ["CONNECTED", "EXPIRED", "ERROR"] } } });
  const saved: SocialConnection[] = [];
  for (const a of accounts) {
    const already = await prisma.socialConnection.findUnique({ where: { businessId_platform_externalAccountId: { businessId, platform, externalAccountId: a.externalAccountId } } });
    if (!already || already.status === "DISCONNECTED" || already.status === "REVOKED") await assertLimitCount(businessId, "social_accounts", existing + saved.length);
    const data = {
      username: a.username, displayName: a.displayName, profileImageUrl: a.profileImageUrl, pageId: a.pageId,
      accessTokenEncrypted: encrypt(a.accessToken), refreshTokenEncrypted: a.refreshToken ? encrypt(a.refreshToken) : null,
      tokenExpiresAt: a.tokenExpiresAt, scopes: a.scopes, status: "CONNECTED" as const, lastError: null, connectedById: userId,
    };
    saved.push(
      await prisma.socialConnection.upsert({
        where: { businessId_platform_externalAccountId: { businessId, platform, externalAccountId: a.externalAccountId } },
        create: { businessId, platform, externalAccountId: a.externalAccountId, ...data },
        update: data,
      }),
    );
    await audit({ action: "social.connected", actorId: userId, businessId, targetType: "SocialConnection", targetId: saved.at(-1)!.id, metadata: { platform, username: a.username ?? null } });
  }
  // Learn from what's already on the account before planning anything (read-only).
  if (platform === "INSTAGRAM" && saved.length) {
    const run = await createAgentRun(businessId, "ANALYTICS", { kind: "instagramAudit" });
    await dispatch("instagram.audit", { businessId, agentRunId: run.id }, { priority: 1 }).catch(() => undefined);
  }
  return saved;
}

export function credentialsOf(c: SocialConnection): SocialCredentials {
  return { externalAccountId: c.externalAccountId, accessToken: decrypt(c.accessTokenEncrypted), pageId: c.pageId };
}

export async function activeConnection(businessId: string, platform: Platform = "INSTAGRAM") {
  return prisma.socialConnection.findFirst({ where: { businessId, platform, status: "CONNECTED" }, orderBy: { updatedAt: "desc" } });
}

export async function disconnect(businessId: string, connectionId: string, userId: string) {
  const c = await prisma.socialConnection.findFirst({ where: { id: connectionId, businessId } });
  if (!c) throw new AppError("NOT_FOUND", "Connection not found");
  try {
    await socialProvider(c.platform).revoke?.(credentialsOf(c));
  } catch (err) {
    log.warn("revoke.failed", { error: (err as Error).message });
  }
  // Tokens are wiped, not just flagged.
  await prisma.socialConnection.update({ where: { id: c.id }, data: { status: "DISCONNECTED", accessTokenEncrypted: "", refreshTokenEncrypted: null, tokenExpiresAt: null } });
  await audit({ action: "social.disconnected", actorId: userId, businessId, targetType: "SocialConnection", targetId: c.id, metadata: { platform: c.platform } });
}

export async function markExpired(connection: SocialConnection, reason: string) {
  await prisma.socialConnection.update({ where: { id: connection.id }, data: { status: "EXPIRED", lastError: reason.slice(0, 500) } });
  await notify({ businessId: connection.businessId, type: "SOCIAL_DISCONNECTED", audience: "owners", link: "/app/social" });
}

/** Daily cron: extend long-lived tokens that expire within 10 days. */
export async function refreshExpiringTokens() {
  ensureSocialProviders();
  const soon = new Date(Date.now() + 10 * 86400_000);
  const due = await prisma.socialConnection.findMany({ where: { status: "CONNECTED", tokenExpiresAt: { lt: soon } }, take: 500 });
  let refreshed = 0;
  for (const c of due) {
    try {
      const r = await socialProvider(c.platform).refreshToken(credentialsOf(c));
      await prisma.socialConnection.update({ where: { id: c.id }, data: { accessTokenEncrypted: encrypt(r.accessToken), tokenExpiresAt: r.expiresAt, lastError: null } });
      refreshed++;
    } catch (err) {
      const msg = (err as Error).message;
      if (err instanceof AppError && err.code === "SOCIAL_TOKEN_EXPIRED") await markExpired(c, msg);
      else await prisma.socialConnection.update({ where: { id: c.id }, data: { lastError: msg.slice(0, 500) } });
    }
  }
  return { checked: due.length, refreshed };
}
