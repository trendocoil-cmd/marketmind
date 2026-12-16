import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@marketmind/db";

// Free mock providers only, even when real vendor keys sit in .env.
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "HIGGSFIELD_API_KEY", "GEMINI_API_KEY", "HEYGEN_API_KEY", "ELEVENLABS_API_KEY"]) delete process.env[k];
const { signUp } = await import("./auth");
const { createBusiness, updateProfile } = await import("./business");
const { startTrial } = await import("./billing");
const { queueDueProduction } = await import("./content/just-in-time");
const { planUpcomingGreetings } = await import("./agents/planning");

// Every business created here is removed afterwards, so crons never pick test data up.
const testBusinessIds: string[] = [];
test.after(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  if (testBusinessIds.length) {
    await prisma.socialConnection.updateMany({ where: { businessId: { in: testBusinessIds } }, data: { status: "DISCONNECTED" } });
    await prisma.business.updateMany({ where: { id: { in: testBusinessIds } }, data: { deletedAt: new Date(), autoGenerateMonthly: false } });
  }
  await prisma.$disconnect();
});

test("calendar ideas are produced just-in-time, not in bulk", { timeout: 90_000 }, async () => {
  const user = await signUp({ email: `jit+${Date.now()}@example.com`, password: "Secret123", name: "Jit Test", locale: "he" });
  const biz = await createBusiness(user.id, { name: "Jit Bakery", industry: "Bakery", city: "Haifa", languages: ["he"], description: "Family bakery baking sourdough bread every morning in Haifa." });
  testBusinessIds.push(biz.id);
  await updateProfile(biz.id, { products: [{ name: "Sourdough", price: "25₪" }] });
  await startTrial(biz.id, "growth", user.id);
  const h = (n: number) => new Date(Date.now() + n * 3600_000);
  const mk = (type: "POST" | "STORY", at: Date, topic: string) =>
    prisma.contentItem.create({ data: { businessId: biz.id, type, status: "IDEA", origin: "AI", goal: "EDUCATIONAL", title: topic, topic, scheduledAt: at, versions: { create: { number: 0, hook: topic, createdBy: "AI" } } } });
  const soon = await mk("POST", h(5), "Why sourdough rises");
  const tomorrow = await mk("POST", h(40), "Our morning bake");
  const later = await mk("POST", h(70), "Weekend special"); // outside the 48h post window
  const story = await mk("STORY", h(40), "Fresh out of the oven"); // outside the 24h story window

  const { queued } = await queueDueProduction(new Date(), { businessId: biz.id });
  assert.equal(queued, 2);
  const deadline = Date.now() + 60_000;
  let done: string[] = [];
  while (Date.now() < deadline) {
    const rows = await prisma.contentItem.findMany({ where: { id: { in: [soon.id, tomorrow.id] } }, select: { status: true } });
    done = rows.map((r) => r.status);
    if (done.every((s) => s === "WAITING_APPROVAL" || s === "FAILED")) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  assert.deepEqual(done, ["WAITING_APPROVAL", "WAITING_APPROVAL"]);
  const untouched = await prisma.contentItem.findMany({ where: { id: { in: [later.id, story.id] } }, select: { status: true } });
  assert.ok(untouched.every((r) => r.status === "IDEA"), "ideas outside their lead window stay ideas");
  // A second sweep doesn't produce anything twice.
  assert.equal((await queueDueProduction(new Date(), { businessId: biz.id })).queued, 0);
});

test("holiday greetings are planned for the business's own holidays", { timeout: 30_000 }, async () => {
  const user = await signUp({ email: `hol+${Date.now()}@example.com`, password: "Secret123", name: "Hol Test", locale: "ar" });
  const biz = await createBusiness(user.id, { name: "Sweets Nazareth", industry: "Sweets", city: "Nazareth", languages: ["ar"], description: "Family sweets shop in Nazareth making knafeh and holiday sweets." });
  testBusinessIds.push(biz.id);
  await updateProfile(biz.id, { products: [{ name: "Knafeh" }], holidayCommunities: ["christian", "muslim"], contentLanguage: "ar" });
  const now = new Date();
  // Look a full year ahead so the test doesn't depend on today's date.
  const added = await planUpcomingGreetings(biz.id, 365);
  assert.ok(added > 3, `expected greetings, got ${added}`);
  const items = await prisma.contentItem.findMany({ where: { businessId: biz.id, pillar: "holiday" }, select: { topic: true, scheduledAt: true } });
  assert.ok(items.some((i) => i.topic!.includes("عيد الفطر")), "Eid al-Fitr greeting");
  assert.ok(!items.some((i) => i.topic!.includes("حانوكا")), "no Hanukkah for this audience");
  assert.ok(items.every((i) => i.scheduledAt! > now));
  // Running again adds nothing.
  assert.equal(await planUpcomingGreetings(biz.id, 365), 0);
});
