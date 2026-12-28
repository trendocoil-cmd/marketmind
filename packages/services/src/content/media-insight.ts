import { createLogger } from "@marketmind/core";
import { prisma, type MediaFile } from "@marketmind/db";
import sharp from "sharp";
import { z } from "zod";
import { generateJson } from "../ai/runtime";
import { readMediaBytes } from "../media";
import { activeConnection, credentialsOf, socialProvider } from "../social/connections";

/**
 * Looks at the owner's photos once and remembers what each one is, so the creative agents can pick the right
 * real screenshot / photo for each scene (a designer knows what is in the folder) and the composer can frame it:
 *  - "mobile_screen" / "desktop_screen": a raw app or web screenshot → shown inside a phone / browser frame,
 *  - "mockup": an already designed graphic (devices, cards) → shown as is, floating,
 *  - "photo": a real photo → full-bleed,
 *  - "template": the owner's empty branded background (maybe with their logo): designs are built ON it, never shown as content.
 * The kind is stored as a tag (`view:<kind>`), the description in altText. Never re-runs for a described file.
 */
const log = createLogger("media-insight");

export const MEDIA_VIEWS = ["mobile_screen", "desktop_screen", "mockup", "photo", "template"] as const;
export type MediaView = (typeof MEDIA_VIEWS)[number];

const InsightSchema = z.object({
  items: z.array(
    z.object({
      ref: z.string(),
      view: z.enum(MEDIA_VIEWS),
      description: z.string().describe("one short English sentence: what it shows (which screen / feature / product / place), so a video editor can pick it"),
      use: z.enum(["hero", "reference"]).describe("photo only (hero otherwise). hero = a professional would publish it as it is: the product or the work is the clear, attractive subject. reference = only good for knowing what the place or thing looks like: empty or half-empty shelves, counters, tables or floor, a building or room with nothing happening, dark, blurry, cluttered or badly cropped"),
      templateLogo: z.boolean().describe("template only: the business logo is printed on it"),
      templateCard: z.boolean().describe("template only: it has a big empty card/box placeholder"),
    }),
  ),
});

export function mediaView(m: Pick<MediaFile, "tags">): MediaView | null {
  const t = m.tags.find((x) => x.startsWith("view:"));
  const v = t?.slice(5) as MediaView | undefined;
  return v && (MEDIA_VIEWS as readonly string[]).includes(v) ? v : null;
}

/** Not looked at yet, or a photo described before "can it be published?" was asked. */
const undescribed = (m: MediaFile) => m.kind === "IMAGE" && (!mediaView(m) || (mediaView(m) === "photo" && !m.tags.some((t) => t.startsWith("use:"))));

/** Describes the images that were never described (12 per call, up to 36 a time). Best effort: failures leave them undescribed. */
export async function describeMedia(businessId: string, files: MediaFile[], agentRunId?: string): Promise<void> {
  const todo = files.filter(undescribed).slice(0, 36);
  for (let i = 0; i < todo.length; i += 12) await describeBatch(businessId, todo.slice(i, i + 12), agentRunId);
}

