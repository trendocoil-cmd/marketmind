import { z } from "zod";
import type { ContentGoal, ContentItem, ContentType, ContentVersion } from "@marketmind/db";
import { generateJson } from "../ai/runtime";
import { agentSystemPrompt, spokenDialect, pick, seeded, type BrandBrain } from "./brand";

/**
 * Creative agents: Copywriter (hooks, captions, CTA, hashtags, scripts), Reel Creator (scenes),
 * and the reviser that applies the owner's change requests. Image/video production lives in content/production.ts.
 */

const Score = z.object({
  hook: z.number().int().min(0).max(100),
  visual: z.number().int().min(0).max(100),
  cta: z.number().int().min(0).max(100),
  brandMatch: z.number().int().min(0).max(100),
  potential: z.number().int().min(0).max(100),
});

export const PostCopySchema = z.object({
  hook: z.string().describe("first line that stops the scroll"),
  headline: z.string().describe("short on-image headline, max 8 words"),
  caption: z.string().describe("full Instagram caption including the hook as the first line, line breaks allowed, no hashtags"),
  cta: z.string(),
  hashtags: z.array(z.string()).describe("8-15 relevant hashtags without #"),
  textOverlay: z.string(),
  visualPrompt: z.string().describe("detailed English prompt for an image model: subject, composition, lighting, style, brand colors"),
  altText: z.string(),
  scores: Score,
  rationale: z.string().describe("one sentence: why this should work for this audience"),
  photoRefs: z.array(z.string()).describe("up to 3 refs (e.g. img7) of the owner's files the picture is built on: first the one that really shows what this post is about, then others that help (another product, the place). Empty when none fits or there are none"),
  needsRealMedia: z.boolean().describe("true when the visual must show this business's OWN real things: its app/software screens, its actual products, its place, its team or customers. An AI image of those would be fake."),
});
export type PostCopy = z.infer<typeof PostCopySchema>;

export const ReelScriptSchema = z.object({
  idea: z.string(),
  hook: z.string(),
  durationSec: z.number().int().min(6).max(90),
  scenes: z.array(
    z.object({
      visual: z.string().describe("what we see, ALWAYS in English (it is the brief for the camera / video model): for people say who exactly (woman/man, age, look), where, the one action, and the camera framing"),
      source: z.enum(["uploaded_video", "uploaded_image", "ai_video", "presenter", "card"]).describe("card = the final end card only (real logo + CTA)"),
      mediaRef: z.string().describe("for uploaded_image / uploaded_video: the ref of the owner's file to show (e.g. img3, vid1) — pick the one whose description fits this scene. For ai_video: the owner's real PHOTO the clip brings to life (the very place / product / spot the scene is about). Empty string otherwise"),
      voiceover: z.string(),
      overlay: z.string().describe("on-screen text"),
      durationSec: z.number(),
    }),
  ),
  voiceoverScript: z.string(),
  subtitles: z.array(z.string()),
  musicSuggestion: z.string(),
  cta: z.string(),
  caption: z.string(),
  hashtags: z.array(z.string()),
  thumbnailPrompt: z.string(),
  scores: Score,
});
export type ReelScript = z.infer<typeof ReelScriptSchema>;

export const ReelRevisionSchema = ReelScriptSchema.extend({
  imageEdits: z.array(z.object({
    mediaRef: z.string().describe("the owner's file to edit, e.g. img1"),
    instruction: z.string().describe("precise English edit instruction for an image editor: exactly what to change in the picture (names, texts, services, prices, icons, people), with any new on-screen text written out exactly in the business content language; everything else stays as it is"),
  })).describe("only when the owner asks to change what one of their own pictures/screenshots shows; empty otherwise"),
  changeSummary: z.string().describe("short summary of what changed, in the language of the owner's request"),
  replyToOwner: z.string().describe("one friendly sentence to the owner, in the language of the owner's request, saying exactly what was changed (never claim a change that is not in the script). Plain words only: never mention file refs like img3 or vid1, field names or technical terms"),
});
export type ReelRevision = z.infer<typeof ReelRevisionSchema>;

