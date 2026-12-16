import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@marketmind/db";

process.env.WHATSAPP_PROVIDER = "console";
const { signUp } = await import("./auth");
const { createBusiness, updateProfile } = await import("./business");
const { startTrial } = await import("./billing");
const { sendApprovalRequest, handleInbound } = await import("./whatsapp");
const { templateParam } = await import("./messaging");

// Every business created here is removed afterwards, so crons never pick test data up.
const testBusinessIds: string[] = [];
test.after(async () => {
  if (testBusinessIds.length) {
    await prisma.socialConnection.updateMany({ where: { businessId: { in: testBusinessIds } }, data: { status: "DISCONNECTED" } });
    await prisma.business.updateMany({ where: { id: { in: testBusinessIds } }, data: { deletedAt: new Date(), autoGenerateMonthly: false } });
  }
});


test("template params are flattened to one line", () => {
  assert.equal(templateParam("שורה 1\n\nשורה 2\t   x"), "שורה 1 · שורה 2 · x");
  assert.equal(templateParam(""), "-");
});

test("approval by WhatsApp: template outside the 24h window, media after the owner replies", { timeout: 30_000 }, async () => {
  const phone = `+97250${String(Date.now()).slice(-7)}`;
  const user = await signUp({ email: `wa+${Date.now()}@example.com`, password: "Secret123", name: "Wa Test", locale: "ar" });
  await prisma.user.update({ where: { id: user.id }, data: { phone } });
  const biz = await createBusiness(user.id, { name: "Wa Cafe", industry: "Cafe", city: "Nazareth", languages: ["ar"], description: "Neighbourhood cafe in Nazareth roasting its own coffee." });
  testBusinessIds.push(biz.id);
  await updateProfile(biz.id, { products: [{ name: "Coffee" }] });
  await startTrial(biz.id, "pro", user.id);
  await prisma.business.update({ where: { id: biz.id }, data: { whatsappApprovals: true } });
  const item = await prisma.contentItem.create({
    data: { businessId: biz.id, type: "POST", status: "WAITING_APPROVAL", origin: "AI", goal: "ENGAGEMENT", title: "Coffee", topic: "Coffee", scheduledAt: new Date(Date.now() + 86400_000), versions: { create: { number: 1, caption: "قهوة جديدة عنّا!\nتعالوا جرّبوها", createdBy: "AI" } } },
    include: { versions: true },
  });
  await prisma.contentItem.update({ where: { id: item.id }, data: { currentVersionId: item.versions[0]!.id } });
  const approval = await prisma.approval.create({ data: { contentItemId: item.id, versionId: item.versions[0]!.id } });
  const sent = () => prisma.approvalMessage.findMany({ where: { approvalId: approval.id, author: "SYSTEM" }, orderBy: { createdAt: "asc" }, select: { meta: true } });

  await sendApprovalRequest(approval.id);
  assert.equal(((await sent())[0]!.meta as { template: boolean }).template, true, "first contact uses the approved template");

  await handleInbound({ from: phone.slice(1), buttonId: `show:${approval.id}`, timestamp: new Date() });
  const after = await sent();
  assert.equal(after.length, 2);
  assert.equal((after[1]!.meta as { template: boolean }).template, false, "after a reply the media + buttons are sent directly");
  assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).whatsappInboundAt);

  await handleInbound({ from: phone.slice(1), buttonId: `approve:${approval.id}`, timestamp: new Date() });
  assert.equal((await prisma.approval.findUniqueOrThrow({ where: { id: approval.id } })).decision, "APPROVED");
});
