import { createLogger, type WhatsAppInbound } from "@marketmind/core";
import { prisma, type Locale } from "@marketmind/db";
import { approveContent, formatWhen, rejectContent, requestChanges } from "./content/workflow";
import { featureEnabled, getEntitlements } from "./entitlements";
import { mediaUrl } from "./media";
import { whatsAppSender } from "./messaging";
import { can } from "./permissions";

/**
 * Approve-by-WhatsApp (Pro). Owner gets a preview with Approve / Request change / Reject.
 * Replies: buttons, "1/2/3", or free text ("מאשר", "תשנה את המשפט הראשון") → routed to the same workflow as the app.
 */
const log = createLogger("whatsapp");

const T = {
  greeting: { he: "שלום {name} 👋", en: "Hi {name} 👋", ar: "مرحبًا {name} 👋" },
  ready: {
    he: "הכנו עבורך {kind} חדש לפרסום ב-{when}.",
    en: "We prepared a new {kind} for you, scheduled for {when}.",
    ar: "جهّزنا لك {kind} جديدًا للنشر في {when}.",
  },
  options: { he: "1 – אישור\n2 – בקשת שינוי\n3 – דחייה", en: "1 – Approve\n2 – Request change\n3 – Reject", ar: "1 – موافقة\n2 – طلب تعديل\n3 – رفض" },
  approve: { he: "אישור", en: "Approve", ar: "موافقة" },
  change: { he: "בקשת שינוי", en: "Request change", ar: "طلب تعديل" },
  reject: { he: "דחייה", en: "Reject", ar: "رفض" },
  approved: { he: "מעולה! אישרנו ותזמנו את הפרסום ✅", en: "Great! Approved and scheduled ✅", ar: "رائع! تمت الموافقة والجدولة ✅" },
  rejected: { he: "התוכן נדחה. נכין משהו אחר 🙏", en: "Rejected. We'll prepare something else 🙏", ar: "تم الرفض. سنجهّز شيئًا آخر 🙏" },
  askChange: { he: "מה תרצו לשנות? כתבו לנו במילים שלכם ✍️", en: "What would you like to change? Just write it ✍️", ar: "ماذا تريد أن تغيّر؟ اكتب لنا ✍️" },
  changing: { he: "קיבלנו! ה-AI מעדכן ונשלח גרסה חדשה בקרוב 🔄", en: "Got it! The AI is updating — new version coming soon 🔄", ar: "وصلنا! الذكاء الاصطناعي يحدّث وسنرسل نسخة جديدة قريبًا 🔄" },
  nothing: { he: "אין כרגע תוכן שממתין לאישור 🙂", en: "Nothing is waiting for approval right now 🙂", ar: "لا يوجد محتوى بانتظار الموافقة حاليًا 🙂" },
} satisfies Record<string, Record<Locale, string>>;

const KIND: Record<string, Record<Locale, string>> = {
  POST: { he: "פוסט", en: "post", ar: "منشور" },
  CAROUSEL: { he: "קרוסלה", en: "carousel", ar: "كاروسيل" },
  REEL: { he: "Reel", en: "Reel", ar: "ريل" },
  STORY: { he: "סטורי", en: "story", ar: "ستوري" },
};

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");
const digits = (p: string) => p.replace(/[^\d]/g, "");

/**
 * The approval template registered with Meta (one name, one body per language). Meta only lets a business start a
 * conversation with an approved template; free-form messages (media + buttons) are allowed for 24h after the owner
 * last wrote to us. Button order matters: payloads are attached per send in this order.
 * Register with: npm run whatsapp:templates -w @marketmind/services
 */
export const APPROVAL_TEMPLATE = {
  name: process.env.WHATSAPP_APPROVAL_TEMPLATE ?? "content_approval",
  actions: ["approve", "change", "show", "reject"] as const,
  body: {
    he: "שלום {{1}} 👋\nהכנו עבורך {{2}} חדש לפרסום ב-{{3}}:\n\n{{4}}\n\nמה תרצו לעשות?",
    en: "Hi {{1}} 👋\nWe prepared a new {{2}} for you, scheduled for {{3}}:\n\n{{4}}\n\nWhat would you like to do?",
    ar: "مرحبًا {{1}} 👋\nجهّزنا لك {{2}} جديدًا للنشر في {{3}}:\n\n{{4}}\n\nشو بتحب نعمل؟",
  } satisfies Record<Locale, string>,
  buttons: {
    he: ["אישור", "בקשת שינוי", "הצגת התוכן", "דחייה"],
    en: ["Approve", "Request change", "View", "Reject"],
    ar: ["موافقة", "طلب تعديل", "عرض المحتوى", "رفض"],
  } satisfies Record<Locale, string[]>,
  example: {
    he: ["דנה", "פוסט", "יום ה׳, 18 בדצמ׳, 10:00", "קפה חדש בתפריט! בואו לטעום ☕"],
    en: ["Dana", "post", "Thu, 18 Dec, 10:00", "New coffee on the menu! Come taste it ☕"],
    ar: ["رنا", "منشور", "الخميس، 18 ديسمبر، 10:00", "قهوة جديدة عنّا! تعالوا جرّبوها ☕"],
  } satisfies Record<Locale, string[]>,
};

/** Meta allows free-form (non-template) messages for 24h after the user's last message; keep a safety margin. */
const WINDOW_MS = 23 * 3600_000;

async function loadApproval(approvalId: string) {
  return prisma.approval.findUnique({
    where: { id: approvalId },
    include: { contentItem: { include: { business: { include: { members: { where: { role: "OWNER" }, include: { user: true } } } } } }, version: { include: { media: { include: { media: true }, orderBy: { position: "asc" } } } } },
  });
}

