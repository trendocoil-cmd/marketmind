import { DEFAULT_PLANS } from "@marketmind/core";
import { prisma } from "../src/index";

/** Idempotent seed: plans + limits, AI provider rows (mock), credit packs, default settings, FAQ. */
async function main() {
  for (const [i, p] of DEFAULT_PLANS.entries()) {
    const plan = await prisma.plan.upsert({
      where: { key: p.key },
      create: {
        key: p.key,
        name: p.name.en,
        nameI18n: p.name,
        features: p.features,
        monthlyPrice: p.monthlyPrice,
        yearlyPrice: p.yearlyPrice,
        isPopular: p.isPopular ?? false,
        sortOrder: i,
        generationCredits: p.credits.generation,
        imageCredits: p.credits.image,
        videoCredits: p.credits.video,
      },
      update: {}, // never overwrite prices an admin has edited
    });
    for (const [key, value] of Object.entries(p.limits)) {
      await prisma.planLimit.upsert({
        where: { planId_key: { planId: plan.id, key } },
        create: { planId: plan.id, key, value: value ?? 0 },
        update: {},
      });
    }
  }

  for (const kind of ["TEXT", "IMAGE", "VIDEO", "VOICE", "PRESENTER"] as const) {
    await prisma.aIProvider.upsert({
      where: { kind_key: { kind, key: "mock" } },
      create: { kind, key: "mock", name: `Mock ${kind.toLowerCase()} (development)`, priority: 1000 },
      update: {},
    });
  }

  const packs = [
    { key: "gen_200", type: "GENERATION" as const, amount: 200, price: 4900, name: { he: "200 קרדיטים ליצירה", en: "200 generation credits", ar: "200 رصيد إنشاء" } },
    { key: "img_30", type: "IMAGE" as const, amount: 30, price: 6900, name: { he: "30 תמונות AI", en: "30 AI images", ar: "30 صورة ذكاء اصطناعي" } },
    { key: "vid_60", type: "VIDEO" as const, amount: 60, price: 14900, name: { he: "60 שניות וידאו AI", en: "60s of AI video", ar: "60 ثانية فيديو" } },
  ];
  for (const p of packs) {
    await prisma.creditPack.upsert({ where: { key: p.key }, create: p, update: {} });
  }

  await prisma.appSetting.upsert({
    where: { key: "trial" },
    create: { key: "trial", value: { mode: "days", days: 7, freePosts: 1, freeReels: 1, requireCard: false } },
    update: {},
  });

  if ((await prisma.faqItem.count()) === 0) {
    await prisma.faqItem.createMany({
      data: [
        {
          sortOrder: 0,
          question: { he: "האם התוכן מתפרסם בלי אישור שלי?", en: "Is anything published without my approval?", ar: "هل يُنشر أي محتوى دون موافقتي؟" },
          answer: {
            he: "לא. כל תוכן נשלח אליך לאישור, ורק אחרי שתאשר הוא מתוזמן ומתפרסם.",
            en: "No. Every piece is sent to you for approval, and only after you approve is it scheduled and published.",
            ar: "لا. يُرسل كل محتوى إليك للموافقة، ولا يُجدول ويُنشر إلا بعد موافقتك.",
          },
        },
        {
          sortOrder: 1,
          question: { he: "האם צריך לתת את הסיסמה של האינסטגרם?", en: "Do I need to share my Instagram password?", ar: "هل أحتاج لمشاركة كلمة مرور إنستغرام؟" },
          answer: {
            he: "אף פעם. החיבור נעשה דרך ההתחברות הרשמית של Meta, ואפשר לנתק בכל רגע.",
            en: "Never. You connect through Meta's official login and can disconnect anytime.",
            ar: "أبدًا. يتم الربط عبر تسجيل الدخول الرسمي من Meta ويمكنك فصله في أي وقت.",
          },
        },
      ],
    });
  }

  // Super Admin: sign up normally with this email, then re-run the seed (no passwords live in code or env).
  const adminEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail) {
    const promoted = await prisma.user.updateMany({ where: { email: adminEmail }, data: { systemRole: "SUPER_ADMIN" } });
    console.log(promoted.count ? `✔ ${adminEmail} is now SUPER_ADMIN` : `ℹ SUPER_ADMIN_EMAIL=${adminEmail} has no account yet — sign up, then run the seed again`);
  }

  console.log("✔ Seed complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