export const RevisionSchema = z.object({
  hook: z.string(),
  headline: z.string(),
  caption: z.string(),
  cta: z.string(),
  hashtags: z.array(z.string()),
  textOverlay: z.string(),
  visualPrompt: z.string(),
  regenerateVisual: z.boolean().describe("true only if the request asks to change the image/video"),
  ownerMediaRef: z.string().describe("when the picture changes: the ref (e.g. img3) of the owner's file that really shows what the post is about (it becomes the main subject of the new picture); empty string when the picture stays as it is or no file fits"),
  changeSummary: z.string().describe("short summary, in the language of the owner's request, of what changed"),
  replyToOwner: z.string().describe("one friendly sentence to the owner, in the language the owner wrote the request in, saying exactly what changed"),
  scores: Score,
});
export type Revision = z.infer<typeof RevisionSchema>;

const GOAL_GUIDE: Record<ContentGoal, string> = {
  PROMOTE_PRODUCT: "Showcase a specific product/service: benefit first, concrete details, desire, clear next step.",
  EDUCATIONAL: "Teach one useful thing quickly; position the business as the expert; saveable.",
  OFFER: "Present the current offer clearly with urgency — only offers that exist in the Brand Brain.",
  BRAND_AWARENESS: "Introduce who we are and why we're different; memorable, shareable.",
  EVENT: "Announce/promote an event or occasion with date, place and how to join.",
  TESTIMONIAL: "Social proof: a customer story or result (no invented quotes — write it as a template the owner can adjust).",
  BEHIND_THE_SCENES: "Humanise the brand: people, process, craft.",
  ENGAGEMENT: "Spark comments/shares: question, poll-style, relatable moment.",
  OTHER: "Follow the topic.",
};

// ───────────── Fixtures ─────────────

function hashtagsFor(b: BrandBrain): string[] {
  const base = b.profile?.preferredHashtags?.length ? b.profile.preferredHashtags : [];
  const name = b.business.name.replace(/[^\p{L}\p{N}]/gu, "");
  const city = (b.business.city ?? "").replace(/\s+/g, "");
  const extra = pick(b.locale, {
    he: ["עסקיםקטנים", "ממליצים", "איכות", "שירותאישי"],
    en: ["smallbusiness", "shoplocal", "quality", "madewithlove"],
    ar: ["مشاريع_صغيرة", "ننصح_به", "جودة", "خدمة_شخصية"],
  });
  return [...new Set([...base, name, city, ...extra].filter(Boolean))].slice(0, 10);
}

export function postCopyFixture(b: BrandBrain, item: Pick<ContentItem, "topic" | "goal" | "type">, seed: ContentVersion | null): PostCopy {
  const rnd = seeded(`${b.business.id}:${item.topic}:${seed?.number ?? 0}`);
  const topic = item.topic ?? pick(b.locale, { he: "מה שהופך אותנו לשונים", en: "What makes us different", ar: "ما يميزنا" });
  const product = b.products[0]?.name ?? b.services[0]?.name ?? "";
  const cta = seed?.cta || b.profile?.preferredCtas?.[0] || pick(b.locale, { he: "שלחו לנו הודעה עכשיו 📩", en: "Send us a DM now 📩", ar: "راسلونا الآن 📩" });
  const hook = seed?.hook || pick(b.locale, { he: `${topic} — ככה עושים את זה נכון`, en: `${topic} — here's how to get it right`, ar: `${topic} — هكذا تفعلها بشكل صحيح` });
  const caption = pick(b.locale, {
    he: `${hook}\n\nב${b.business.name} אנחנו מאמינים שכל לקוח מגיע לו את הטוב ביותר${product ? ` — ולכן ${product} שלנו נעשה בדיוק ובאהבה` : ""}.\n\n✔️ יחס אישי\n✔️ איכות בלי פשרות\n✔️ ${b.business.city ? `ממש כאן ב${b.business.city}` : "קרוב אליכם"}\n\n${cta}`,
    en: `${hook}\n\nAt ${b.business.name} we believe every customer deserves the best${product ? ` — that's why our ${product} is made with care and precision` : ""}.\n\n✔️ Personal attention\n✔️ No-compromise quality\n✔️ ${b.business.city ? `Right here in ${b.business.city}` : "Close to you"}\n\n${cta}`,
    ar: `${hook}\n\nفي ${b.business.name} نؤمن أن كل زبون يستحق الأفضل${product ? ` — لذلك نصنع ${product} بعناية ودقة` : ""}.\n\n✔️ اهتمام شخصي\n✔️ جودة بلا تنازلات\n✔️ ${b.business.city ? `هنا في ${b.business.city}` : "قريب منك"}\n\n${cta}`,
  });
  const r = (min: number) => Math.round(min + rnd() * (95 - min));
  return {
    hook,
    headline: topic.split(/[—:,.]/)[0]!.trim().split(" ").slice(0, 7).join(" "),
    caption,
    cta,
    hashtags: hashtagsFor(b),
    textOverlay: topic.split(/[—:]/)[0]!.trim(),
    visualPrompt: `Bright, premium Instagram ${item.type === "STORY" ? "story" : "post"} photo for ${b.business.name}, a ${b.business.industry ?? "local"} business: ${topic}. ${product ? `Feature ${product}.` : ""} Natural light, clean composition, brand colors ${(b.profile?.brandColors ?? []).join(", ") || "purple and pink accents"}, ${b.profile?.visualStyle ?? "modern minimal"} style.`,
    altText: `${b.business.name}: ${topic}`,
    scores: { hook: r(70), visual: r(65), cta: r(72), brandMatch: r(80), potential: r(68) },
    needsRealMedia: false,
    photoRefs: [],
    rationale: pick(b.locale, { he: "שילוב של ערך אמיתי, יחס אישי וקריאה ברורה לפעולה.", en: "Combines real value, a personal touch and a clear call to action.", ar: "يجمع بين قيمة حقيقية ولمسة شخصية ودعوة واضحة للتواصل." }),
  };
}

