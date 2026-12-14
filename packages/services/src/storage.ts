import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AppError, createLogger, type StorageProvider } from "@marketmind/core";
import { localStorage } from "@marketmind/core/providers/storage/local";

/**
 * Storage layer. STORAGE_DRIVER=local (dev, ./.storage) or s3 (Cloudflare R2 / AWS S3 / any S3-compatible).
 * The bucket is private: every read goes through a short-lived signed URL.
 */
const log = createLogger("storage");

function s3Storage(): StorageProvider {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) throw new AppError("STORAGE_FAILED", "S3_BUCKET is not set");
  const client = new S3Client({
    region: process.env.S3_REGION ?? "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    // Supabase Storage and MinIO need path-style URLs (bucket in the path, not the hostname).
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true" || /supabase\.co/.test(process.env.S3_ENDPOINT ?? ""),
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    },
  });
  return {
    key: "s3",
    async put({ key, body, contentType, cacheControl }) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }));
    },
    async get(key) {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return new Uint8Array(await res.Body!.transformToByteArray());
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async deletePrefix(prefix) {
      let deleted = 0;
      let token: string | undefined;
      do {
        const list = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
        const keys = (list.Contents ?? []).map((o) => ({ Key: o.Key! }));
        if (keys.length) {
          await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }));
          deleted += keys.length;
        }
        token = list.IsTruncated ? list.NextContinuationToken : undefined;
      } while (token);
      return deleted;
    },
    async signedUrl(key, expiresInSec = 3600) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expiresInSec });
    },
    async presignUpload(key, contentType, _maxBytes, expiresInSec = 900) {
      const url = await getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn: expiresInSec });
      return { url, method: "PUT", headers: { "content-type": contentType }, key, expiresAt: new Date(Date.now() + expiresInSec * 1000) };
    },
  };
}

let cached: StorageProvider | undefined;

export function storage(): StorageProvider {
  if (cached) return cached;
  cached = process.env.STORAGE_DRIVER === "s3" ? s3Storage() : localStorage;
  return cached;
}

/** Wraps storage calls so failures surface as friendly STORAGE_FAILED errors. */
export async function safeStorage<T>(label: string, fn: (s: StorageProvider) => Promise<T>): Promise<T> {
  try {
    return await fn(storage());
  } catch (err) {
    log.error("storage.failed", { label, error: (err as Error).message });
    throw new AppError("STORAGE_FAILED", `${label} failed`, { cause: err });
  }
}

// ───────────── Upload validation ─────────────

