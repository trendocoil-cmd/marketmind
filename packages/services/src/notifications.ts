import { brand, createLogger } from "@marketmind/core";
import { prisma, type Locale, type NotificationChannel, type NotificationType, type Prisma, type TeamRole } from "@marketmind/db";
import { dispatch } from "./jobs/dispatch";
import { emailLayout, emailSender, whatsAppSender } from "./messaging";
import { hasPushDevice, sendPush } from "./push";

/**
 * Notification Center. One call creates the in-app notification for each recipient and queues
 * email / WhatsApp deliveries according to defaults + the user's preferences.
 */
const log = createLogger("notify");

type T = Record<Locale, string>;
type Vars = Record<string, string | number | undefined>;

const fill = (s: string, v: Vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export const TEMPLATES: Record<NotificationType, { title: T; body: T; cta: T }> = {
  CONTENT_READY: {
    title: { he: "ה{kind} החדש שלך מוכן 🎉", en: "Your new {kind} is ready 🎉", ar: "{kind} الجديد جاهز 🎉" },
    body: { he: "צוות ה-AI סיים להכין \"{title}\". כנסו לצפות ולאשר.", en: "Your AI team finished \"{title}\". Take a look and approve.", ar: "أنهى فريق الذكاء الاصطناعي \"{title}\". ألقِ نظرة ووافق." },
    cta: { he: "לצפייה ואישור", en: "Review & approve", ar: "مراجعة وموافقة" },
  },
  APPROVAL_REQUIRED: {
    title: { he: "תוכן ממתין לאישור שלך", en: "Content is waiting for your approval", ar: "محتوى بانتظار موافقتك" },
    body: { he: "\"{title}\" מתוכנן ל-{when}. אשרו, בקשו שינוי או דחו.", en: "\"{title}\" is planned for {when}. Approve, request a change or reject.", ar: "\"{title}\" مجدول في {when}. وافق أو اطلب تعديلًا أو ارفض." },
    cta: { he: "לאישור", en: "Review", ar: "مراجعة" },
  },
  CONTENT_SCHEDULED: {
    title: { he: "התוכן תוזמן ✅", en: "Content scheduled ✅", ar: "تمت جدولة المحتوى ✅" },
    body: { he: "\"{title}\" יתפרסם ב-{when}.", en: "\"{title}\" will be published on {when}.", ar: "سيتم نشر \"{title}\" في {when}." },
    cta: { he: "ללוח התוכן", en: "Open calendar", ar: "فتح التقويم" },
  },
  CONTENT_PUBLISHED: {
    title: { he: "פורסם באינסטגרם ✅", en: "Published on Instagram ✅", ar: "تم النشر على إنستغرام ✅" },
    body: { he: "\"{title}\" עלה לאוויר. נעדכן אתכם בתוצאות.", en: "\"{title}\" is live. We'll report back with results.", ar: "\"{title}\" منشور الآن. سنوافيك بالنتائج." },
    cta: { he: "לצפייה", en: "View", ar: "عرض" },
  },
  PUBLISH_FAILED: {
    title: { he: "הפרסום לא הצליח ❌", en: "Publishing failed ❌", ar: "فشل النشر ❌" },
    body: { he: "לא הצלחנו לפרסם את \"{title}\": {reason}. אפשר לנסות שוב בלחיצה.", en: "We couldn't publish \"{title}\": {reason}. You can retry with one click.", ar: "لم نتمكن من نشر \"{title}\": {reason}. يمكنك إعادة المحاولة بنقرة." },
    cta: { he: "לנסות שוב", en: "Retry", ar: "إعادة المحاولة" },
  },
  SUBSCRIPTION_EXPIRING: {
    title: { he: "המנוי שלך מתחדש בקרוב", en: "Your subscription renews soon", ar: "اشتراكك يتجدد قريبًا" },
    body: { he: "המנוי יתחדש ב-{when}.", en: "Your subscription renews on {when}.", ar: "سيتجدد الاشتراك في {when}." },
    cta: { he: "לניהול המנוי", en: "Manage billing", ar: "إدارة الاشتراك" },
  },
  PAYMENT_FAILED: {
    title: { he: "התשלום לא עבר", en: "Payment failed", ar: "فشل الدفع" },
    body: { he: "לא הצלחנו לחייב את אמצעי התשלום. עדכנו כרטיס כדי שהשיווק ימשיך לרוץ.", en: "We couldn't charge your payment method. Update your card to keep your marketing running.", ar: "لم نتمكن من الخصم. حدّث بطاقتك ليستمر التسويق." },
    cta: { he: "לעדכון תשלום", en: "Update payment", ar: "تحديث الدفع" },
  },
  SOCIAL_DISCONNECTED: {
    title: { he: "החיבור לאינסטגרם התנתק", en: "Instagram got disconnected", ar: "انقطع الاتصال بإنستغرام" },
    body: { he: "צריך להתחבר מחדש כדי שנוכל להמשיך לפרסם.", en: "Reconnect so we can keep publishing.", ar: "أعد الربط لنواصل النشر." },
    cta: { he: "להתחבר מחדש", en: "Reconnect", ar: "إعادة الربط" },
  },
  NEW_INSIGHT: {
    title: { he: "תובנה חדשה מה-AI 💡", en: "New AI insight 💡", ar: "رؤية جديدة 💡" },
    body: { he: "{title}", en: "{title}", ar: "{title}" },
    cta: { he: "לאנליטיקס", en: "Open analytics", ar: "فتح التحليلات" },
  },
  CREDITS_LOW: {
    title: { he: "הקרדיטים עומדים להיגמר", en: "Credits are running low", ar: "الرصيد على وشك النفاد" },
    body: { he: "נשארו {amount} קרדיטים מסוג {kind}.", en: "{amount} {kind} credits left.", ar: "تبقّى {amount} من رصيد {kind}." },
    cta: { he: "לרכישת קרדיטים", en: "Buy credits", ar: "شراء رصيد" },
  },
  MONTHLY_REPORT_READY: {
    title: { he: "הדוח החודשי שלך מוכן 📊", en: "Your monthly report is ready 📊", ar: "تقريرك الشهري جاهز 📊" },
    body: { he: "סיכום {month}: מה עבד, מה פחות, ומה התוכנית לחודש הבא.", en: "{month} recap: what worked, what didn't, and next month's plan.", ar: "ملخص {month}: ما نجح وما لم ينجح وخطة الشهر القادم." },
    cta: { he: "לדוח", en: "Open report", ar: "فتح التقرير" },
  },
  TEAM_INVITE: {
    title: { he: "הוזמנת לצוות של {business}", en: "You're invited to {business}'s team", ar: "تمت دعوتك إلى فريق {business}" },
    body: { he: "{inviter} הזמין/ה אותך לנהל יחד את השיווק.", en: "{inviter} invited you to manage marketing together.", ar: "دعاك {inviter} لإدارة التسويق معًا." },
    cta: { he: "להצטרפות", en: "Join", ar: "انضمام" },
  },
  SYSTEM: {
    title: { he: "{title}", en: "{title}", ar: "{title}" },
    body: { he: "{body}", en: "{body}", ar: "{body}" },
    cta: { he: "לפתיחה", en: "Open", ar: "فتح" },
  },
};

export const EMAIL_BY_DEFAULT = new Set<NotificationType>([
  "CONTENT_READY", "APPROVAL_REQUIRED", "PUBLISH_FAILED", "SUBSCRIPTION_EXPIRING", "PAYMENT_FAILED", "SOCIAL_DISCONNECTED", "MONTHLY_REPORT_READY", "TEAM_INVITE", "CREDITS_LOW",
]);

export type Audience = "owners" | "approvers" | "all" | { userIds: string[] };

async function recipients(businessId: string | null, audience: Audience) {
  if (typeof audience === "object") return prisma.user.findMany({ where: { id: { in: audience.userIds }, status: "ACTIVE" } });
  if (!businessId) return [];
  const biz = await prisma.business.findUnique({ where: { id: businessId }, select: { allowTeamApproval: true, requireOwnerApproval: true } });
  let roles: TeamRole[] = ["OWNER", "ADMIN", "MARKETING_MANAGER", "VIEWER"];
  if (audience === "owners") roles = ["OWNER", "ADMIN"];
  if (audience === "approvers") roles = biz?.requireOwnerApproval ? ["OWNER"] : biz?.allowTeamApproval ? ["OWNER", "ADMIN", "MARKETING_MANAGER"] : ["OWNER", "ADMIN"];
  const members = await prisma.teamMember.findMany({ where: { businessId, role: { in: roles }, user: { status: "ACTIVE" } }, include: { user: true } });
  return members.map((m) => m.user);
}

export interface NotifyInput {
  businessId: string | null;
  type: NotificationType;
  audience?: Audience;
  vars?: Vars;
  link?: string;
  data?: Prisma.InputJsonValue;
  /** Per-locale variables (e.g. localized content kind). */
  localizedVars?: Partial<Record<Locale, Vars>>;
}

export async function notify(input: NotifyInput): Promise<void> {
  try {
    const users = await recipients(input.businessId, input.audience ?? "owners");
    const tpl = TEMPLATES[input.type];
    for (const user of users) {
      const vars = { ...input.vars, ...input.localizedVars?.[user.locale] };
      const notification = await prisma.notification.create({
        data: { businessId: input.businessId, userId: user.id, type: input.type, title: fill(tpl.title[user.locale], vars), body: fill(tpl.body[user.locale], vars), link: input.link, data: input.data },
      });
      const prefs = input.businessId
        ? await prisma.notificationPreference.findMany({ where: { businessId: input.businessId, userId: user.id, type: input.type } })
        : [];
      const enabled = (channel: NotificationChannel, byDefault: boolean) => prefs.find((p) => p.channel === channel)?.enabled ?? byDefault;
      if (enabled("EMAIL", EMAIL_BY_DEFAULT.has(input.type))) {
        await prisma.notificationDelivery.create({ data: { notificationId: notification.id, channel: "EMAIL" } });
        await dispatch("notify.deliver", { notificationId: notification.id, channel: "EMAIL" });
      }
      // Phone / computer notification from the installed app — on by default once the user enabled a device.
      if (enabled("PUSH", true) && (await hasPushDevice(user.id))) {
        await prisma.notificationDelivery.create({ data: { notificationId: notification.id, channel: "PUSH" } });
        await dispatch("notify.deliver", { notificationId: notification.id, channel: "PUSH" });
      }
      if (user.phone && enabled("WHATSAPP", false)) {
        await prisma.notificationDelivery.create({ data: { notificationId: notification.id, channel: "WHATSAPP" } });
        await dispatch("notify.deliver", { notificationId: notification.id, channel: "WHATSAPP" });
      }
    }
  } catch (err) {
    // Notifications must never break the action that triggered them.
    log.error("notify.failed", { type: input.type, error: (err as Error).message });
  }
}

/** Worker side: deliver one notification on one channel. */
export async function deliverNotification(notificationId: string, channel: "EMAIL" | "WHATSAPP" | "PUSH") {
  const n = await prisma.notification.findUnique({ where: { id: notificationId }, include: { user: true } });
  if (!n) return;
  const delivery = await prisma.notificationDelivery.findFirst({ where: { notificationId, channel } });
  const url = n.link ? new URL(n.link, brand.appUrl).toString() : brand.appUrl;
  const cta = TEMPLATES[n.type].cta[n.user.locale];
  try {
    if (channel === "PUSH") {
      await sendPush(n.userId, { title: n.title, body: n.body ?? undefined, url: n.link ?? "/app", tag: n.id });
    } else if (channel === "EMAIL") {
      await emailSender().send({
        to: n.user.email,
        subject: n.title,
        html: emailLayout({ title: n.title, body: n.body ?? "", ctaLabel: cta, ctaUrl: url, dir: n.user.locale === "en" ? "ltr" : "rtl" }),
        text: `${n.title}\n\n${n.body ?? ""}\n\n${url}`,
      });
    } else if (n.user.phone) {
      await whatsAppSender().send({ to: n.user.phone, text: `${n.title}\n${n.body ?? ""}\n${url}` });
    }
    if (delivery) await prisma.notificationDelivery.update({ where: { id: delivery.id }, data: { status: "SUCCEEDED", sentAt: new Date(), attempts: { increment: 1 } } });
  } catch (err) {
    if (delivery) await prisma.notificationDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", error: (err as Error).message.slice(0, 500), attempts: { increment: 1 } } });
    throw err;
  }
}

/** Direct transactional email (auth flows) — not stored in the Notification Center. */
export async function sendTransactionalEmail(to: string, locale: Locale, title: string, body: string, ctaLabel: string, ctaUrl: string) {
  await emailSender().send({ to, subject: title, html: emailLayout({ title, body, ctaLabel, ctaUrl, dir: locale === "en" ? "ltr" : "rtl" }), text: `${title}\n\n${body}\n\n${ctaUrl}` });
}

/** Alert all super admins (in-app) — e.g. a publish that failed after all retries. */
export async function alertAdmins(title: string, body: string, link = "/admin/errors") {
  const admins = await prisma.user.findMany({ where: { systemRole: "SUPER_ADMIN", status: "ACTIVE" }, select: { id: true } });
  if (admins.length) await notify({ businessId: null, type: "SYSTEM", audience: { userIds: admins.map((a) => a.id) }, vars: { title, body }, link });
}
