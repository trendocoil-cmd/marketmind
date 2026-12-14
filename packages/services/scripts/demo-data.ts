/**
 * Demo business for screenshots / sales demos: a café filled with real system output (mock AI + mock Instagram).
 * Usage: npm run demo:data -w @marketmind/services   → prints the demo login and a session token.
 * Re-running replaces the previous demo business. Never run against production data.
 */
import { randomBytes } from "node:crypto";
import { prisma, type ContentType, type ContentGoal as Goal } from "@marketmind/db";
import { mockInstagram } from "@marketmind/core/providers/social/registry";
import { createSession, deleteBusinessData, hashPassword, signUp } from "../src/auth";
import { adminSetSubscription } from "../src/billing";
import { completeOnboarding, createBusiness, updateProfile } from "../src/business";
import { approveContent, createContent } from "../src/content/workflow";
import { fetchContentMetrics, learnInsights } from "../src/analytics";
import { dispatchDueContent } from "../src/publishing";
import { saveConnections } from "../src/social/connections";

if (process.env.NODE_ENV === "production") throw new Error("demo-data must not run in production");

const EMAIL = process.env.DEMO_EMAIL ?? "demo@marketmind.local";
const PASSWORD = process.env.DEMO_PASSWORD ?? `Demo-${randomBytes(4).toString("hex")}1`;
const DAY = 86400_000;

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 120_000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("timeout");
}

/** Mock Instagram returns random noise; give the demo account believable engagement (~4–7%). */
async function realisticMetrics(contentItemId: string, i: number) {
  const row = await prisma.contentAnalytics.findFirst({ where: { contentItemId }, orderBy: { capturedAt: "desc" } });
  if (!row) return;
  const reach = [1180, 2420, 1650, 3100, 1960][i % 5]!;
  const likes = Math.round(reach * (0.042 + (i % 3) * 0.008)), comments = Math.round(reach * 0.006), shares = Math.round(reach * 0.005), saves = Math.round(reach * 0.011);
  await prisma.contentAnalytics.update({ where: { id: row.id }, data: { reach, views: Math.round(reach * 1.7), impressions: Math.round(reach * 1.35), likes, comments, shares, saves, clicks: Math.round(reach * 0.01), engagementRate: (likes + comments + shares + saves) / reach } });
}

// 1. User (reused) and a fresh business
let user = await prisma.user.findUnique({ where: { email: EMAIL } });
if (user) {
  for (const m of await prisma.teamMember.findMany({ where: { userId: user.id, role: "OWNER" } })) await deleteBusinessData(m.businessId, user.id);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(PASSWORD), status: "ACTIVE", emailVerifiedAt: new Date() } });
} else {
  user = await signUp({ email: EMAIL, password: PASSWORD, name: "ליאור כהן", locale: "he" });
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
}

const biz = await createBusiness(user.id, {
  name: "קפה ליאור", industry: "cafe", category: "cafe", city: "חיפה", address: "מסדה 12", phone: "04-8123456",
  description: "בית קפה שכונתי עם קלייה עצמית, מאפים טריים מהתנור וחצר ירוקה. אוהבים קפה טוב ואנשים טובים.", languages: ["he"],
});
await updateProfile(biz.id, {
  brandColors: ["#6D4AFF", "#FF5C8A", "#F5E6D3"], brandStyles: ["warm", "modern"], toneOfVoice: "friendly",
  products: [{ name: "קולד ברו", price: "18₪" }, { name: "קרואסון חמאה", price: "16₪" }, { name: "פלאט וייט", price: "15₪" }, { name: "ארוחת בוקר זוגית", price: "119₪" }],
  uniqueSellingPoints: ["קלייה עצמית בכל בוקר", "מאפים מהתנור שלנו", "חצר ירוקה ושקטה"],
  audienceDescription: "צעירים ומשפחות מהשכונה, סטודנטים ועובדים מהבית", audienceAgeMin: 22, audienceAgeMax: 50, audienceRegions: ["חיפה"],
  marketingGoals: ["more_sales", "brand_awareness", "more_messages"], preferredHashtags: ["חיפה", "קפה", "בוקרטוב"],
});
await prisma.business.update({ where: { id: biz.id }, data: { autoGenerateMonthly: false } });
await adminSetSubscription(user.id, biz.id, "growth", 1);
await saveConnections(biz.id, "INSTAGRAM", await mockInstagram.exchangeCode("demo", "demo"), user.id);
await prisma.socialConnection.updateMany({ where: { businessId: biz.id }, data: { username: "cafe.lior", displayName: "קפה ליאור" } });

// 2. First plan (research + strategy + calendar ideas)
const runId = await completeOnboarding(biz.id, user.id);
await waitFor(async () => {
  const r = await prisma.agentRun.findUnique({ where: { id: runId } });
  return r && r.status !== "QUEUED" && r.status !== "RUNNING" ? r : null;
});