export async function sendApprovalRequest(approvalId: string, opts: { forceInteractive?: boolean } = {}): Promise<void> {
  const approval = await loadApproval(approvalId);
  if (!approval || approval.decision !== "PENDING") return;
  const item = approval.contentItem;
  const business = item.business;
  if (!business.whatsappApprovals || !featureEnabled(await getEntitlements(business.id), "feature.whatsapp_approval")) return;
  const owner = business.members[0]?.user;
  const phone = owner?.phone ?? business.whatsapp;
  if (!owner || !phone) return;
  const L = owner.locale;
  const main = approval.version.media.find((m) => m.role === "main")?.media;
  const firstName = owner.name?.split(" ")[0] ?? "";
  const kind = KIND[item.type]![L];
  const when = formatWhen(item.scheduledAt, business.timezone, L);
  const caption = (approval.version.caption ?? "").slice(0, 600);
  const text = [fill(T.greeting[L], { name: firstName }), fill(T.ready[L], { kind, when }), "", caption, "", T.options[L]].join("\n");
  const windowOpen = opts.forceInteractive || (owner.whatsappInboundAt && Date.now() - owner.whatsappInboundAt.getTime() < WINDOW_MS);

  const res = windowOpen
    ? await whatsAppSender().send({
        to: phone,
        text,
        mediaUrl: main ? await mediaUrl(main, 86400) : undefined,
        mediaType: main?.kind === "VIDEO" ? "video" : "image",
        buttons: [
          { id: `approve:${approval.id}`, title: T.approve[L] },
          { id: `change:${approval.id}`, title: T.change[L] },
          { id: `reject:${approval.id}`, title: T.reject[L] },
        ],
      })
    : await whatsAppSender().send({
        to: phone,
        text,
        template: {
          name: APPROVAL_TEMPLATE.name,
          language: L,
          variables: [firstName || "🙂", kind, when, caption || kind],
          buttonPayloads: APPROVAL_TEMPLATE.actions.map((a) => `${a}:${approval.id}`),
        },
      });
  await prisma.approvalMessage.create({ data: { approvalId, author: "SYSTEM", channel: "WHATSAPP", body: text, meta: { waMessageId: res.id, template: !windowOpen } } });
}

const APPROVE_WORDS = /^(1|מאשר|מאשרת|אישור|מאושר|כן|approve|approved|yes|ok|👍|موافق|موافقة|نعم)$/i;
const CHANGE_WORDS = /^(2|שינוי|בקשת שינוי|change|request change|تعديل|طلب تعديل)$/i;
const REJECT_WORDS = /^(3|דחייה|לא|reject|no|رفض|لا)$/i;

export async function handleInbound(msg: WhatsAppInbound): Promise<void> {
  const from = digits(msg.from);
  if (!from) return;
  const user = await prisma.user.findFirst({ where: { status: "ACTIVE", phone: { endsWith: from.slice(-9) } }, include: { memberships: { include: { business: true } } } });
  if (!user) {
    log.warn("inbound.unknown_sender", { from: `…${from.slice(-4)}` });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { whatsappInboundAt: new Date() } });
  const L = user.locale;
  const reply = (text: string) => whatsAppSender().send({ to: msg.from, text }).catch(() => undefined);

  // Explicit button → exact approval; otherwise the most recent pending approval this user can act on.
  const [action, approvalIdFromButton] = (msg.buttonId ?? "").split(":");
  const businessIds = user.memberships.map((m) => m.businessId);
  const approval = await prisma.approval.findFirst({
    where: approvalIdFromButton ? { id: approvalIdFromButton, contentItem: { businessId: { in: businessIds } } } : { decision: { in: ["PENDING", "CHANGES_REQUESTED"] }, contentItem: { businessId: { in: businessIds }, status: { in: ["WAITING_APPROVAL"] } } },
    orderBy: { createdAt: "desc" },
    include: { contentItem: true, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!approval || approval.decision !== "PENDING") {
    await reply(T.nothing[L]);
    return;
  }
  const membership = user.memberships.find((m) => m.businessId === approval.contentItem.businessId)!;
  const actor = { userId: user.id, role: membership.role, businessId: membership.businessId, channel: "WHATSAPP" as const };
  if (!can(membership.role, "content.approve", membership.business)) return;
  const text = (msg.text ?? "").trim();

  const awaitingChangeText = approval.messages[0]?.author === "SYSTEM" && (approval.messages[0]?.meta as { awaitingChange?: boolean } | null)?.awaitingChange;

  if (action === "show") {
    // The template carries only text; now that the owner replied (24h window open), send the media with buttons.
    await sendApprovalRequest(approval.id, { forceInteractive: true });
    return;
  }
  if (action === "approve" || (!awaitingChangeText && APPROVE_WORDS.test(text))) {
    await approveContent(actor, approval.contentItemId);
    await reply(T.approved[L]);
  } else if (action === "reject" || (!awaitingChangeText && REJECT_WORDS.test(text))) {
    await rejectContent(actor, approval.contentItemId, "Rejected via WhatsApp");
    await reply(T.rejected[L]);
  } else if (action === "change" || CHANGE_WORDS.test(text)) {
    await prisma.approvalMessage.create({ data: { approvalId: approval.id, author: "SYSTEM", channel: "WHATSAPP", body: T.askChange[L], meta: { awaitingChange: true } } });
    await reply(T.askChange[L]);
  } else if (text) {
    await requestChanges(actor, approval.contentItemId, text);
    await reply(T.changing[L]);
  }
}
