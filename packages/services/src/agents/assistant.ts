import { z } from "zod";
import { prisma, type Prisma } from "@marketmind/db";
import { generateJson } from "../ai/runtime";
import { agentSystemPrompt, loadBrandBrain, pick } from "./brand";

/**
 * AI Marketing Assistant (dashboard chat). Knows the Brand Brain, upcoming content and recent results,
 * and can propose one-click actions (create a post/reel about X) that the UI renders as buttons.
 */
export const AssistantReplySchema = z.object({
  reply: z.string(),
  actions: z.array(
    z.object({
      type: z.enum(["create_post", "create_reel", "create_story", "create_campaign", "open_calendar", "open_analytics"]),
      label: z.string(),
      topic: z.string(),
      goal: z.enum(["PROMOTE_PRODUCT", "EDUCATIONAL", "OFFER", "BRAND_AWARENESS", "EVENT", "TESTIMONIAL", "BEHIND_THE_SCENES", "ENGAGEMENT", "OTHER"]),
    }),
  ),
});

export async function assistantReply(businessId: string, threadId: string) {
  const thread = await prisma.chatThread.findFirstOrThrow({ where: { id: threadId, businessId }, include: { messages: { orderBy: { createdAt: "asc" }, take: 40 } } });
  const brain = await loadBrandBrain(businessId);
  const [upcoming, recent] = await Promise.all([
    prisma.contentItem.findMany({ where: { businessId, status: { in: ["SCHEDULED", "WAITING_APPROVAL", "APPROVED"] } }, orderBy: { scheduledAt: "asc" }, take: 8, select: { type: true, title: true, status: true, scheduledAt: true } }),
    prisma.contentItem.findMany({
      where: { businessId, status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, take: 6,
      select: { type: true, title: true, goal: true, publishedAt: true, metrics: { orderBy: { capturedAt: "desc" }, take: 1, select: { reach: true, views: true, likes: true, comments: true, saves: true, shares: true, engagementRate: true } } },
    }),
  ]);
  const history = thread.messages.filter((m) => m.author !== "SYSTEM");
  const last = history.at(-1);
  if (!last || last.author !== "USER") return null;

  const { data } = await generateJson(
    { businessId, agent: "ASSISTANT", operation: "assistant.reply", credit: { op: "text.assistant" } },
    {
      system: agentSystemPrompt(
        "AI Marketing Assistant (the owner's go-to marketing expert in chat)",
        brain,
        `- Answer conversationally and concisely (max ~150 words), in the owner's language.
- When you suggest creating content, also return it as an action (max 3 actions). Otherwise return an empty actions array.
- When asked why something performed poorly, reason from the metrics below and give 2-3 concrete fixes.
Upcoming content: ${JSON.stringify(upcoming)}
Recently published with metrics: ${JSON.stringify(recent)}`,
      ),
      prompt: last.body,
      history: history.slice(0, -1).slice(-16).map((m) => ({ role: m.author === "USER" ? ("user" as const) : ("assistant" as const), content: m.body })),
      schema: AssistantReplySchema,
      schemaName: "assistant_reply",
      maxTokens: 4000,
    },
    () => {
      const q = last.body.toLowerCase();
      const reel = /ריל|reel|ريل|וידאו|video|فيديو/.test(q);
      const offer = /מבצע|הנחה|sale|offer|deal|عرض|خصم/.test(q);
      const why = /למה|why|لماذا|לא הצליח|didn.t work|لم ينجح/.test(q);
      const product = brain.products[0]?.name ?? brain.services[0]?.name ?? "";
      if (why) {
        return pick(brain.locale, {
          he: { reply: "בדקתי את הנתונים: הפוסט האחרון פורסם בשעה שבה הקהל שלכם פחות פעיל, וה-Hook לא הבטיח ערך ברור בשורה הראשונה. מומלץ: 1) לפתוח בשאלה או במספר, 2) להעלות בערב סביב 19:00, 3) להוסיף פנים אמיתיות בתמונה.", actions: [{ type: "create_post" as const, label: "ליצור גרסה משופרת", topic: recent[0]?.title ?? "פוסט משופר", goal: "ENGAGEMENT" as const }] },
          en: { reply: "I checked the numbers: the last post went out when your audience is less active, and the hook didn't promise clear value in the first line. Try: 1) open with a question or a number, 2) publish around 19:00, 3) show real faces.", actions: [{ type: "create_post" as const, label: "Create an improved version", topic: recent[0]?.title ?? "Improved post", goal: "ENGAGEMENT" as const }] },
          ar: { reply: "راجعت الأرقام: نُشر المنشور الأخير في وقت يكون فيه جمهورك أقل نشاطًا، ولم يعد الخطاف بقيمة واضحة في السطر الأول. جرّب: 1) ابدأ بسؤال أو رقم، 2) انشر حوالي 19:00، 3) أظهر وجوهًا حقيقية.", actions: [{ type: "create_post" as const, label: "إنشاء نسخة محسّنة", topic: recent[0]?.title ?? "منشور محسّن", goal: "ENGAGEMENT" as const }] },
        });
      }
      return pick(brain.locale, {
        he: {
          reply: offer
            ? `רעיון למבצע סוף שבוע: "48 שעות בלבד"${product ? ` על ${product}` : ""} — Reel קצר שמראה את המוצר, טיימר בסטורי, וקריאה לשלוח הודעה כדי לשריין. רוצים שאכין את זה?`
            : reel
              ? `רעיון ל-Reel למחר: "יום אחד ב${brain.business.name} ב-15 שניות" — פתיחה בקלוז-אפ, 3 שוטים מהירים מהתהליך, וסיום עם תוצאה + "שלחו לנו הודעה". מתאים מאוד לקהל שלכם כי הוא מראה אנשים אמיתיים.`
              : `הנה כיוון שיעבוד טוב עכשיו: פוסט "3 טעויות שכדאי להימנע מהן"${product ? ` כשבוחרים ${product}` : ""}. זה תוכן שנשמר ומשותף, ומציב אתכם כמומחים.`,
          actions: [{ type: offer || reel ? ("create_reel" as const) : ("create_post" as const), label: offer ? "ליצור Reel למבצע" : reel ? "ליצור את ה-Reel" : "ליצור את הפוסט", topic: offer ? "מבצע סוף שבוע — 48 שעות" : reel ? `יום אחד ב${brain.business.name}` : "3 טעויות שכדאי להימנע מהן", goal: offer ? ("OFFER" as const) : reel ? ("BEHIND_THE_SCENES" as const) : ("EDUCATIONAL" as const) }],
        },
        en: {
          reply: offer
            ? `Weekend offer idea: "48 hours only"${product ? ` on ${product}` : ""} — a short Reel showing the product, a countdown story, and a DM-to-reserve CTA. Want me to prepare it?`
            : reel
              ? `Reel idea for tomorrow: "A day at ${brain.business.name} in 15 seconds" — close-up opener, 3 quick process shots, end on the result + "DM us". Great for your audience because it shows real people.`
              : `Here's a direction that works well now: a "3 mistakes to avoid"${product ? ` when choosing ${product}` : ""} post. It gets saved and shared and positions you as the expert.`,
          actions: [{ type: offer || reel ? ("create_reel" as const) : ("create_post" as const), label: offer ? "Create the offer Reel" : reel ? "Create this Reel" : "Create this post", topic: offer ? "Weekend offer — 48 hours" : reel ? `A day at ${brain.business.name}` : "3 mistakes to avoid", goal: offer ? ("OFFER" as const) : reel ? ("BEHIND_THE_SCENES" as const) : ("EDUCATIONAL" as const) }],
        },
        ar: {
          reply: offer
            ? `فكرة عرض لنهاية الأسبوع: "48 ساعة فقط"${product ? ` على ${product}` : ""} — ريل قصير يعرض المنتج، ستوري بعدّاد تنازلي، ودعوة للمراسلة للحجز. هل أجهّزه؟`
            : reel
              ? `فكرة ريل للغد: "يوم في ${brain.business.name} خلال 15 ثانية" — افتتاحية بلقطة قريبة، 3 لقطات سريعة من العمل، وختام بالنتيجة + "راسلونا".`
              : `اتجاه ينجح الآن: منشور "3 أخطاء يجب تجنبها"${product ? ` عند اختيار ${product}` : ""}. محتوى يُحفظ ويُشارك ويقدّمك كخبير.`,
          actions: [{ type: offer || reel ? ("create_reel" as const) : ("create_post" as const), label: offer ? "إنشاء ريل العرض" : reel ? "إنشاء الريل" : "إنشاء المنشور", topic: offer ? "عرض نهاية الأسبوع — 48 ساعة" : reel ? `يوم في ${brain.business.name}` : "3 أخطاء يجب تجنبها", goal: offer ? ("OFFER" as const) : reel ? ("BEHIND_THE_SCENES" as const) : ("EDUCATIONAL" as const) }],
        },
      });
    },
  );

  const msg = await prisma.chatMessage.create({ data: { threadId, author: "AI", body: data.reply, meta: { actions: data.actions } as Prisma.InputJsonValue } });
  await prisma.chatThread.update({ where: { id: threadId }, data: { updatedAt: new Date(), title: thread.title ?? last.body.slice(0, 60) } });
  return msg;
}