export function reelFixture(b: BrandBrain, item: Pick<ContentItem, "topic" | "goal">, seed: ContentVersion | null, hasUploads: boolean, targetSec = 15): ReelScript {
  const post = postCopyFixture(b, { ...item, type: "REEL" }, seed);
  const src = hasUploads ? "uploaded_video" : "ai_video";
  const s = (he: string, en: string, ar: string) => pick(b.locale, { he, en, ar });
  const scenes = [
    { visual: s("קלוז-אפ דינמי — פתיחה חזקה", "Dynamic close-up — strong opening", "لقطة قريبة ديناميكية — افتتاحية قوية"), source: src as "uploaded_video" | "ai_video", voiceover: post.hook, overlay: post.headline, durationSec: 3, mediaRef: "" },
    { visual: s("התהליך / המוצר בפעולה", "The process / product in action", "العملية / المنتج أثناء العمل"), source: src as "uploaded_video" | "ai_video", voiceover: s("ככה זה נראה אצלנו, כל יום.", "This is what it looks like here, every day.", "هكذا يبدو الأمر عندنا كل يوم."), overlay: s("מאחורי הקלעים", "Behind the scenes", "خلف الكواليس"), durationSec: 5, mediaRef: "" },
    { visual: s("לקוח מרוצה / תוצאה סופית", "Happy customer / final result", "زبون سعيد / النتيجة النهائية"), source: src as "uploaded_video" | "ai_video", voiceover: s("והתוצאה מדברת בעד עצמה.", "And the result speaks for itself.", "والنتيجة تتحدث عن نفسها."), overlay: "✨", durationSec: 4, mediaRef: "" },
    { visual: s("לוגו + קריאה לפעולה", "Logo + call to action", "الشعار + دعوة للتواصل"), source: "card" as const, voiceover: post.cta, overlay: post.cta, durationSec: 3, mediaRef: "" },
  ];
  return {
    idea: s(`Reel קצר שמראה את ${item.topic ?? "העסק"} מקרוב`, `A short Reel showing ${item.topic ?? "the business"} up close`, `ريل قصير يُظهر ${item.topic ?? "المشروع"} عن قرب`),
    hook: post.hook,
    durationSec: targetSec,
    // Same four beats, stretched to the requested length.
    scenes: scenes.map((x) => ({ ...x, durationSec: Math.round((x.durationSec * targetSec) / 15) })),
    voiceoverScript: scenes.map((x) => x.voiceover).join(" "),
    subtitles: scenes.map((x) => x.voiceover),
    musicSuggestion: s("ביט אופטימי וקליל (Upbeat pop, 110 BPM)", "Light upbeat pop, ~110 BPM", "إيقاع خفيف ومتفائل (~110 BPM)"),
    cta: post.cta,
    caption: post.caption,
    hashtags: [...post.hashtags, "reels"],
    thumbnailPrompt: post.visualPrompt,
    scores: post.scores,
  };
}

// ───────────── Agents ─────────────

