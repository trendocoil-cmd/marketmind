import { createLogger } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import webpush from "web-push";

/**
 * Web push for the installed app (PWA): a notification on the owner's phone / computer even when the
 * app is closed. Each device the user enabled is one PushSubscription; dead ones (404/410) are removed.
 */
const log = createLogger("push");

let configured: boolean | null = null;
function ready(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:support@example.com", pub, priv);
  return (configured = true);
}

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

export function pushEnabled(): boolean {
  return ready();
}

export interface PushPayload {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
}

export async function hasPushDevice(userId: string): Promise<boolean> {
  return (await prisma.pushSubscription.count({ where: { userId } })) > 0;
}

/** Sends to every device of the user. Returns how many devices got it. */
export async function sendPush(userId: string, payload: PushPayload): Promise<number> {
  if (!ready()) return 0;
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  let sent = 0;
  const body = JSON.stringify({ title: payload.title.slice(0, 120), body: payload.body?.slice(0, 300), url: payload.url, tag: payload.tag });
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 24 * 3600, urgency: "normal" });
      sent++;
      await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      else log.warn("push.failed", { status, error: (err as Error).message.slice(0, 200) });
    }
  }
  return sent;
}

const ENDPOINT_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com|windows\.com)\//i;

/** Stores a device. Only real browser push services are accepted (no arbitrary URLs → no SSRF). */
export async function savePushSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent?: string) {
  if (!ENDPOINT_HOSTS.test(sub.endpoint)) throw new Error("Unsupported push endpoint");
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) },
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) },
  });
}

export async function removePushSubscription(userId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
