import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@marketmind/db";

// Free mock providers only, even when real vendor keys sit in .env.
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "HIGGSFIELD_API_KEY", "GEMINI_API_KEY", "HEYGEN_API_KEY", "ELEVENLABS_API_KEY"]) delete process.env[k];
const { signUp } = await import("./auth");
const { createBusiness } = await import("./business");
const { recoverStuckContent } = await import("./content/recover");

let businessId: string | undefined;
test.after(async () => {
  if (businessId) await prisma.business.update({ where: { id: businessId }, data: { deletedAt: new Date(), autoGenerateMonthly: false } });
  await prisma.$disconnect();
});

test("content left in production by a dead job never stays stuck", { timeout: 60_000 }, async () => {
  const user = await signUp({ email: `rec+${Date.now()}@example.com`, password: "Secret123", name: "Rec Test", locale: "he" });
  const biz = await createBusiness(user.id, { name: "Rec Shop", industry: "Shop", city: "Haifa", languages: ["he"] });
  businessId = biz.id;
  const old = new Date(Date.now() - 3 * 3600_000);
  const mk = async (type: "POST" | "REEL", at: Date, withMedia: boolean) => {
    const item = await prisma.contentItem.create({ data: { businessId: biz.id, type, status: "GENERATING", origin: "AI", title: type } });
    const version = await prisma.contentVersion.create({ data: { contentItemId: item.id, number: 1, createdBy: "AI" } });
    if (withMedia) {
      const m = await prisma.mediaFile.create({ data: { businessId: biz.id, kind: "IMAGE", storageKey: `ext:https://example.com/x.png#${item.id}`, fileName: "x.png", mimeType: "image/png", sizeBytes: 0 } });
      await prisma.contentMedia.create({ data: { versionId: version.id, mediaId: m.id } });
    }
    await prisma.contentItem.update({ where: { id: item.id }, data: { currentVersionId: version.id, updatedAt: at } });
    return { id: item.id, versionId: version.id };
  };
  const job = (id: string, versionId: string, name: string, at: Date) =>
    prisma.jobRecord.create({ data: { queue: "video-generation", name, businessId: biz.id, status: "RUNNING", createdAt: at, payload: { businessId: biz.id, contentItemId: id, versionId, clips: {} } } });

  const revised = await mk("POST", old, true);
  const dead = await mk("REEL", old, false);
  await job(dead.id, dead.versionId, "reel.compose", old);
  await job(dead.id, dead.versionId, "reel.compose", old); // already composed twice: no third try
  const rendering = await mk("REEL", old, false);
  await job(rendering.id, rendering.versionId, "reel.render", new Date());
  const fresh = await mk("POST", new Date(), false);

  assert.deepEqual(await recoverStuckContent({ businessId: biz.id }), { recomposed: 0, returned: 1, failed: 1 });
  const status = async (id: string) => (await prisma.contentItem.findUniqueOrThrow({ where: { id } })).status;
  assert.equal(await status(revised.id), "WAITING_APPROVAL");
  assert.equal(await status(dead.id), "FAILED");
  assert.equal(await status(rendering.id), "GENERATING");
  assert.equal(await status(fresh.id), "GENERATING");
});