function itemBrief(item: Pick<ContentItem, "type" | "goal" | "topic" | "pillar" | "scheduledAt">, seed: ContentVersion | null) {
  return `Content type: ${item.type}. Goal: ${item.goal ?? "OTHER"} — ${GOAL_GUIDE[item.goal ?? "OTHER"]}
Topic: ${item.topic ?? "choose the strongest topic for this business"}. Content pillar: ${item.pillar ?? "-"}.
${item.scheduledAt ? `Publishing date: ${item.scheduledAt.toISOString().slice(0, 10)}.` : ""}
${seed ? `Planner's notes — hook idea: "${seed.hook ?? ""}", caption idea: "${seed.caption ?? ""}", CTA: "${seed.cta ?? ""}", media idea: "${seed.visualPrompt ?? ""}".` : ""}`;
}

export async function writePostCopy(b: BrandBrain, item: ContentItem, seed: ContentVersion | null, agentRunId?: string, extraInstruction?: string, catalog = ""): Promise<PostCopy> {
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "COPYWRITER", operation: "content.post", agentRunId, credit: { op: "text.caption" } },
    {
      system: agentSystemPrompt("Copywriter", b),
      prompt: `Write an Instagram ${item.type === "CAROUSEL" ? "carousel post (caption + the slide ideas, in order, in textOverlay separated by ' | ')" : item.type === "STORY" ? "story (very short text, interactive feel)" : "feed post"}.
${itemBrief(item, seed)}
${extraInstruction ? `Owner instruction: ${extraInstruction}` : ""}
Score the result honestly 0-100 (hook strength, visual potential, CTA clarity, brand match, engagement potential).
The owner's files (ref (kind): what it shows):
${catalog || "(none)"}
The picture: a designer builds a new, finished picture FROM the owner's files you name in photoRefs, keeping their real products and place true to life. Choose by the descriptions: the file must show what the caption talks about (a post about ribs needs ribs, never the storefront). Files marked "reference only" are never the main subject, they only show how the place looks. Files marked "already used" are for when nothing else fits.
visualPrompt describes that finished picture in English: the subject from the first file, the angle, the light, the surface and setting, the mood. Displays and shelves in it are never empty.
Visual honesty: never invent this business's own app/software screens, products, place, team or customers without a file that shows them. If the idea needs them set needsRealMedia=true and name the files in photoRefs. Otherwise needsRealMedia=false and visualPrompt may be an illustrative scene.`,
      schema: PostCopySchema,
      schemaName: "post_copy",
    },
    () => postCopyFixture(b, item, seed),
  );
  return data;
}

export const CarouselPlanSchema = z.object({
  slides: z.array(z.object({
    headline: z.string().describe("the slide's big on-image text, max 7 words"),
    body: z.string().describe("one short supporting line under it, max 14 words; empty string for none"),
    mediaRef: z.string().describe("imgN of the owner's real screenshot/photo this slide shows, or empty string for a text-only slide"),
  })).min(3).max(8),
  closingLine: z.string().describe("short line for the final logo slide (above the CTA button), max 6 words"),
});
export type CarouselPlan = z.infer<typeof CarouselPlanSchema>;

/** Text-only fallback plan (no AI provider): the cover, the slide headlines from textOverlay, and the CTA. */
export function carouselPlanFixture(copy: Pick<PostCopy, "hook" | "headline" | "textOverlay" | "cta">): CarouselPlan {
  const heads = copy.textOverlay.split("|").map((t) => t.trim()).filter(Boolean);
  const slides = [copy.headline || copy.hook, ...heads].filter((t, i, l) => t && l.indexOf(t) === i).slice(0, 7).map((headline) => ({ headline, body: "", mediaRef: "" }));
  while (slides.length < 3) slides.push({ headline: slides.length === 1 ? copy.hook : copy.cta, body: "", mediaRef: "" });
  return { slides, closingLine: copy.headline };
}

