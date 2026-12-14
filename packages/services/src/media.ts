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

/**
 * Renders an on-brand text card (brand gradient + headline + business name) as PNG.
 * Used when no image provider is configured, and for quote/tip style posts.
 */
export async function renderBrandCard(opts: { headline: string; sub?: string; businessName: string; colors: string[]; aspectRatio: keyof typeof SIZES; rtl: boolean }): Promise<Uint8Array> {
  const [w, h] = SIZES[opts.aspectRatio];
  const c1 = opts.colors[0] ?? "#6D4AFF";
  const c2 = opts.colors[1] ?? "#FF5C8A";
  const lines = wrap(opts.headline, opts.aspectRatio === "16:9" ? 34 : 20, 5);
  const fontSize = lines.length > 3 ? 76 : 92;
  const startY = h / 2 - ((lines.length - 1) * fontSize * 1.25) / 2;
  const anchor = "middle";
  const x = w / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <circle cx="${w * 0.85}" cy="${h * 0.12}" r="${w * 0.22}" fill="#fff" opacity="0.08"/>
  <circle cx="${w * 0.1}" cy="${h * 0.9}" r="${w * 0.3}" fill="#fff" opacity="0.06"/>
  <g font-family="Rubik, Arial, 'Noto Sans Hebrew', 'Noto Sans Arabic', sans-serif" fill="#fff" text-anchor="${anchor}" ${opts.rtl ? 'direction="rtl"' : ""}>
    ${lines.map((l, i) => `<text x="${x}" y="${startY + i * fontSize * 1.25}" font-size="${fontSize}" font-weight="700">${escapeXml(l)}</text>`).join("\n    ")}
    ${opts.sub ? `<text x="${x}" y="${startY + lines.length * fontSize * 1.25 + 30}" font-size="40" opacity="0.9">${escapeXml(opts.sub.slice(0, 60))}</text>` : ""}
    <text x="${x}" y="${h - 80}" font-size="38" font-weight="600" opacity="0.95">${escapeXml(opts.businessName)}</text>
  </g>
</svg>`;
  const sharp = (await import("sharp")).default;
  return new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
}
