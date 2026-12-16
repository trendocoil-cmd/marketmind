import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@marketmind/db";

// Free mock providers only, even when real vendor keys sit in .env.
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"]) delete process.env[k];
const { signUp } = await import("./auth");
const { createBusiness, updateProfile } = await import("./business");
const { runBrandAutofill } = await import("./agents/autofill");

// Every business created here is removed afterwards, so crons never pick test data up.
const testBusinessIds: string[] = [];
test.after(async () => {
  if (testBusinessIds.length) {
    await prisma.socialConnection.updateMany({ where: { businessId: { in: testBusinessIds } }, data: { status: "DISCONNECTED" } });
    await prisma.business.updateMany({ where: { id: { in: testBusinessIds } }, data: { deletedAt: new Date(), autoGenerateMonthly: false } });
  }
});


test("replace mode redoes filled fields but keeps those the scan found nothing for", { timeout: 60_000 }, async () => {
  const user = await signUp({ email: `afr+${Date.now()}@example.com`, password: "Secret123", name: "Afr Test", locale: "he" });
  const biz = await createBusiness(user.id, { name: "Renamed Co", industry: "Software", city: "Haifa", languages: ["he"], description: "Old agency description from before the rename." });
  testBusinessIds.push(biz.id);
  await updateProfile(biz.id, { brandColors: ["#1e3a5f", "#a07d4a"], brandStyles: ["luxury"], doNotSay: ["old rule"], customerTypes: ["old pain"] });

  await runBrandAutofill(biz.id, undefined, {});
  let p = await prisma.businessProfile.findUniqueOrThrow({ where: { businessId: biz.id } });
  assert.deepEqual(p.brandColors, ["#1e3a5f", "#a07d4a"], "default mode never overwrites");

  await runBrandAutofill(biz.id, undefined, { replace: true });
  p = await prisma.businessProfile.findUniqueOrThrow({ where: { businessId: biz.id } });
  assert.deepEqual(p.brandColors, ["#4f46e5", "#0ea5e9"]);
  assert.deepEqual(p.brandStyles, ["modern", "professional"]);
  assert.notDeepEqual(p.doNotSay, ["old rule"]);
  assert.deepEqual(p.customerTypes, ["old pain"], "nothing found → kept");
});