/** Designer: splits a carousel into its slides, choosing which of the owner's real images each slide shows. */
export async function writeCarouselPlan(b: BrandBrain, item: ContentItem, copy: Pick<PostCopy, "hook" | "headline" | "caption" | "cta" | "textOverlay">, catalog: string, agentRunId?: string, extraInstruction?: string): Promise<CarouselPlan> {
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "COPYWRITER", operation: "content.carousel", agentRunId },
    {
      system: agentSystemPrompt("Copywriter", b, "- You are a senior social designer planning the slides of an Instagram carousel."),
      prompt: `Plan the slides of this Instagram carousel (4:5, swiped one by one).
Post: ${JSON.stringify({ topic: item.topic ?? item.title, hook: copy.hook, headline: copy.headline, caption: copy.caption, cta: copy.cta, slideIdeas: copy.textOverlay })}
Rules:
- Slide 1 is the cover: the hook, big and short, makes people swipe.
- Then one idea per slide in a logical order (e.g. step 1, step 2...). 3-7 slides in total.
- Do NOT add a final call-to-action / logo slide: it is added automatically (write its line in closingLine).
- Text is short and readable on a phone. Same language as the caption.
- The owner's real files are below. When a slide is about their product / app screen / place, set mediaRef to the file whose description really shows it (each file at most once). Never claim a file shows something it doesn't. Other slides are text-only (mediaRef "").
Owner's files:
${catalog || "(none)"}
${extraInstruction ? `\n${extraInstruction}` : ""}`,
      schema: CarouselPlanSchema,
      schemaName: "carousel_plan",
    },
    () => carouselPlanFixture(copy),
  );
  return data;
}

/** Spoken words in a script (delivery tags excluded): ~2.4 words a second is a natural pace. */
export function spokenWords(script: Pick<ReelScript, "scenes">): number {
  return script.scenes.reduce((a, s) => a + s.voiceover.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean).length, 0);
}

export async function writeReelScript(b: BrandBrain, item: ContentItem, seed: ContentVersion | null, uploads: { images: number; videos: number; targetSec?: number; catalog?: string }, agentRunId?: string, extraInstruction?: string): Promise<ReelScript> {
  const target = uploads.targetSec ?? 30;
  const budget = Math.round(target * 2.1);
  const maxScenes = Math.max(3, Math.round(target / 4.5));
  const first = await draftReelScript(b, item, seed, uploads, target, budget, maxScenes, agentRunId, extraInstruction);
  // The narration sets the Reel's real length: a script far over budget is tightened once (same idea, fewer words).
  if (spokenWords(first) <= budget * 1.2 && first.scenes.length <= maxScenes + 1) return first;
  return draftReelScript(b, item, seed, uploads, target, budget, maxScenes, agentRunId,
    `${extraInstruction ? `${extraInstruction}\n` : ""}Your previous draft was too long (${spokenWords(first)} spoken words, ${first.scenes.length} scenes). Keep the same idea and the best lines, but cut to at most ${budget} words and ${maxScenes} scenes.`);
}

/** How a Reel is built (sources, honesty, design, voice): shared by the writer and the editor. */
function reelSceneRules(b: BrandBrain): string {
  return `Scene sources:
- "uploaded_video"/"uploaded_image": the owner's real media (only when it exists). The only way to show this business's own app/software screens, real products, place or team.
- "ai_video": generated footage (costly: AT MOST 3 ai_video scenes per Reel; every other scene uses the owner's media or the end card). It is animated FROM one of the owner's real photos (set mediaRef to the photo whose description shows exactly that spot: the counter, the storefront, the dish), so the place in the clip is their real place. Without a fitting photo an ai_video may only show a generic moment (hands, a customer's face, a phone face-down), never this business's place, products or team. Only for people / places / moments (e.g. an empty treatment room, a therapist glancing at the clock). It can't show screens, logos or readable text, and must never stand in for this business's own product or app: describe phones from the back or face-down, never their screen. Keep each shot physically simple and natural (one action, real-world logic: a phone at the ear shows its back). The people fit the audience and the story (e.g. a nail salon: women), and the same person looks the same in every scene.
- Files marked "reference only" (an empty shop, the building) are never shown and never animated: they only tell you what the place looks like.
- "card": ONLY the final scene (end card: the real logo + the CTA). Never use plain text slides anywhere else: every other scene shows something real — the owner's screens/photos for the product, "ai_video" for people and moments.
- "presenter": only if the topic needs someone talking to camera.
Write like a senior motion designer: a strong visual hook, one idea per scene, varied shots, overlays short and readable, every scene earning its place.
Voiceover: ${spokenDialect(b)}, the same dialect in every scene. It is one person talking naturally to a friend, warm and sensitive, not an ad being read: short spoken phrases, natural rhythm, a real reaction here and there; no slogans, no announcer tone. You may add at most two ElevenLabs delivery tags in square brackets where they help (e.g. [warmly], [softly], [light laugh]); they are spoken as delivery, never shown.
Overlays and subtitles use the same dialect.`;
}

