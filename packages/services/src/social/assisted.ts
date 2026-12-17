import { prisma } from "@marketmind/db";
import { alertAdmins } from "../notifications";
import { isMockSocial } from "./connections";

/**
 * Assisted Instagram connection, while the Meta app is not yet live (development mode: only people with a role on
 * the app can log in). Instead of a login button that would fail, the owner leaves the details the platform admin
 * needs to add them as a tester; the admin is alerted, invites them, and they then connect with the normal button.
 * Switched off from the admin panel (AppSetting "instagram") once Meta approves the app.
 */
const SUBJECT = "Instagram connection:";

export async function instagramAssisted(): Promise<boolean> {
  if (isMockSocial()) return false;
  const row = await prisma.appSetting.findUnique({ where: { key: "instagram" } });
  const v = row?.value as { assisted?: boolean } | null | undefined;
  return v?.assisted ?? true;
}

export async function setInstagramAssisted(assisted: boolean) {
  await prisma.appSetting.upsert({ where: { key: "instagram" }, create: { key: "instagram", value: { assisted } }, update: { value: { assisted } } });
}

/** The business's open connection request, if any. */
export async function pendingInstagramRequest(businessId: string) {
  return prisma.supportTicket.findFirst({ where: { businessId, subject: { startsWith: SUBJECT }, status: { not: "closed" } }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } });
}

export async function requestInstagramAccess(p: { businessId: string; userId: string; email: string; instagram: string; facebook: string; phone: string; note?: string }) {
  const biz = await prisma.business.findUniqueOrThrow({ where: { id: p.businessId }, select: { name: true } });
  const handle = p.instagram.replace(/^@/, "").trim();
  const message = [
    `Business: ${biz.name}`,
    `Instagram: @${handle}`,
    `Facebook login: ${p.facebook}`,
    `Phone: ${p.phone}`,
    `Email: ${p.email}`,
    p.note ? `\n${p.note}` : "",
    "\nTo do: add this Facebook account as a Tester (Meta app > App roles > Roles > Add People), then tell the owner to accept the invite at developers.facebook.com/requests and press Connect.",
  ].join("\n");
  const open = await pendingInstagramRequest(p.businessId);
  const ticket = open
    ? await prisma.supportTicket.update({ where: { id: open.id }, data: { message, email: p.email, status: "open" } })
    : await prisma.supportTicket.create({ data: { businessId: p.businessId, userId: p.userId, email: p.email, subject: `${SUBJECT} @${handle}`, message } });
  await alertAdmins(`חיבור אינסטגרם: ${biz.name}`, `@${handle} · ${p.phone}`, `/admin/support?ticket=${ticket.id}`);
  return ticket;
}
