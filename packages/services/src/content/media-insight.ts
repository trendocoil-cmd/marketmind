import { createLogger } from "@marketmind/core";
import { prisma, type MediaFile } from "@marketmind/db";
import sharp from "sharp";
import { z } from "zod";
import { generateJson } from "../ai/runtime";
import { readMediaBytes } from "../media";

/**
 * Looks at the owner's photos once and remembers what each one is, so the creative agents can pick the right
 * real screenshot / photo for each scene (a designer knows what is in the folder) and the composer can frame it:
 *  - "mobile_screen" / "desktop_screen": a raw app or web screenshot → shown inside a phone / browser frame,
 *  - "mockup": an already designed graphic (devices, cards) → shown as is, floating,
 *  - "photo": a real photo → full-bleed.
 * The kind is stored as a tag (`view:<kind>`), the description in altText. Never re-runs for a described file.
 */
const log = createLogger("media-insight");

export const MEDIA_VIEWS = ["mobile_screen", "desktop_screen", "mockup", "photo"] as const;
export type MediaView = (typeof MEDIA_VIEWS)[number];

const InsightSchema = z.object({
  items: z.array(
    z.object({
      ref: z.string(),
      view: z.enum(MEDIA_VIEWS),
      description: z.string().describe("one short English sentence: what it shows (which screen / feature / product / place), so a video editor can pick it"),
    }),
  ),
});

export function mediaView(m: Pick<MediaFile, "tags">): MediaView | null {
  const t = m.tags.find((x) => x.startsWith("view:"));
  const v = t?.slice(5) as MediaView | undefined;
  return v && (MEDIA_VIEWS as readonly string[]).includes(v) ? v : null;
}

/** Describes the images that were never described (at most 12 per call). Best effort: failures leave them undescribed. */
export async function describeMedia(businessId: string, files: MediaFile[], agentRunId?: string): Promise<void> {
  const todo = files.filter((m) => m.kind === "IMAGE" && !mediaView(m)).slice(0, 12);
  if (!todo.length) return;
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
        prompt: `There are ${todo.length} images, in order: ${todo.map((_, i) => `img${i + 1}`).join(", ")}. For each, return its ref, its view (mobile_screen = a raw phone app/web screenshot; desktop_screen = a raw desktop/browser screenshot; mockup = an already designed marketing graphic, e.g. devices or cards composed on a background; photo = a real camera photo) and a one-sentence description of what it shows.`,
        schema: InsightSchema,
        schemaName: "media_insight",
        images,
        effort: "low",
        maxTokens: 2000,
      },
      () => ({ items: todo.map((_, i) => ({ ref: `img${i + 1}`, view: "photo" as const, description: "" })) }),
    );
    for (const [i, m] of todo.entries()) {
      const it = data.items.find((x) => x.ref === `img${i + 1}`);
      if (!it) continue;
      await prisma.mediaFile.update({ where: { id: m.id }, data: { tags: { push: `view:${it.view}` }, altText: it.description.slice(0, 300) || m.altText } });
      m.tags.push(`view:${it.view}`);
      m.altText = it.description.slice(0, 300) || m.altText;
    }
  } catch (err) {
    log.warn("media.describe.failed", { businessId, error: (err as Error).message });
  }
}

/**
 * The owner's own ad look: the page colour and the two soft corner shapes of the newest video they uploaded
 * (sampled once from one frame, remembered as a "look:" tag). Screen scenes then sit on the same backdrop as
 * their own ads. Only light, calm backdrops are used; anything else (footage, dark frames) → null.
 */
export async function brandLook(businessId: string): Promise<{ base: string; glowTop: string; glowBottom: string } | null> {
  const videos = await prisma.mediaFile.findMany({
    where: { businessId, kind: "VIDEO", deletedAt: null, source: { not: "GENERATED" } },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
  for (const v of videos) {
    const tag = v.tags.find((t) => t.startsWith("look:"));
    if (tag) {
      if (tag === "look:none") continue;
      const [base, glowTop, glowBottom] = tag.slice(5).split(",");
      if (base && glowTop && glowBottom) return { base, glowTop, glowBottom };
      continue;
    }
    const look = await sampleLook(v).catch((err) => {
      log.warn("media.look.failed", { mediaId: v.id, error: (err as Error).message });
      return null;
    });
    await prisma.mediaFile.update({ where: { id: v.id }, data: { tags: { push: look ? `look:${look.base},${look.glowTop},${look.glowBottom}` : "look:none" } } });
    if (look) return look;
  }
  return null;
}

async function sampleLook(v: MediaFile): Promise<{ base: string; glowTop: string; glowBottom: string } | null> {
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
    const at = (fx: number, fy: number) => {
      const i = (Math.floor(fy * (H - 1)) * W + Math.floor(fx * (W - 1))) * 3;
      return [raw[i]!, raw[i + 1]!, raw[i + 2]!] as const;
    };
    const hex = (c: readonly number[]) => `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
    const base = at(0.03, 0.4);
    const top = at(0.97, 0.03);
    const bottom = at(0.03, 0.97);
    const light = (c: readonly number[]) => Math.min(...c) >= 190;
    // A same-colour edge (left and right middle agree) means a designed backdrop, not footage.
    const right = at(0.97, 0.55);
    const steady = Math.max(...base.map((n, k) => Math.abs(n - right[k]!))) <= 10;
    if (!light(base) || !light(top) || !light(bottom) || !steady) return null;
    return { base: hex(base), glowTop: hex(top), glowBottom: hex(bottom) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
