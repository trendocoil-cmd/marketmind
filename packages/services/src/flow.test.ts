import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@marketmind/db";

/**
 * End-to-end engine test (runs against DATABASE_URL with mock AI + mock Instagram, inline queue).
 * signup → business → trial → first plan → AI post → approve → schedule → publish → metrics → change request → versions.
 */
// Always the free mock providers, even when real vendor keys sit in .env (they are read at import time).
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "HIGGSFIELD_API_KEY", "GEMINI_API_KEY", "HEYGEN_API_KEY", "ELEVENLABS_API_KEY"]) delete process.env[k];
const { signUp, logIn, createSession, validateSession } = await import("./auth");
const { createBusiness, updateProfile, completeOnboarding } = await import("./business");
const { startTrial } = await import("./billing");
const { createContent, approveContent, requestChanges } = await import("./content/workflow");
const { saveConnections } = await import("./social/connections");
const { dispatchDueContent } = await import("./publishing");
const { getCreditBalances } = await import("./entitlements");
const { mockInstagram } = await import("@marketmind/core/providers/social/registry");

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 30_000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("timeout");
}

let testBusinessId: string | undefined;

test("full content lifecycle", { timeout: 120_000 }, async () => {
  const email = `flow+${Date.now()}@example.com`;
  const user = await signUp({ email, password: "Secret123", name: "Dana Test", locale: "he" });
  await logIn(email, "Secret123");
  await assert.rejects(logIn(email, "wrong-pass1"));
  const { token } = await createSession(user.id);
  assert.ok(await validateSession(token));

  const biz = await createBusiness(user.id, { name: "Cafe Flow", industry: "Coffee shop", city: "Haifa", languages: ["he"] });
  testBusinessId = biz.id;
  const member = { userId: user.id, role: "OWNER" as const, businessId: biz.id };

  // Nothing is generated before the AI knows what the business does and sells.
  await assert.rejects(createContent(member, { type: "POST", mode: "ai", goal: "EDUCATIONAL", topic: "Anything" }), (e: { code?: string }) => e.code === "BRAND_INCOMPLETE");
  await prisma.business.update({ where: { id: biz.id }, data: { description: "Neighbourhood specialty coffee bar roasting its own beans in Haifa." } });
  await assert.rejects(createContent(member, { type: "POST", mode: "ai", goal: "EDUCATIONAL", topic: "Anything" }), (e: { code?: string }) => e.code === "BRAND_INCOMPLETE");
  await updateProfile(biz.id, { brandColors: ["#6D4AFF", "#FF5C8A"], products: [{ name: "Cold brew", price: "18₪" }], toneOfVoice: "warm" });
  // Keep the test focused: don't auto-produce the whole month in the background.
  await prisma.business.update({ where: { id: biz.id }, data: { autoGenerateMonthly: false } });
  const trial = await startTrial(biz.id, "growth", user.id);
  assert.equal(trial?.status, "TRIALING");
  const credits = await getCreditBalances(biz.id);
  assert.ok(credits.GENERATION > 0);

  // First plan (async, inline queue)
  const runId = await completeOnboarding(biz.id, user.id);
  const run = await waitFor(async () => {
    const r = await prisma.agentRun.findUnique({ where: { id: runId } });
    return r && r.status !== "QUEUED" && r.status !== "RUNNING" ? r : null;
  });
  assert.equal(run.status, "SUCCEEDED", run.error ?? "");
  const ideas = await prisma.contentItem.count({ where: { businessId: biz.id, status: "IDEA" } });
  assert.ok(ideas >= 7, `expected ideas, got ${ideas}`);

  // AI post
  const { contentItemId } = await createContent(member, { type: "POST", mode: "ai", goal: "EDUCATIONAL", topic: "How we roast our beans" });
  const ready = await waitFor(async () => {
    const i = await prisma.contentItem.findUnique({ where: { id: contentItemId } });
    return i && (i.status === "WAITING_APPROVAL" || i.status === "FAILED") ? i : null;
  });
  assert.equal(ready.status, "WAITING_APPROVAL", ready.lastError ?? "");
  const v1 = await prisma.contentVersion.findFirstOrThrow({ where: { id: ready.currentVersionId! }, include: { media: true } });
  assert.ok(v1.caption && v1.hashtags.length > 0 && v1.media.length === 1);

  // Change request → new version → back to approval
  await requestChanges(member, contentItemId, "תעשה את המשפט הראשון יותר מצחיק");
  const revised = await waitFor(async () => {
    const i = await prisma.contentItem.findUnique({ where: { id: contentItemId } });
    return i && i.status === "WAITING_APPROVAL" && i.currentVersionId !== v1.id ? i : null;
  });
  const versions = await prisma.contentVersion.count({ where: { contentItemId, number: { gte: 1 } } });
  assert.equal(versions, 2);
  const chat = await prisma.approvalMessage.findMany({ where: { approval: { contentItemId } } });
  assert.ok(chat.some((m) => m.author === "AI"));

  // Cannot publish before approval: no connection yet + not approved → approve, connect, publish
  await saveConnections(biz.id, "INSTAGRAM", await mockInstagram.exchangeCode("x", "y"), user.id);
  await approveContent(member, revised.id);
  const scheduled = await prisma.contentItem.findUniqueOrThrow({ where: { id: contentItemId } });
  assert.equal(scheduled.status, "SCHEDULED");
  await prisma.contentItem.update({ where: { id: contentItemId }, data: { scheduledAt: new Date(Date.now() - 1000) } });
  await dispatchDueContent();
  const published = await waitFor(async () => {
    const i = await prisma.contentItem.findUnique({ where: { id: contentItemId } });
    return i && (i.status === "PUBLISHED" || i.status === "FAILED") ? i : null;
  });
  assert.equal(published.status, "PUBLISHED", published.lastError ?? "");
  const pub = await prisma.publication.findFirstOrThrow({ where: { contentItemId } });
  assert.equal(pub.status, "SUCCEEDED");

  const notifications = await prisma.notification.count({ where: { userId: user.id } });
  assert.ok(notifications >= 3);
  const audits = await prisma.auditLog.findMany({ where: { businessId: biz.id }, select: { action: true } });
  for (const a of ["content.approved", "content.published", "social.connected"]) assert.ok(audits.some((x) => x.action === a), a);
});

test.after(async () => {
  // Let inline timers settle before disconnecting.
  await new Promise((r) => setTimeout(r, 1500));
  // The test business must not live on: no crons, analytics or publishing for it.
  if (testBusinessId) {
    await prisma.socialConnection.updateMany({ where: { businessId: testBusinessId }, data: { status: "DISCONNECTED" } });
    await prisma.business.update({ where: { id: testBusinessId }, data: { deletedAt: new Date() } });
  }
  await prisma.$disconnect();
  // Inline queue timers (retries / polling) would keep the process alive.
  setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref();
});