async function draftReelScript(b: BrandBrain, item: ContentItem, seed: ContentVersion | null, uploads: { images: number; videos: number; catalog?: string }, target: number, budget: number, maxScenes: number, agentRunId?: string, extraInstruction?: string): Promise<ReelScript> {
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "REEL_CREATOR", operation: "content.reelScript", agentRunId, credit: { op: "text.caption", units: 2 } },
    {
      system: agentSystemPrompt("Reel Creator", b, "- Reels: hook in the first 1.5 seconds, subtitles on every line, end with the CTA. Each scene is one continuous shot of 3-8 seconds; its voiceover must be speakable in that time (about 2.5 words per second)."),
      prompt: `Write an Instagram Reel of about ${target} seconds in total (scene durations must add up to ${target} ± 3 seconds), in at most ${maxScenes} scenes.
Hard limit: the whole voiceover is at most ${budget} spoken words (it is spoken at a natural pace, ~2.4 words a second, and the end card and pauses need time too); the narration decides the real length, so every word must earn its place.
${itemBrief(item, seed)}
Available owner media: ${uploads.videos} real videos, ${uploads.images} real photos/screenshots.${uploads.videos + uploads.images === 0 ? " There are NO real photos or screenshots: never plan an \"uploaded_video\"/\"uploaded_image\" scene." : ""}
${uploads.catalog ? `The owner's files (ref (kind): what it shows):\n${uploads.catalog}\nScreens (mobile_screen/desktop_screen/mockup) are shown as a designed product shot: inside a phone/browser on the brand backdrop with the overlay as a bold headline above it — the strongest way to show the product. Use each file at most once, pick the one that matches what the voiceover says, and give it as mediaRef.` : ""}
${reelSceneRules(b)}
${extraInstruction ? `Owner instruction: ${extraInstruction}` : ""}`,
      schema: ReelScriptSchema,
      schemaName: "reel_script",
    },
    () => reelFixture(b, item, seed, uploads.videos > 0, target),
  );
  return data;
}

const QUICK_TWEAKS: Record<string, string> = {
  shorter: "Make the caption noticeably shorter and punchier.",
  longer: "Make the caption longer and richer with more useful detail.",
  professional: "Make the tone more professional and authoritative.",
  funny: "Make it funnier and more playful while staying on-brand.",
  luxury: "Make it feel more premium and luxurious.",
  regenerate: "Write a completely different take on the same topic.",
  new_visual: "Keep the text; create a new visual concept (set regenerateVisual=true).",
  change_style: "Change the visual style to something fresher (set regenerateVisual=true).",
};

export function quickTweakInstruction(key: string): string | null {
  return QUICK_TWEAKS[key] ?? null;
}

/**
 * Reel editor: applies the owner's change request to the Reel itself (scenes, which real screenshot each scene
 * shows, voiceover, overlays), keeping every scene that was not asked about exactly as it is.
 */
export async function reviseReelScript(b: BrandBrain, item: ContentItem, current: ContentVersion, request: string, catalog: string, agentRunId?: string): Promise<ReelRevision> {
  const script = (current.script ?? {}) as { scenes?: unknown[]; voiceover?: string; music?: string; durationSec?: number };
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "REEL_CREATOR", operation: "content.reelRevise", agentRunId, credit: { op: "text.revision" } },
    {
      system: agentSystemPrompt("Reel Creator", b, "- You are editing an existing Reel after feedback from the business owner. Change only what was asked; keep everything else identical."),
      prompt: `Current Reel:
${JSON.stringify({ hook: current.hook, caption: current.caption, cta: current.cta, hashtags: current.hashtags, music: script.music, durationSec: script.durationSec, scenes: script.scenes })}

The owner's files (ref (kind): what it shows):
${catalog || "(none)"}

Owner's request: "${request}"

Return the whole Reel with the request applied. Scenes the request does not touch must stay byte-for-byte identical (same source, mediaRef, visual, voiceover, overlay, durationSec) so their footage can be reused. When the owner says a screen/photo is wrong, pick the file from the list whose description really matches (by mediaRef).
When the owner asks to adapt or change what one of their own pictures shows (e.g. turn a barbershop booking page into a nail salon's, change a name, service or price), you CAN edit it: keep that scene on the same mediaRef and add an imageEdits entry for that file. Never drop the owner's screen for AI footage because it shows the wrong thing: edit it instead. replyToOwner must say exactly what will be edited.
What you can change here: the scenes (which shot or file, the order, the length), on-screen texts, the voiceover, the caption, the hashtags, the music brief and edits to the owner's pictures. You can NOT change the Reel's visual design (backgrounds, fonts, colours, frames, layout of the screen scenes): that comes from the brand's own look. If the owner asks for a design change, leave the scenes as they are and say honestly in replyToOwner that the design cannot be changed from this chat and that you passed the request on; never claim or describe a change you did not make.
${reelSceneRules(b)}`,
      schema: ReelRevisionSchema,
      schemaName: "reel_revision",
    },
    () => ({ ...reelFixture(b, item, current, false, script.durationSec ?? 30), imageEdits: [], changeSummary: request, replyToOwner: "OK" }),
  );
  return data;
}

export async function reviseContent(b: BrandBrain, item: ContentItem, current: ContentVersion, request: string, agentRunId?: string, catalog = "", imageCount?: number): Promise<Revision> {
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "COPYWRITER", operation: "content.revise", agentRunId, credit: { op: "text.revision" } },
    {
      system: agentSystemPrompt("Copywriter", b, "- You are revising existing content after feedback from the business owner. Change only what was asked; keep everything else."),
      prompt: `Current ${item.type} content:
${JSON.stringify({ hook: current.hook, headline: current.headline, caption: current.caption, cta: current.cta, hashtags: current.hashtags, textOverlay: current.textOverlay, visualPrompt: current.visualPrompt, script: current.script })}

${imageCount === undefined ? "" : `Images actually attached to this content right now: ${imageCount}. This is the truth about what will be published: never tell the owner it has more slides, pages or images than that, even if the caption or the plan describes more.\n`}
Owner's request: "${request}"

The owner's files (ref (kind): what it shows):
${catalog || "(none)"}

Apply the request. If it asks to change the picture/video/visual style set regenerateVisual=true and update visualPrompt.
A new picture is designed FROM the owner's real file: set ownerMediaRef to the file whose description matches the post, and describe the finished picture (subject, angle, light, setting) in visualPrompt, including what the owner asked for. Never choose a file marked "reference only" (e.g. an empty shop) unless the owner asks for that photo. If no file matches, leave it empty and say so in replyToOwner.
Screenshots are placed on the brand's own backdrop; that backdrop, the logo mark and the fonts cannot be changed from here: never claim you changed them. Never mention file refs or technical terms in replyToOwner.`,
      schema: RevisionSchema,
      schemaName: "revision",
    },
    () => {
      const lower = request.toLowerCase();
      const wantsVisual = /תמונ|ויזואל|צבע|image|photo|picture|visual|video|style|صورة|فيديو|لون/.test(lower);
      const shorter = /קצר|short|قصير/.test(lower);
      const caption = shorter ? (current.caption ?? "").split("\n").slice(0, 3).join("\n") : `${current.caption ?? ""}`;
      return {
        hook: /כותרת|משפט הראשון|headline|first line|hook|عنوان|الجملة الأولى/.test(lower)
          ? pick(b.locale, { he: `חדש: ${current.hook ?? ""}`.trim(), en: `New: ${current.hook ?? ""}`.trim(), ar: `جديد: ${current.hook ?? ""}`.trim() })
          : current.hook ?? "",
        headline: current.headline ?? "",
        caption,
        cta: current.cta ?? "",
        hashtags: current.hashtags,
        textOverlay: current.textOverlay ?? "",
        visualPrompt: wantsVisual ? `${current.visualPrompt ?? ""} — alternative composition, fresh angle` : current.visualPrompt ?? "",
        regenerateVisual: wantsVisual,
        ownerMediaRef: "",
        changeSummary: pick(b.locale, { he: `עודכן לפי הבקשה: "${request}"`, en: `Updated per request: "${request}"`, ar: `تم التحديث حسب الطلب: "${request}"` }),
        replyToOwner: pick(b.locale, { he: "עדכנתי! הנה הגרסה החדשה לאישורך 👇", en: "Done! Here's the new version for your approval 👇", ar: "تم! إليك النسخة الجديدة لموافقتك 👇" }),
        scores: { hook: 82, visual: 78, cta: 80, brandMatch: 88, potential: 76 },
      };
    },
  );
  return data;
}

export function aspectFor(type: ContentType): "1:1" | "4:5" | "9:16" {
  return type === "REEL" || type === "STORY" ? "9:16" : "4:5";
}
