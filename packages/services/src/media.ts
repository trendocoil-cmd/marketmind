import { westernDigits } from "./content/digits";
import { randomUUID } from "node:crypto";
import { AppError, type GeneratedFile } from "@marketmind/core";
import { businessKey as businessKeyOf } from "@marketmind/core/providers/storage/types";
import { prisma, type MediaFile, type MediaKind, type MediaSource } from "@marketmind/db";
import { assertLimitCount } from "./entitlements";
import { downloadToBytes, processImage, safeStorage, validateUpload } from "./storage";

/**
 * Media Library service. Files are stored privately under businesses/{id}/{folder}/ and always
 * served through signed URLs. Keys prefixed with "ext:" point at a remote URL (demo/mock assets).
 */

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/mp4": "m4a",
  "application/pdf": "pdf", "font/ttf": "ttf", "font/otf": "otf", "font/woff": "woff", "font/woff2": "woff2",
};

const KIND_OF: Record<string, MediaKind> = { IMAGE: "IMAGE", VIDEO: "VIDEO", AUDIO: "AUDIO", DOCUMENT: "DOCUMENT", FONT: "FONT" };

export async function storageUsedBytes(businessId: string): Promise<number> {
  const agg = await prisma.mediaFile.aggregate({ where: { businessId, deletedAt: null }, _sum: { sizeBytes: true } });
  return agg._sum.sizeBytes ?? 0;
}

export async function saveUpload(args: { businessId: string; userId?: string; fileName: string; declaredMime: string; bytes: Uint8Array; tags?: string[]; source?: MediaSource }): Promise<MediaFile> {
  const { mime, kind } = validateUpload(args.declaredMime, args.bytes);
  const usedMb = (await storageUsedBytes(args.businessId)) / (1024 * 1024);
  await assertLimitCount(args.businessId, "storage_mb", Math.floor(usedMb + args.bytes.byteLength / (1024 * 1024)));

  const id = randomUUID().replace(/-/g, "");
  let body = args.bytes;
  let finalMime = mime;
  let width: number | undefined;
  let height: number | undefined;
  let thumbnailKey: string | undefined;
  if (kind === "IMAGE") {
    const processed = await processImage(args.bytes, mime);
    body = processed.optimized;
    finalMime = processed.mime;
    width = processed.width;
    height = processed.height;
    if (processed.thumbnail) {
      thumbnailKey = businessKeyOf(args.businessId, "thumbnails", `${id}.webp`);
      await safeStorage("thumbnail.put", (s) => s.put({ key: thumbnailKey!, body: processed.thumbnail!, contentType: "image/webp", cacheControl: "private, max-age=31536000, immutable" }));
    }
  }
  const folder = args.source === "GENERATED" ? "generated" : "uploads";
  const storageKey = businessKeyOf(args.businessId, folder, `${id}.${EXT[finalMime] ?? "bin"}`);
  await safeStorage("upload.put", (s) => s.put({ key: storageKey, body, contentType: finalMime, cacheControl: "private, max-age=31536000, immutable" }));
  return prisma.mediaFile.create({
    data: {
      businessId: args.businessId, kind: KIND_OF[kind]!, source: args.source ?? "UPLOADED", storageKey, thumbnailKey, mimeType: finalMime,
      fileName: args.fileName.slice(0, 200), sizeBytes: body.byteLength, width, height, tags: args.tags ?? [], uploadedById: args.userId,
    },
  });
}

/** Persist an AI-generated file (bytes or temporary provider URL) into the business's media library. */
export async function saveGenerated(businessId: string, file: GeneratedFile, label: string, tags: string[] = []): Promise<MediaFile> {
  if (file.data) {
    return saveUpload({ businessId, fileName: `${label}.${EXT[file.mimeType] ?? "bin"}`, declaredMime: file.mimeType, bytes: file.data, tags: ["ai", ...tags], source: "GENERATED" });
  }
  if (!file.url) throw new AppError("STORAGE_FAILED", "Generated file has neither bytes nor URL");
  try {
    const { bytes, mime } = await downloadToBytes(file.url);
    return await saveUpload({ businessId, fileName: `${label}.${EXT[mime] ?? "bin"}`, declaredMime: mime, bytes, tags: ["ai", ...tags], source: "GENERATED" });
  } catch {
    // Remote reference (used for mock/demo assets when the sample host is unreachable or unsupported).
    const kind: MediaKind = file.mimeType.startsWith("video") ? "VIDEO" : file.mimeType.startsWith("audio") ? "AUDIO" : "IMAGE";
    return prisma.mediaFile.create({
      data: { businessId, kind, source: "GENERATED", storageKey: `ext:${file.url}#${randomUUID()}`, fileName: label, mimeType: file.mimeType, sizeBytes: 0, width: file.width, height: file.height, durationSec: file.durationSec, tags: ["ai", ...tags] },
    });
  }
}