// 3. Real AI content
const member = { userId: user.id, role: "OWNER" as const, businessId: biz.id };
const briefs: { type: ContentType; goal: Goal; topic: string }[] = [
  { type: "POST", goal: "PROMOTE_PRODUCT", topic: "קולד ברו חדש לקיץ" },
  { type: "REEL", goal: "BEHIND_THE_SCENES", topic: "קליית הפולים של הבוקר" },
  { type: "POST", goal: "EDUCATIONAL", topic: "ההבדל בין פלאט וייט לקפוצ׳ינו" },
  { type: "CAROUSEL", goal: "OFFER", topic: "ארוחת בוקר זוגית באמצע השבוע" },
  { type: "REEL", goal: "ENGAGEMENT", topic: "איזה מאפה אתם? סקר" },
  { type: "POST", goal: "TESTIMONIAL", topic: "לקוחה מספרת על הבוקר שלה אצלנו" },
  { type: "POST", goal: "BRAND_AWARENESS", topic: "החצר הירוקה שלנו" },
  { type: "REEL", goal: "PROMOTE_PRODUCT", topic: "קרואסון חמאה יוצא מהתנור" },
];
const ids: string[] = [];
for (const b of briefs) ids.push((await createContent(member, { type: b.type, mode: "ai", goal: b.goal, topic: b.topic })).contentItemId);
for (const id of ids) {
  await waitFor(async () => {
    const i = await prisma.contentItem.findUnique({ where: { id } });
    return i && ["WAITING_APPROVAL", "FAILED"].includes(i.status) ? i : null;
  });
}

// 4. Approve most; publish some in the past, schedule the rest; keep two waiting for approval
const publishDays = [-21, -16, -11, -6, -2];
const toPublish = ids.slice(0, 5);
const toSchedule = ids.slice(5, 6);
for (const id of [...toPublish, ...toSchedule]) await approveContent(member, id);
for (const [i, id] of toPublish.entries()) await prisma.contentItem.update({ where: { id }, data: { scheduledAt: new Date(Date.now() - 60_000 - i) } });
await dispatchDueContent();
for (const id of toPublish) {
  await waitFor(async () => {
    const i = await prisma.contentItem.findUnique({ where: { id } });
    return i && ["PUBLISHED", "FAILED"].includes(i.status) ? i : null;
  });
}
for (const [i, id] of toPublish.entries()) {
  const at = new Date(Date.now() + publishDays[i]! * DAY);
  at.setUTCHours(16, 0, 0, 0);
  await prisma.contentItem.update({ where: { id }, data: { publishedAt: at, scheduledAt: at } });
  await prisma.publication.updateMany({ where: { contentItemId: id }, data: { publishedAt: at } });
  await fetchContentMetrics(biz.id, id);
  await realisticMetrics(id, i);
}
for (const [i, id] of toSchedule.entries()) await prisma.contentItem.update({ where: { id }, data: { scheduledAt: new Date(Date.now() + (3 + i * 4) * DAY) } });

// Planned ideas spread over the coming weeks so the calendar looks like a real month
const ideas = await prisma.contentItem.findMany({ where: { businessId: biz.id, status: "IDEA" }, orderBy: { createdAt: "asc" }, take: 10 });
const SLOTS: [number, number][] = [[16, 0], [10, 30], [17, 0], [6, 30], [18, 30]]; // UTC; ~evening/lunch/morning in Israel
for (const [i, it] of ideas.entries()) {
  const at = new Date(Date.now() + (1 + i * 2) * DAY);
  at.setUTCHours(SLOTS[i % SLOTS.length]![0], SLOTS[i % SLOTS.length]![1], 0, 0);
  await prisma.contentItem.update({ where: { id: it.id }, data: { scheduledAt: at } });
}

// 5. Account trend (sample numbers, clearly a demo account)
const conn = await prisma.socialConnection.findFirstOrThrow({ where: { businessId: biz.id } });
let followers = 1840;
for (let d = 30; d >= 0; d--) {
  const date = new Date(Date.now() - d * DAY);
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const delta = 4 + Math.round(Math.random() * 14);
  followers += delta;
  const reach = 650 + Math.round(Math.sin(d / 3) * 180 + Math.random() * 380 + (30 - d) * 18);
  await prisma.accountAnalytics.upsert({
    where: { connectionId_date: { connectionId: conn.id, date: day } },
    create: { businessId: biz.id, connectionId: conn.id, date: day, followers, followerDelta: delta, reach, impressions: Math.round(reach * 1.4) },
    update: { followers, followerDelta: delta, reach, impressions: Math.round(reach * 1.4) },
  });
}
await learnInsights(biz.id).catch(() => undefined);

const { token } = await createSession(user.id);
await prisma.session.updateMany({ where: { userId: user.id }, data: { activeBusinessId: biz.id } });
const waiting = await prisma.contentItem.findFirst({ where: { businessId: biz.id, status: "WAITING_APPROVAL" }, select: { id: true } });
console.log(JSON.stringify({ email: EMAIL, password: PASSWORD, token, businessId: biz.id, waitingContentId: waiting?.id }));
await new Promise((r) => setTimeout(r, 1000));
await prisma.$disconnect();
process.exit(0);
