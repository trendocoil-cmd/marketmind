import { safeEqual } from "@marketmind/core/crypto";
import { localStorage, signLocal } from "@marketmind/core/providers/storage/local";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
  pdf: "application/pdf", ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
};

/** Serves dev/local-storage files behind an HMAC-signed, expiring URL (same semantics as S3 presigned GETs). */
export async function GET(request: Request, { params }: RouteContext<"/api/media/local/[...key]">) {
  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local") return new Response("Not found", { status: 404 });
  const { key: parts } = await params;
  const key = parts.map(decodeURIComponent).join("/");
  const url = new URL(request.url);
  const e = Number(url.searchParams.get("e"));
  const s = url.searchParams.get("s") ?? "";
  if (!e || e < Date.now() / 1000 || !safeEqual(s, signLocal(key, e))) return new Response("Forbidden", { status: 403 });
  try {
    const bytes = await localStorage.get(key);
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    const download = url.searchParams.get("download");
    const headers: Record<string, string> = {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3000",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Accept-Ranges": "bytes",
      ...(download ? { "Content-Disposition": `attachment; filename="${download.replace(/[^\w.\-]/g, "_")}"` } : {}),
    };
    // Byte ranges: Safari (and iOS) only play <video> when the server answers Range requests with 206.
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (range && (range[1] || range[2])) {
      const size = bytes.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      return new Response(Buffer.from(bytes.subarray(start, end + 1)), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(Buffer.from(bytes), { headers: { ...headers, "Content-Length": String(bytes.length) } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