export async function mediaUrl(media: Pick<MediaFile, "storageKey">, expiresInSec = 3600): Promise<string> {
  if (media.storageKey.startsWith("ext:")) return media.storageKey.slice(4).split("#")[0]!;
  return safeStorage("signedUrl", (s) => s.signedUrl(media.storageKey, expiresInSec));
}

/** Raw bytes of a library file (stored object, or a remote "ext:" reference). */
export async function readMediaBytes(media: Pick<MediaFile, "storageKey">): Promise<Uint8Array> {
  if (media.storageKey.startsWith("ext:")) return (await downloadToBytes(media.storageKey.slice(4).split("#")[0]!)).bytes;
  return safeStorage("get", (s) => s.get(media.storageKey));
}

export async function thumbUrl(media: Pick<MediaFile, "storageKey" | "thumbnailKey">): Promise<string> {
  if (media.thumbnailKey) return safeStorage("signedUrl", (s) => s.signedUrl(media.thumbnailKey!, 3600));
  return mediaUrl(media);
}

export async function withUrls<M extends Pick<MediaFile, "storageKey" | "thumbnailKey">>(items: M[]): Promise<(M & { url: string; thumbUrl: string })[]> {
  return Promise.all(items.map(async (m) => ({ ...m, url: await mediaUrl(m), thumbUrl: await thumbUrl(m) })));
}

export async function deleteMedia(businessId: string, mediaId: string): Promise<void> {
  const m = await prisma.mediaFile.findFirst({ where: { id: mediaId, businessId } });
  if (!m) throw new AppError("NOT_FOUND", "Media not found");
  await prisma.mediaFile.update({ where: { id: m.id }, data: { deletedAt: new Date() } });
  if (!m.storageKey.startsWith("ext:")) {
    await safeStorage("delete", async (s) => {
      await s.delete(m.storageKey);
      if (m.thumbnailKey) await s.delete(m.thumbnailKey);
    });
  }
}

// ───────────── Branded visual renderer (demo mode / text cards) ─────────────

const SIZES = { "1:1": [1080, 1080], "4:5": [1080, 1350], "9:16": [1080, 1920], "16:9": [1920, 1080] } as const;