async function describeBatch(businessId: string, todo: MediaFile[], agentRunId?: string): Promise<void> {
  try {
    const images: { data: Uint8Array; mimeType: string }[] = [];
    for (const m of todo) {
      const jpg = await sharp(Buffer.from(await readMediaBytes(m)), { limitInputPixels: 80_000_000 }).rotate().resize({ width: 900, height: 900, fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
      images.push({ data: new Uint8Array(jpg), mimeType: "image/jpeg" });
    }
    const { data } = await generateJson(
      { businessId, agent: "REEL_CREATOR", operation: "media.describe", agentRunId },
      {
        system: "You catalogue a small business's own media for its video editor. Be precise and short.",
        prompt: `There are ${todo.length} images, in order: ${todo.map((_, i) => `img${i + 1}`).join(", ")}. For each, return its ref, its view (mobile_screen = a raw phone app/web screenshot; desktop_screen = a raw desktop/browser screenshot; mockup = an already designed marketing graphic, e.g. devices or cards composed on a background; photo = a real camera photo; template = an EMPTY branded background or layout with no real content, maybe with the logo, soft shapes or an empty card, made to put text/screens on) and for templates whether the logo is on it and whether it has an empty card; for photos whether it is a hero or only a reference (be strict: an empty display or an empty shop never sells anything); a one-sentence description of what it shows, naming what is empty if something is.`,
        schema: InsightSchema,
        schemaName: "media_insight",
        images,
        effort: "low",
        maxTokens: 2000,
      },
      () => ({ items: todo.map((_, i) => ({ ref: `img${i + 1}`, view: "photo" as const, use: "hero" as const, description: "", templateLogo: false, templateCard: false })) }),
    );
    for (const [i, m] of todo.entries()) {
      const it = data.items.find((x) => x.ref === `img${i + 1}`);
      if (!it) continue;
      const tags = [...(mediaView(m) ? [] : [`view:${it.view}`]), ...((mediaView(m) ?? it.view) === "photo" ? [`use:${it.use}`] : []), ...(!mediaView(m) && it.view === "template" ? [...(it.templateLogo ? ["tpl:logo"] : []), ...(it.templateCard ? ["tpl:card"] : [])] : [])];
      await prisma.mediaFile.update({ where: { id: m.id }, data: { tags: { push: tags }, altText: it.description.slice(0, 300) || m.altText } });
      m.tags.push(...tags);
      m.altText = it.description.slice(0, 300) || m.altText;
    }
  } catch (err) {
    log.warn("media.describe.failed", { businessId, error: (err as Error).message });
  }
}

type Look = { base: string; glowTop: string; glowBottom: string };

/**
 * The brand's own design look (page colour + two soft corner shapes) for designed posts and Reel screens.
 * Learned once, like a designer studying the brand: from the owner's own ad video, else from the posts already on
 * their Instagram. Saved on the brand profile (the owner can change it there). Only light, calm, designed
 * backdrops count; footage or photos → no look (plain white).
 */
export async function brandLook(businessId: string): Promise<Look | null> {
  const profile = await prisma.businessProfile.findUnique({ where: { businessId }, select: { brandLook: true } });
  const saved = profile?.brandLook as (Look & { source?: string }) | null | undefined;
  if (saved && "base" in saved) return saved.base ? saved : null;
  if (saved && (saved as { source?: string }).source === "none") return null;
  let look: Look | null = null;
  let source = "none";
  const videos = await prisma.mediaFile.findMany({ where: { businessId, kind: "VIDEO", deletedAt: null, source: { not: "GENERATED" } }, orderBy: { createdAt: "desc" }, take: 3 });
  for (const v of videos) {
    look = await videoFrame(v).then(sampleLook).catch(() => null);
    if (look) { source = "video"; break; }
  }
  if (!look) {
    const conn = await activeConnection(businessId).catch(() => null);
    const provider = conn ? socialProvider("INSTAGRAM") : null;
    const posts = conn && provider?.listRecentMedia ? await provider.listRecentMedia(credentialsOf(conn), 12).catch(() => []) : [];
    for (const p of posts) {
      if (!p.imageUrl) continue;
      look = await fetch(p.imageUrl, { signal: AbortSignal.timeout(20_000) })
        .then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null))
        .then((bytes) => (bytes ? sharp(Buffer.from(bytes)).resize(108, 135, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true }) : null))
        .then((img) => (img ? sampleLook({ raw: img.data, W: img.info.width, H: img.info.height }) : null))
        .catch(() => null);
      if (look) { source = "instagram"; break; }
    }
  }
  await prisma.businessProfile.update({ where: { businessId }, data: { brandLook: look ? { ...look, source } : { source: "none" } } }).catch(() => undefined);
  log.info("media.look", { businessId, source });
  return look;
}

async function videoFrame(v: MediaFile): Promise<{ raw: Buffer; W: number; H: number }> {
  const { execFile } = await import("node:child_process");
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "mm-look-"));
  try {
    const path = join(dir, "v.mp4");
    await writeFile(path, await readMediaBytes(v));
    const W = 108;
    const H = 192;
    const raw = await new Promise<Buffer>((resolve, reject) =>
      execFile("ffmpeg", ["-v", "error", "-ss", "3", "-i", path, "-frames:v", "1", "-vf", `scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 1 << 22, timeout: 60_000 }, (err, out) => (err ? reject(err) : resolve(out))),
    );
    return { raw, W, H };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function sampleLook({ raw, W, H }: { raw: Buffer; W: number; H: number }): Look | null {
  const at = (fx: number, fy: number) => {
    const i = (Math.floor(fy * (H - 1)) * W + Math.floor(fx * (W - 1))) * 3;
    return [raw[i]!, raw[i + 1]!, raw[i + 2]!] as const;
  };
  const hex = (c: readonly number[]) => `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  const base = at(0.03, 0.4);
  const top = at(0.97, 0.03);
  const bottom = at(0.03, 0.97);
  const right = at(0.97, 0.55);
  const light = (c: readonly number[]) => Math.min(...c) >= 190;
  // A same-colour edge (left and right middle agree) means a designed backdrop, not a photo or footage.
  const steady = Math.max(...base.map((n, k) => Math.abs(n - right[k]!))) <= 10;
  if (!light(base) || !light(top) || !light(bottom) || !steady) return null;
  return { base: hex(base), glowTop: hex(top), glowBottom: hex(bottom) };
}

export const isTemplate = (m: Pick<MediaFile, "tags">) => mediaView(m) === "template";

/**
 * The owner's own design templates for one canvas shape: `plain` (no logo, for screens and the end slide) and
 * `logo` (their logo printed on it, for text slides). Cards are skipped: text is laid out on the open page.
 */
export async function brandTemplates(businessId: string, aspect: "4:5" | "9:16" | "1:1"): Promise<{ plain: MediaFile | null; logo: MediaFile | null }> {
  const all = await prisma.mediaFile.findMany({ where: { businessId, kind: "IMAGE", deletedAt: null, tags: { has: "view:template" } }, orderBy: { createdAt: "desc" } });
  const want = aspect === "4:5" ? 1.25 : aspect === "9:16" ? 16 / 9 : 1;
  const fits = all.filter((m) => !m.tags.includes("tpl:card") && m.width && m.height && Math.abs(m.height / m.width - want) < 0.06);
  return { plain: fits.find((m) => !m.tags.includes("tpl:logo")) ?? null, logo: fits.find((m) => m.tags.includes("tpl:logo")) ?? null };
}
