import { z } from "zod";

/**
 * Creative direction per industry: what a senior social creative director at a top agency knows about
 * each kind of business — which content works, which shots to use, how the Instagram grid should look.
 *
 * Two layers:
 * 1. A built-in expert playbook per vertical (detected from the category + name/description), always on.
 * 2. A per-business Creative Playbook written by the Creative Director agent (its specialties, pillars,
 *    signature series, grid look), stored on BusinessProfile.creativePlaybook. When present it wins.
 *
 * Pure module (no DB, no brand.ts import) so brandContext() can include it in every agent's prompt.
 */

export type Vertical =
  | "restaurant" | "bakery_sweets" | "butcher_food_shop" | "beauty_salon" | "barber" | "clinic" | "dental"
  | "fitness" | "fashion_retail" | "retail" | "ecommerce" | "real_estate" | "law_firm" | "accounting"
  | "consulting" | "software_app" | "education" | "events" | "home_services" | "auto" | "general";

export interface VerticalPlaybook {
  label: string;
  /** Content pillars that work for this kind of business, best first. */
  pillars: string[];
  /** The real shots / footage that make this business look great (also what to ask the owner for). */
  shots: string[];
  /** Reel ideas that perform for this vertical. */
  reels: string[];
  /** What to avoid (cliches, legal/ethical limits). */
  avoid: string[];
  /** Default grid look. */
  look: { treatment: PhotoTreatment; frame: PhotoFrame; rhythm: GridSlot[]; direction: string };
}

export const PHOTO_TREATMENTS = ["natural", "warm", "rich", "bright", "cool", "moody"] as const;
export type PhotoTreatment = (typeof PHOTO_TREATMENTS)[number];
/** How the owner's real photos are presented in the feed. */
export const PHOTO_FRAMES = ["clean", "logo_corner", "caption_bar"] as const;
export type PhotoFrame = (typeof PHOTO_FRAMES)[number];
/** One tile of the repeating 3-wide grid rhythm. */
export const GRID_SLOTS = ["photo", "designed", "reel", "carousel"] as const;
export type GridSlot = (typeof GRID_SLOTS)[number];

const P = (p: VerticalPlaybook) => p;

