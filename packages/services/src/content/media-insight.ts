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