function escapeXml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1]}…`;
    return kept;
  }
  return lines;
}

function hexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Relative luminance (WCAG), 0 = black … 1 = white. */
function luminance(hex: string): number {
  const rgb = hexRgb(hex);
  if (!rgb) return 0.5;
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The brand's accent (strong colour), surface (light tint) and ink, derived from its palette. */
export function brandSurface(colors: string[]): { accent: string; surface: string; ink: string } {
  const valid = colors.filter((c) => hexRgb(c));
  return { accent: valid.find((c) => luminance(c) < 0.45) ?? "#1f2937", surface: valid.find((c) => luminance(c) > 0.75) ?? "#f7f7f8", ink: "#0f172a" };
}

/**
 * Renders a clean on-brand card (solid brand surface, one strong headline, no gradients) as PNG.
 * Used when no image provider is configured, for text/claim slides in Reels, and as the Reel end card
 * (`logo` = the business's real logo, `cta` = a pill button, `sub` = e.g. the website).
 */
export async function renderBrandCard(opts: { headline: string; body?: string; backgroundImage?: Uint8Array; sub?: string; cta?: string; logo?: Uint8Array; businessName: string; colors: string[]; aspectRatio: keyof typeof SIZES; rtl: boolean; background?: string }): Promise<Uint8Array> {
  opts = { ...opts, headline: westernDigits(opts.headline), body: opts.body && westernDigits(opts.body), sub: opts.sub && westernDigits(opts.sub), cta: opts.cta && westernDigits(opts.cta) };
  const [w, h] = SIZES[opts.aspectRatio];
  // Accent: the brand's most saturated/darker colour; surface: its light tint when it has one, else near-white.
  const { accent, surface, ink } = brandSurface(opts.colors);
  const end = Boolean(opts.logo || opts.cta);
  const lines = wrap(opts.headline, opts.aspectRatio === "16:9" ? 30 : 16, 4);
  const fontSize = lines.length > 2 ? 84 : 100;
  const lh = fontSize * 1.22;
  const blockH = (lines.length - 1) * lh;
  // A carousel slide's supporting line sits under the headline; the pair stays centred.
  const bodyLines = opts.body?.trim() && !end ? wrap(opts.body.trim(), opts.aspectRatio === "16:9" ? 48 : 26, 3) : [];
  const bodyLh = 60;
  const bodyH = bodyLines.length ? 90 + (bodyLines.length - 1) * bodyLh : 0;
  const centerY = end ? h * 0.5 : h * 0.47;
  const startY = centerY - (blockH + bodyH) / 2 + fontSize * 0.35;
  const x = w / 2;
  const font = "Rubik, Arial, 'Noto Sans Hebrew', 'Noto Sans Arabic', sans-serif";
  const dir = opts.rtl ? 'direction="rtl"' : "";
  // The CTA always fits on its button: long text gets a smaller size instead of being cut.
  const ctaSize = opts.cta ? Math.max(28, Math.min(42, Math.floor((w - 280) / (opts.cta.length * 0.56)))) : 42;
  const ctaW = opts.cta ? Math.min(w - 160, 120 + Math.round(opts.cta.length * ctaSize * 0.56)) : 0;
  const ctaY = startY + blockH + 150;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  ${opts.backgroundImage ? "" : `<rect width="${w}" height="${h}" fill="${end ? (opts.background ?? "#ffffff") : surface}"/>`}
  <rect x="${x - 60}" y="${startY - fontSize - 70}" width="120" height="12" rx="6" fill="${accent}"/>
  <g font-family="${font}" text-anchor="middle" ${dir}>
    ${lines.map((l, i) => `<text x="${x}" y="${startY + i * lh}" font-size="${fontSize}" font-weight="800" fill="${ink}">${escapeXml(l)}</text>`).join("\n    ")}
    ${bodyLines.map((l, i) => `<text x="${x}" y="${startY + blockH + 90 + i * bodyLh}" font-size="44" font-weight="400" fill="${ink}" opacity="0.72">${escapeXml(l)}</text>`).join("\n    ")}
    ${opts.cta ? `<rect x="${x - ctaW / 2}" y="${ctaY - 62}" width="${ctaW}" height="104" rx="52" fill="${accent}"/><text x="${x}" y="${ctaY + 4}" font-size="${ctaSize}" font-weight="700" fill="#ffffff">${escapeXml(opts.cta.slice(0, 70))}</text>` : ""}
    ${opts.sub ? `<text x="${x}" y="${opts.cta ? ctaY + 130 : startY + blockH + 110}" font-size="40" font-weight="500" fill="${ink}" opacity="0.7" direction="ltr">${escapeXml(opts.sub.slice(0, 60))}</text>` : ""}
    ${opts.logo || opts.backgroundImage ? "" : `<text x="${x}" y="${h - 110}" font-size="36" font-weight="600" fill="${ink}" opacity="0.55">${escapeXml(opts.businessName)}</text>`}
  </g>
</svg>`;
  const sharp = (await import("sharp")).default;
  // On the owner's own template the text is laid over their page (their logo and shapes stay as designed).
  let img = opts.backgroundImage
    ? sharp(await sharp(Buffer.from(opts.backgroundImage), { limitInputPixels: 80_000_000 }).rotate().resize(w, h, { fit: "cover" }).composite([{ input: Buffer.from(svg) }]).png().toBuffer())
    : sharp(Buffer.from(svg));
  if (opts.logo) {
    const size = Math.round(w * 0.3);
    const logo = await sharp(Buffer.from(opts.logo)).resize(size, size, { fit: "inside" }).png().toBuffer();
    const meta = await sharp(logo).metadata();
    img = sharp(await img.png().toBuffer()).composite([{ input: logo, left: Math.round((w - (meta.width ?? size)) / 2), top: Math.round(startY - fontSize - 120 - (meta.height ?? size)) }]);
  }
  return new Uint8Array(await img.png().toBuffer());
}