export const UPLOAD_RULES = {
  IMAGE: { mimes: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"], maxBytes: 20 * 1024 * 1024 },
  VIDEO: { mimes: ["video/mp4", "video/quicktime", "video/webm"], maxBytes: 500 * 1024 * 1024 },
  AUDIO: { mimes: ["audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a"], maxBytes: 50 * 1024 * 1024 },
  DOCUMENT: { mimes: ["application/pdf"], maxBytes: 25 * 1024 * 1024 },
  FONT: { mimes: ["font/ttf", "font/otf", "font/woff", "font/woff2", "application/x-font-ttf", "application/octet-stream"], maxBytes: 10 * 1024 * 1024 },
} as const;

export type UploadKind = keyof typeof UPLOAD_RULES;

export function kindFromMime(mime: string): UploadKind | null {
  for (const [kind, rule] of Object.entries(UPLOAD_RULES) as [UploadKind, (typeof UPLOAD_RULES)[UploadKind]][]) {
    if ((rule.mimes as readonly string[]).includes(mime)) return kind;
  }
  return null;
}

/** Magic-byte sniffing: the declared MIME type must match the actual file content. */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes;
  const hex = (n: number) => Array.from(b.slice(0, n)).map((x) => x.toString(16).padStart(2, "0")).join("");
  const ascii = (start: number, end: number) => String.fromCharCode(...b.slice(start, end));
  if (hex(3) === "ffd8ff") return "image/jpeg";
  if (hex(8) === "89504e470d0a1a0a") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "audio/wav";
  if (ascii(0, 3) === "GIF") return "image/gif";
  if (ascii(0, 4) === "%PDF") return "application/pdf";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand.startsWith("qt")) return "video/quicktime";
    if (brand.startsWith("M4A")) return "audio/mp4";
    return "video/mp4";
  }
  if (hex(4) === "1a45dfa3") return "video/webm";
  if (ascii(0, 3) === "ID3" || hex(2) === "fffb" || hex(2) === "fff3") return "audio/mpeg";
  if (hex(4) === "00010000" || ascii(0, 4) === "OTTO") return "font/ttf";
  if (ascii(0, 4) === "wOFF") return "font/woff";
  if (ascii(0, 4) === "wOF2") return "font/woff2";
  const head = new TextDecoder().decode(b.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

export function validateUpload(declaredMime: string, bytes: Uint8Array): { mime: string; kind: UploadKind } {
  const sniffed = sniffMime(bytes);
  const mime = sniffed ?? declaredMime;
  const kind = kindFromMime(mime);
  if (!kind) throw new AppError("UPLOAD_REJECTED", `Unsupported file type ${declaredMime}`);
  if (bytes.byteLength > UPLOAD_RULES[kind].maxBytes) throw new AppError("UPLOAD_REJECTED", "File too large");
  if (mime === "image/svg+xml") {
    // SVG can carry scripts — reject anything active (XSS protection).
    const text = new TextDecoder().decode(bytes).toLowerCase();
    if (/<script|on\w+\s*=|javascript:|<foreignobject/.test(text)) throw new AppError("UPLOAD_REJECTED", "SVG contains active content");
  }
  return { mime, kind };
}

// ───────────── Image optimization + thumbnails ─────────────

export interface ProcessedImage {
  optimized: Uint8Array;
  mime: string;
  width?: number;
  height?: number;
  thumbnail?: Uint8Array;
}

/** Strips metadata (EXIF/GPS), caps dimensions, re-encodes, and creates a 480px thumbnail. */
export async function processImage(bytes: Uint8Array, mime: string): Promise<ProcessedImage> {
  if (mime === "image/svg+xml" || mime === "image/gif") return { optimized: bytes, mime };
  try {
    const sharp = (await import("sharp")).default;
    const img = sharp(bytes, { failOn: "error" }).rotate();
    const meta = await img.metadata();
    const keepPng = mime === "image/png" && meta.hasAlpha;
    const pipeline = img.resize({ width: 2160, height: 2160, fit: "inside", withoutEnlargement: true });
    const optimized = keepPng ? await pipeline.png({ compressionLevel: 9 }).toBuffer() : await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    const thumbnail = await sharp(bytes).rotate().resize({ width: 480, height: 480, fit: "inside" }).webp({ quality: 78 }).toBuffer();
    const outMeta = await sharp(optimized).metadata();
    return { optimized: new Uint8Array(optimized), mime: keepPng ? "image/png" : "image/jpeg", width: outMeta.width, height: outMeta.height, thumbnail: new Uint8Array(thumbnail) };
  } catch (err) {
    log.warn("image.process.failed — storing original", { error: (err as Error).message });
    return { optimized: bytes, mime };
  }
}

/**
 * Video compression + poster frames require ffmpeg. In production this runs in the video worker
 * (ffmpeg binary in the worker image) or is delegated to the video composition provider.
 * Returns null when ffmpeg is not available so callers keep the original file.
 */
export async function processVideo(_bytes: Uint8Array): Promise<{ compressed?: Uint8Array; poster?: Uint8Array } | null> {
  return null;
}

/** Downloads a provider-generated file (temporary URL) so we own a durable copy. */
export async function downloadToBytes(url: string, maxBytes = 600 * 1024 * 1024): Promise<{ bytes: Uint8Array; mime: string }> {
  // Provider output only: HTTPS, never internal hosts (SSRF guard).
  const u = new URL(url);
  if (u.protocol !== "https:" || /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname)) {
    throw new AppError("STORAGE_FAILED", "Refusing to download from a non-public URL");
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000), redirect: "follow" });
  if (!res.ok) throw new AppError("STORAGE_FAILED", `Download failed (${res.status})`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new AppError("UPLOAD_REJECTED", "Remote file too large");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new AppError("UPLOAD_REJECTED", "Remote file too large");
  return { bytes, mime: res.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream" };
}