export const VERTICAL_PLAYBOOKS: Record<Vertical, VerticalPlaybook> = {
  restaurant: P({
    label: "Restaurant / café",
    pillars: ["Signature dishes (hero close-ups)", "Behind the kitchen: the chef, fire, plating", "The place and its atmosphere (seating, evening light, events)", "Guests and moments (birthdays, families) — only real ones", "Menu news, specials and the day's dish", "Reviews and testimonials as clean quote cards"],
    shots: ["Dish close-up from 45° in natural light", "Top-down table spread", "Pour / sizzle / cheese pull / steam (slow motion)", "Chef plating, hands at work", "The dining room and the facade at golden hour", "Team in uniform smiling"],
    reels: ["\"Making of\" a signature dish in 6-8 fast cuts", "POV: your table from arrival to dessert", "Chef answers one question while cooking", "Top 3 dishes this week"],
    avoid: ["AI-generated food or interiors as if real", "Dark blurry phone shots", "Walls of menu text on an image", "Health claims"],
    look: { treatment: "warm", frame: "clean", rhythm: ["photo", "reel", "designed"], direction: "Appetite first: warm, rich, close; real food fills the frame; text only on designed tiles." },
  }),
  bakery_sweets: P({
    label: "Bakery / sweets",
    pillars: ["Hero products (cakes, pastries) up close", "Baking process and fresh-out-of-the-oven moments", "Custom orders and events (cakes for occasions)", "Seasonal and holiday specials", "The team and the shop"],
    shots: ["Macro texture shots (crumb, cream, glaze)", "Hands decorating", "Trays coming out of the oven", "Display case full and tidy", "Packaging and gift boxes"],
    reels: ["From dough to tray in 10 seconds", "Cake decorating time-lapse", "Behind the counter at 5am"],
    avoid: ["Fake AI cakes", "Cluttered backgrounds", "Unverified claims (sugar-free, gluten-free) unless in the brand brain"],
    look: { treatment: "bright", frame: "clean", rhythm: ["photo", "reel", "designed"], direction: "Light, airy and tempting; soft natural light; pastel brand accents on designed tiles." },
  }),
  butcher_food_shop: P({
    label: "Butcher / meat & food shop",
    pillars: ["Fresh cuts showcase (the counter, marbling, colour)", "Expert tips: which cut for what, doneness, grilling", "The butcher at work: cutting in front of the customer", "Holiday / BBQ season orders and family packs", "The shop and branches (clean, modern, hygienic)", "Ready-to-cook and premium/VIP products"],
    shots: ["Raw cut close-up on a dark board with salt and herbs", "Knife slicing in slow motion", "The full counter and display fridge", "Grill / fire with the meat", "Branch facade and interior", "Packed orders ready for pickup"],
    reels: ["Cutting a steak in front of the camera with a one-line tip", "Doneness guide: rare to well-done", "Which cut for which dish (3 quick cuts)", "Preparing a holiday order"],
    avoid: ["Bloody or graphic slaughter imagery", "Unverified halal/kosher or health claims", "Price wars and \"cheapest\" promises", "AI-made meat"],
    look: { treatment: "rich", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Dark wood and deep reds: rich contrast, the meat is the hero; logo small in the corner; designed tiles in the brand red/black." },
  }),
  beauty_salon: P({
    label: "Beauty salon / nails / cosmetics",
    pillars: ["Before/after results (real clients, with consent)", "Treatments explained simply", "Trends and seasonal looks", "The specialist and the studio", "Client reviews", "Booking slots and offers"],
    shots: ["Close-up results in daylight", "Hands at work (nails, brows, lashes)", "Clean studio corner", "Products used, neatly arranged"],
    reels: ["Transformation in 8 seconds", "3 mistakes clients make with...", "A day in the studio"],
    avoid: ["Filters that change the result", "Medical claims", "AI faces as clients"],
    look: { treatment: "bright", frame: "clean", rhythm: ["photo", "reel", "designed"], direction: "Clean, soft and premium; neutral backgrounds; consistent light; minimal text." },
  }),
  barber: P({
    label: "Barbershop",
    pillars: ["Fresh cuts (results from 3 angles)", "The craft: fades, beard lines, hot towel", "The chair and the vibe", "Booking and walk-in times"],
    shots: ["Profile result shots, same background", "Clippers and razor close-ups", "Shop interior and chairs"],
    reels: ["Fade in 10 seconds", "Before/after reveal", "Which cut suits your face shape"],
    avoid: ["Inconsistent backgrounds", "Fake AI haircuts"],
    look: { treatment: "moody", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Moody, high contrast, masculine; same backdrop for every result." },
  }),
  clinic: P({
    label: "Clinic / health / therapy",
    pillars: ["Explain conditions and treatments simply (education)", "Meet the doctor/therapist (trust)", "Patient questions answered (FAQ)", "The clinic: clean, calm, accessible", "Prevention tips", "Appointments and availability"],
    shots: ["The practitioner speaking to camera", "Treatment room (no patients without consent)", "Equipment details", "Reception and entrance"],
    reels: ["Doctor answers one common question in 15s", "Myth vs fact", "What happens in your first visit"],
    avoid: ["Promised outcomes, cures, before/after without consent", "Fear-based messaging", "Medical advice beyond general education"],
    look: { treatment: "natural", frame: "caption_bar", rhythm: ["designed", "photo", "reel"], direction: "Calm, trustworthy and clean; lots of white space; clear educational cards in brand colours." },
  }),
  dental: P({
    label: "Dental clinic",
    pillars: ["Smile results (with consent)", "Treatments explained", "Meet the dentist and team", "Kids and anxiety-free care", "Hygiene tips", "Appointments"],
    shots: ["Bright smiles", "Modern equipment", "Team portraits", "Calm treatment room"],
    reels: ["One question to the dentist", "What a cleaning looks like", "3 habits for healthy teeth"],
    avoid: ["Graphic procedures", "Guaranteed results", "Price-only messaging"],
    look: { treatment: "bright", frame: "caption_bar", rhythm: ["designed", "photo", "reel"], direction: "Bright, white and fresh; clear educational cards." },
  }),
  fitness: P({
    label: "Gym / studio / coach",
    pillars: ["Workouts and exercise tips", "Member journeys (real, with consent)", "The coach and classes", "Nutrition basics (general)", "Challenges and community events", "Schedule and trial offers"],
    shots: ["Dynamic action shots", "Coach demonstrating", "Group class energy", "The space and equipment"],
    reels: ["3 exercises for...", "Form mistake vs correct", "A class in 10 seconds"],
    avoid: ["Body shaming", "Guaranteed weight-loss results", "Stock-photo bodies"],
    look: { treatment: "moody", frame: "clean", rhythm: ["reel", "photo", "designed"], direction: "Energetic, high contrast, motion-first; bold short text." },
  }),
  fashion_retail: P({
    label: "Fashion / boutique",
    pillars: ["New arrivals", "Outfit ideas and styling", "Try-on and fit", "The shop and its owner", "Seasonal collections and sales"],
    shots: ["Flat lays", "Model/owner wearing the item", "Rack and shop window", "Fabric and detail close-ups"],
    reels: ["3 ways to wear one piece", "New in this week", "Outfit for an occasion"],
    avoid: ["AI models wearing their products", "Inconsistent colour grading"],
    look: { treatment: "natural", frame: "clean", rhythm: ["photo", "photo", "reel"], direction: "Editorial and consistent: same light, same tones; products dominate the grid." },
  }),
  retail: P({
    label: "Shop / retail",
    pillars: ["Hero products and new arrivals", "How to use / choose (expert tips)", "The shop and the people", "Customer stories", "Offers and seasonal campaigns"],
    shots: ["Product close-ups on a clean surface", "Shelves and displays", "Staff helping customers", "Shop front"],
    reels: ["Top 3 products this week", "How to choose the right...", "Unboxing / new stock"],
    avoid: ["AI-made products", "Cluttered price posters"],
    look: { treatment: "natural", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Clean product-first grid with a small brand mark; offers on designed tiles." },
  }),
  ecommerce: P({
    label: "Online store",
    pillars: ["Product showcases", "Benefits and use cases", "Reviews and UGC", "Behind the brand", "Launches and drops", "Offers"],
    shots: ["Studio product shots", "Lifestyle use", "Packaging", "Customer photos (with permission)"],
    reels: ["Problem → product → result", "Unboxing", "3 reasons people love..."],
    avoid: ["Fake reviews", "Over-promising"],
    look: { treatment: "bright", frame: "clean", rhythm: ["photo", "designed", "reel"], direction: "Clean commercial look; consistent backgrounds; strong product focus." },
  }),
  real_estate: P({
    label: "Real estate",
    pillars: ["Listings (property tours)", "Neighbourhood guides", "Market tips for buyers/sellers", "Deals closed (with consent)", "Meet the agent"],
    shots: ["Wide bright interiors", "Facade and view", "Agent on site", "Neighbourhood landmarks"],
    reels: ["60-second property tour", "3 things to check before buying", "Neighbourhood in 15 seconds"],
    avoid: ["Wide-angle distortion that misleads", "Unverified prices or returns"],
    look: { treatment: "bright", frame: "caption_bar", rhythm: ["photo", "reel", "designed"], direction: "Bright and airy; property photos with a clean info bar (area, rooms)." },
  }),
  law_firm: P({
    label: "Law firm / lawyer",
    pillars: ["Practice areas explained (one area per post: what it covers, who needs it)", "Know your rights: short practical legal tips", "Common questions answered (FAQ)", "Process explainers (what happens step by step)", "Meet the lawyers (expertise, experience, languages)", "Office, trust and availability"],
    shots: ["The lawyer speaking to camera", "Professional portraits", "The office and meeting room", "Hands with documents (no real client data)"],
    reels: ["One legal question in 20 seconds", "3 mistakes people make when...", "What to do if... (step by step)"],
    avoid: ["Guaranteed outcomes or \"we always win\"", "Specific legal advice for a case", "Client names or details", "Gavel/scales cliché stock images", "Fear-mongering"],
    look: { treatment: "cool", frame: "caption_bar", rhythm: ["designed", "photo", "reel"], direction: "Authoritative and calm: navy/charcoal brand tones, generous white space, strong typographic cards; the lawyer's real face builds trust." },
  }),
  accounting: P({
    label: "Accountant / bookkeeping / tax",
    pillars: ["Deadlines and reminders", "Tax tips for small businesses", "Common mistakes", "Process explainers", "Meet the accountant"],
    shots: ["The accountant to camera", "Office", "Clean desk details"],
    reels: ["Deadline reminder in 10 seconds", "3 deductions people forget", "One question answered"],
    avoid: ["Promised refunds", "Client data"],
    look: { treatment: "cool", frame: "caption_bar", rhythm: ["designed", "designed", "reel"], direction: "Clear, structured, typographic cards in brand colours." },
  }),
  consulting: P({
    label: "Consulting / coaching",
    pillars: ["Frameworks and practical tips", "Client transformations (with consent)", "Myths in the field", "The consultant's story and values", "Workshops and offers"],
    shots: ["Talking to camera", "Workshop moments", "Workspace"],
    reels: ["One tip in 15 seconds", "Mistake vs better", "Answering a client question"],
    avoid: ["Income/result guarantees", "Generic motivational quotes"],
    look: { treatment: "natural", frame: "caption_bar", rhythm: ["designed", "reel", "photo"], direction: "Personal brand: the face + clean quote/tip cards." },
  }),
  software_app: P({
    label: "Software / app / SaaS",
    pillars: ["The problem it solves (customer pain)", "Feature in action (real screens, one feature per post)", "How it works step by step", "Customer results and stories", "Tips for using it", "Free trial / onboarding offers"],
    shots: ["Real app screens on mobile", "Desktop dashboard screens", "Device mockups", "Customers using it in their business"],
    reels: ["Problem → app solves it in 3 taps", "Feature walkthrough with real screens", "Before/after: paper vs app"],
    avoid: ["AI-drawn fake UI", "Jargon", "Unverified numbers"],
    look: { treatment: "natural", frame: "clean", rhythm: ["designed", "carousel", "reel"], direction: "Clean product look: real screens in devices on the brand backdrop; consistent template every time." },
  }),
  education: P({
    label: "Education / courses / tutoring",
    pillars: ["Mini-lessons", "Student success (with consent)", "The teacher", "Course and registration info", "Study tips"],
    shots: ["Teacher explaining", "Class moments", "Materials"],
    reels: ["Learn one thing in 15 seconds", "Common mistake", "Day in class"],
    avoid: ["Guaranteed grades", "Children's faces without consent"],
    look: { treatment: "bright", frame: "caption_bar", rhythm: ["designed", "reel", "photo"], direction: "Friendly, clear, educational cards." },
  }),
  events: P({
    label: "Events / venues / production",
    pillars: ["Real event highlights", "Setups and décor", "Packages and dates", "Behind the scenes", "Testimonials"],
    shots: ["Wide venue shots", "Décor details", "Crowd energy (with consent)", "Team setting up"],
    reels: ["Event highlight in 10 seconds", "Setup time-lapse", "Before the guests arrive"],
    avoid: ["Other venues' photos", "AI events"],
    look: { treatment: "rich", frame: "clean", rhythm: ["reel", "photo", "designed"], direction: "Cinematic and festive; warm night tones." },
  }),
  home_services: P({
    label: "Home services / trades",
    pillars: ["Before/after jobs", "Tips and maintenance", "The team at work", "Service areas and availability", "Reviews"],
    shots: ["Before/after same angle", "Work in progress", "Van and uniform", "Tools"],
    reels: ["Job in 10 seconds", "One tip that saves money", "Before/after reveal"],
    avoid: ["Unsafe practices on camera", "Price promises"],
    look: { treatment: "natural", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Honest, real work; same-angle before/after; small logo." },
  }),
  auto: P({
    label: "Auto / garage / car dealer",
    pillars: ["Cars and work showcase", "Maintenance tips", "Team and workshop", "Offers", "Customer stories"],
    shots: ["Car exteriors at golden hour", "Workshop action", "Details (wheels, engine)"],
    reels: ["Car reveal", "One maintenance tip", "Workshop day"],
    avoid: ["Misleading specs or prices"],
    look: { treatment: "moody", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Glossy, contrasty, cinematic." },
  }),
  general: P({
    label: "Local business",
    pillars: ["What we offer (one product/service per post)", "Behind the scenes", "Customer stories and reviews", "Tips from the expert", "The team and the place", "Offers and occasions"],
    shots: ["The product/service in action", "The team", "The place", "Customers (with consent)"],
    reels: ["Behind the scenes in 10 seconds", "One tip from the expert", "Top 3"],
    avoid: ["Generic stock imagery", "AI images of the business's own things"],
    look: { treatment: "natural", frame: "logo_corner", rhythm: ["photo", "reel", "designed"], direction: "Real, consistent and clean; brand colours on designed tiles." },
  }),
};

const KEYWORDS: [Vertical, RegExp][] = [
  ["law_firm", /law ?firm|lawyer|attorney|legal|עו"?ד|עורכ?י? דין|משרד עורכי|מחלקה משפטית|محام|مكتب محاماة|قانون/i],
  ["accounting", /account|bookkeep|\btax\b|cpa|רואה? חשבון|הנהלת חשבונות|יועץ מס|محاسب|ضرائب/i],
  ["dental", /dent|שיניים|רופא שיניים|أسنان/i],
  ["butcher_food_shop", /butcher|meat|אטליז|בשר|ملحمة|لحوم|لحمة/i],
  ["bakery_sweets", /baker|pastry|cake|sweets|מאפי|מאפה|עוגות|קונדיטור|ממתקים|حلويات|مخبز|كيك/i],
  ["restaurant", /restaurant|caf[eé]|bistro|grill|pizza|burger|sushi|kitchen|מסעד|בית קפה|פיצ|גריל|שווארמ|مطعم|مقهى|كافيه|شاورما/i],
  ["barber", /barber|ברבר|מספרה לגברים|حلاق/i],
  ["beauty_salon", /beauty|salon|nail|lash|brow|cosmetic|\bspa\b|מספרה|ציפורניים|קוסמטי|יופי|ריסים|صالون|تجميل|أظافر/i],
  ["fitness", /gym|fitness|pilates|yoga|crossfit|coach|כושר|פילאטיס|יוגה|מאמן|نادي|لياقة|رياضة/i],
  ["clinic", /clinic|physio|therap|doctor|medical|מרפאה|פיזיותרפ|טיפול|רופא|עיסוי|عيادة|علاج|طبيب/i],
  ["real_estate", /real estate|realtor|property|נדל"?ן|תיווך|דירות|عقارات|شقق/i],
  ["software_app", /\bapp\b|software|saas|platform|אפליקצי|תוכנה|מערכת ל|מערכת ניהול|פלטפורמ|تطبيق|برنامج|منصة/i],
  ["fashion_retail", /fashion|boutique|clothing|apparel|אופנה|בגדים|בוטיק|أزياء|ملابس/i],
  ["events", /event|wedding|venue|hall|אירוע|אולם|חתונ|قاعة|أعراس|مناسبات/i],
  ["home_services", /plumb|electric|renovat|clean|install|אינסטל|חשמלאי|שיפוצ|ניקיון|התקנ|سباك|كهربائي|ترميم|تنظيف/i],
  ["auto", /garage|car |cars|auto|מוסך|רכב|كراج|سيارات/i],
  ["education", /school|course|tutor|academy|lesson|לימוד|קורס|שיעור|מורה|דרכה|دورة|دروس|تعليم/i],
  ["consulting", /consult|coach|mentor|ייעוץ|יועץ|אימון|استشار/i],
];

const BY_CATEGORY: Record<string, Vertical> = {
  cafe: "restaurant", beauty: "beauty_salon", clinic: "clinic", fitness: "fitness", retail: "retail", ecommerce: "ecommerce",
  realestate: "real_estate", consulting: "consulting", services: "home_services", education: "education", events: "events",
};

/** Best-guess vertical: the business's own words first (a "retail" butcher is a butcher), then its category. */
export function detectVertical(biz: { name?: string | null; description?: string | null; category?: string | null; industry?: string | null }): Vertical {
  const text = [biz.name, biz.description, biz.industry].filter(Boolean).join(" ");
  for (const [v, re] of KEYWORDS) if (re.test(text)) return v;
  return BY_CATEGORY[biz.category ?? ""] ?? BY_CATEGORY[biz.industry ?? ""] ?? "general";
}

// ───────────── The per-business playbook (written by the Creative Director agent) ─────────────

export const CreativePlaybookSchema = z.object({
  vertical: z.enum(Object.keys(VERTICAL_PLAYBOOKS) as [Vertical, ...Vertical[]]).describe("The closest vertical"),
  specialties: z.array(z.string()).describe("What exactly THIS business specialises in, from its own description/site (e.g. a law firm's practice areas, a restaurant's cuisine and signature dishes). 2-8 items; empty if unknown"),
  positioning: z.string().describe("One sentence: how this brand should come across on Instagram"),
  pillars: z.array(z.object({
    name: z.string(),
    share: z.number().int().describe("Percent of the feed; all shares sum to 100"),
    why: z.string().describe("Why it works for this business and audience"),
    formats: z.array(z.enum(["POST", "CAROUSEL", "REEL", "STORY"])),
    examples: z.array(z.string()).describe("2-3 concrete post ideas for this business"),
    media: z.string().describe("Which real photo/footage it needs, or 'designed card' if none"),
  })).describe("4-6 content pillars"),
  series: z.array(z.object({ name: z.string(), cadence: z.string(), idea: z.string() })).describe("1-3 recurring signature series that make the account recognisable (e.g. 'Cut of the week' every Thursday)"),
  look: z.object({
    direction: z.string().describe("The grid's art direction in 1-2 sentences: mood, light, colour use, typography feel"),
    treatment: z.enum(PHOTO_TREATMENTS).describe("One consistent grade for all real photos"),
    frame: z.enum(PHOTO_FRAMES).describe("clean = photo only; logo_corner = small logo mark; caption_bar = short headline bar in brand colour"),
    rhythm: z.array(z.enum(GRID_SLOTS)).describe("Exactly 3 tiles: the repeating row pattern of the grid, e.g. photo, reel, designed"),
    typography: z.string().describe("Headline style for designed tiles and covers (weight, case, max words)"),
    coverStyle: z.string().describe("How every Reel cover looks so the grid stays uniform"),
    maxOverlayWords: z.number().int().describe("Max words of text on any image, usually 4-8"),
  }),
  shotList: z.array(z.string()).describe("5-10 specific real photos/videos to ask the owner for, most valuable first, written in the OWNER language"),
  avoid: z.array(z.string()).describe("3-6 creative don'ts for this business (clichés, legal/ethical limits)"),
});
export type CreativePlaybook = z.infer<typeof CreativePlaybookSchema>;

export function parsePlaybook(v: unknown): CreativePlaybook | null {
  const r = CreativePlaybookSchema.safeParse(v);
  return r.success ? r.data : null;
}

export interface GridLook { treatment: PhotoTreatment; frame: PhotoFrame; rhythm: GridSlot[]; maxOverlayWords: number }

/** The look every real photo, cover and designed tile follows (the business's playbook, else its vertical's default). */
export function gridLook(biz: Parameters<typeof detectVertical>[0], playbook: unknown): GridLook {
  const pb = parsePlaybook(playbook);
  const d = VERTICAL_PLAYBOOKS[pb?.vertical ?? detectVertical(biz)].look;
  const rhythm = pb?.look.rhythm?.length === 3 ? pb.look.rhythm : d.rhythm;
  return { treatment: pb?.look.treatment ?? d.treatment, frame: pb?.look.frame ?? d.frame, rhythm, maxOverlayWords: Math.min(10, Math.max(3, pb?.look.maxOverlayWords ?? 6)) };
}

const bullets = (xs: string[]) => xs.map((x) => `  • ${x}`).join("\n");

/** The CREATIVE DIRECTION section every agent sees (stable text: cache-friendly). */
export function playbookContext(biz: Parameters<typeof detectVertical>[0], playbook: unknown): string {
  const pb = parsePlaybook(playbook);
  const v = pb?.vertical ?? detectVertical(biz);
  const base = VERTICAL_PLAYBOOKS[v];
  const look = gridLook(biz, playbook);
  const out = [`\n# CREATIVE DIRECTION — ${base.label} (follow it: it is how a top agency runs this kind of account)`];
  if (pb) {
    if (pb.specialties.length) out.push(`- What they specialise in (build content around these, one per post):\n${bullets(pb.specialties)}`);
    out.push(`- Positioning: ${pb.positioning}`);
    out.push(`- Content pillars (share of feed):\n${pb.pillars.map((p) => `  • ${p.name} — ${p.share}% [${p.formats.join("/")}]: ${p.why}. e.g. ${p.examples.join("; ")}. Needs: ${p.media}`).join("\n")}`);
    if (pb.series.length) out.push(`- Signature series (keep them recurring, same look every time):\n${pb.series.map((s) => `  • ${s.name} (${s.cadence}): ${s.idea}`).join("\n")}`);
  } else {
    out.push(`- Content pillars that work for this kind of business:\n${bullets(base.pillars)}`);
  }
  out.push(`- Real shots that make this business look its best:\n${bullets(base.shots)}`);
  out.push(`- Reel formats that perform here:\n${bullets(base.reels)}`);
  out.push(`- Creative don'ts:\n${bullets([...new Set([...(pb?.avoid ?? []), ...base.avoid])])}`);
  out.push(`- Grid look (the profile must look like one designed, consistent brand): ${pb?.look.direction ?? base.look.direction}
  • Repeating row rhythm: ${look.rhythm.join(" → ")} (alternate real photos, designed tiles and Reels; never two near-identical tiles side by side).
  • Every real photo gets the same "${look.treatment}" grade and the "${look.frame}" frame; designed tiles always use the brand colours and the same template.
  • Text on any image: at most ${look.maxOverlayWords} words, one idea, large and legible on a phone.${pb ? `\n  • Typography: ${pb.look.typography}\n  • Reel covers: ${pb.look.coverStyle}` : ""}`);
  return out.join("\n") + "\n";
}
