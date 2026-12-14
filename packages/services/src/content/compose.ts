import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AppError, createLogger } from "@marketmind/core";
import sharp from "sharp";

/**
 * Reel composer (ffmpeg). Turns planned scenes into one vertical 1080×1920 / 30 fps H.264 Reel:
 *  - every scene is scaled/cropped to 9:16, padded or trimmed to its exact duration (stills get a slow push-in),
 *  - subtitles + on-screen headline are rendered as transparent PNGs with sharp (SVG → Pango handles Hebrew/Arabic bidi),
 *    so no ffmpeg text filters / fonts config are needed,
 *  - per-scene voiceover is laid on the timeline at the scene start (presenter scenes keep their own audio),
 *  - the brand logo sits in the top corner; output is web-optimised (faststart) for Instagram.
 * ffmpeg runs via execFile with an argument array (no shell → no injection) and a hard timeout.
 */
const log = createLogger("compose");

const W = 1080;
const H = 1920;
const FPS = 30;
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

export interface ComposeScene {
  kind: "video" | "image";
  path: string;
  durationSec: number;
  /** Use the clip's own soundtrack (AI presenter). */
  clipAudio?: boolean;
  subtitle?: string;
  headline?: string;
  voicePath?: string;
}

function run(args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const e = err as NodeJS.ErrnoException;
        if (e.code === "ENOENT") return reject(new AppError("VIDEO_GENERATION_FAILED", "ffmpeg is not installed on the worker (set FFMPEG_PATH)", { retryable: false, details: { ffmpegMissing: true } }));
        return reject(Object.assign(err, { stderr }));
      }
      resolve({ stdout, stderr });
    });
  });
}

/** Media duration in seconds (parsed from ffmpeg's input probe, so ffprobe isn't required). */
export async function mediaDuration(path: string): Promise<number | null> {
  try {
    await run(["-hide_banner", "-i", path], 30_000);
  } catch (err) {
    if (err instanceof AppError) throw err;
    const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec((err as { stderr?: string }).stderr ?? "");
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return null;
}

/** True when the file has an audio stream. */
async function hasAudio(path: string): Promise<boolean> {
  try {
    await run(["-hide_banner", "-i", path], 30_000);
  } catch (err) {
    if (err instanceof AppError) throw err;
    return /Stream #\d+:\d+.*Audio:/.test((err as { stderr?: string }).stderr ?? "");
  }
  return false;
}

// ───────────── Caption images ─────────────

function escapeXml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (`${cur} ${w}`.trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = `${cur} ${w}`.trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1]}…`;
    return kept;
  }
  return lines;
}

const clean = (s?: string) => (s ?? "").replace(/\p{Extended_Pictographic}|️/gu, "").replace(/\s+/g, " ").trim();

const FONT = "'Noto Sans Hebrew', 'Noto Sans Arabic', 'Heebo', 'Assistant', 'Arial', sans-serif";

/** Transparent 1080×1920 PNG: headline near the top, subtitle in the lower third (above Instagram's UI). */
export async function captionPng(opts: { headline?: string; subtitle?: string; rtl: boolean; accent?: string }): Promise<Buffer> {
  const dir = opts.rtl ? "rtl" : "ltr";
  const parts: string[] = [];
  const block = (lines: string[], size: number, yTop: number, bg: string, weight: number) => {
    const lh = Math.round(size * 1.3);
    const padX = 36;
    const padY = 22;
    const widest = Math.max(...lines.map((l) => l.length));
    const boxW = Math.min(W - 96, Math.round(widest * size * 0.56) + padX * 2);
    const boxH = lines.length * lh + padY * 2;
    const x = (W - boxW) / 2;
    parts.push(`<rect x="${x}" y="${yTop}" width="${boxW}" height="${boxH}" rx="28" fill="${bg}"/>`);
    lines.forEach((l, i) => {
      parts.push(
        `<text x="${W / 2}" y="${yTop + padY + lh * i + size}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="#ffffff" text-anchor="middle" direction="${dir}">${escapeXml(l)}</text>`,
      );
    });
  };
  const headline = clean(opts.headline);
  const subtitle = clean(opts.subtitle);
  if (headline) block(wrap(headline, 22, 2), 64, 250, opts.accent ? `${opts.accent}e6` : "rgba(17,17,17,0.82)", 800);
  if (subtitle) {
    const lines = wrap(subtitle, 30, 3);
    block(lines, 50, 1430 - (lines.length - 1) * 33, "rgba(0,0,0,0.62)", 700);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Normalises any still (webp, svg, heic-ish) to PNG so ffmpeg reads it reliably. */
export async function toPng(bytes: Uint8Array, width?: number): Promise<Buffer> {
  const img = sharp(Buffer.from(bytes), { limitInputPixels: 80_000_000 }).rotate();
  return (width ? img.resize({ width, withoutEnlargement: false }) : img).png().toBuffer();
}

// ───────────── Composition ─────────────

export async function composeReel(opts: { scenes: ComposeScene[]; workDir: string; outPath: string; logoPath?: string; rtl: boolean; accent?: string }): Promise<{ durationSec: number }> {
  const { scenes } = opts;
  if (!scenes.length) throw new AppError("VIDEO_GENERATION_FAILED", "Nothing to compose");
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y"];
  const filters: string[] = [];
  let idx = 0;
  const total = scenes.reduce((a, s) => a + s.durationSec, 0);

  // Inputs: scene media, caption PNG, voice (optional) per scene; then logo; then a silent bed.
  const sceneIn: number[] = [];
  const capIn: number[] = [];
  const voiceIn: (number | null)[] = [];
  const clipHasAudio: boolean[] = [];
  for (const [i, s] of scenes.entries()) {
    if (s.kind === "image") args.push("-loop", "1", "-framerate", String(FPS), "-t", s.durationSec.toFixed(2), "-i", s.path);
    else args.push("-i", s.path);
    sceneIn.push(idx++);
    const cap = join(opts.workDir, `cap-${i}.png`);
    await writeFile(cap, await captionPng({ headline: s.headline, subtitle: s.subtitle, rtl: opts.rtl, accent: opts.accent }));
    args.push("-i", cap);
    capIn.push(idx++);
    if (s.voicePath && !s.clipAudio) {
      args.push("-i", s.voicePath);
      voiceIn.push(idx++);
    } else voiceIn.push(null);
    clipHasAudio.push(s.kind === "video" && !!s.clipAudio && (await hasAudio(s.path)));
  }
  let logoIn: number | null = null;
  if (opts.logoPath) {
    args.push("-i", opts.logoPath);
    logoIn = idx++;
  }
  args.push("-f", "lavfi", "-t", total.toFixed(2), "-i", "anullsrc=r=44100:cl=stereo");
  const silenceIn = idx++;

  let t = 0;
  const audioLabels: string[] = [`[${silenceIn}:a]`];
  for (const [i, s] of scenes.entries()) {
    const d = s.durationSec.toFixed(3);
    const v =
      s.kind === "image"
        ? // Slow push-in on stills (crop window drifts down) — cheap and smooth.
          `[${sceneIn[i]}:v]scale=${Math.round(W * 1.1)}:${Math.round(H * 1.1)}:force_original_aspect_ratio=increase,crop=${Math.round(W * 1.1)}:${Math.round(H * 1.1)},crop=${W}:${H}:x='(in_w-out_w)/2':y='(in_h-out_h)*t/${d}',setsar=1,fps=${FPS},trim=duration=${d},setpts=PTS-STARTPTS,format=yuv420p`
        : `[${sceneIn[i]}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=${d},trim=duration=${d},setpts=PTS-STARTPTS,format=yuv420p`;
    filters.push(`${v},fade=t=in:st=0:d=0.18[v${i}]`);
    filters.push(`[v${i}][${capIn[i]}:v]overlay=0:0:format=auto,format=yuv420p[s${i}]`);
    const delay = Math.round(t * 1000);
    if (voiceIn[i] !== null) {
      filters.push(`[${voiceIn[i]}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${d},asetpts=PTS-STARTPTS,adelay=${delay}|${delay}[a${i}]`);
      audioLabels.push(`[a${i}]`);
    } else if (clipHasAudio[i]) {
      filters.push(`[${sceneIn[i]}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${d},asetpts=PTS-STARTPTS,adelay=${delay}|${delay}[a${i}]`);
      audioLabels.push(`[a${i}]`);
    }
    t += s.durationSec;
  }
  filters.push(`${scenes.map((_, i) => `[s${i}]`).join("")}concat=n=${scenes.length}:v=1:a=0[vc]`);
  if (logoIn !== null) {
    filters.push(`[${logoIn}:v]scale=170:-1,format=rgba,colorchannelmixer=aa=0.92[logo]`);
    filters.push(`[vc][logo]overlay=${opts.rtl ? "48" : "W-w-48"}:96[vout]`);
  } else filters.push(`[vc]null[vout]`);
  filters.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:normalize=0:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11,atrim=0:${total.toFixed(3)}[aout]`);

  args.push(
    "-filter_complex", filters.join(";"),
    "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", String(FPS),
    "-c:a", "aac", "-b:a", "160k", "-ar", "44100",
    "-movflags", "+faststart", "-t", total.toFixed(3),
    opts.outPath,
  );
  const started = Date.now();
  try {
    await run(args, 10 * 60_000);
  } catch (err) {
    if (err instanceof AppError) throw err;
    log.error("compose.ffmpeg_failed", { stderr: String((err as { stderr?: string }).stderr ?? "").slice(-1500) });
    throw new AppError("VIDEO_GENERATION_FAILED", "Reel composition failed", { cause: err });
  }
  log.info("compose.done", { scenes: scenes.length, durationSec: total, ms: Date.now() - started });
  return { durationSec: total };
}

/** A JPEG frame (cover image) from the composed Reel. */
export async function extractCover(videoPath: string, outPath: string, atSec = 1): Promise<void> {
  await run(["-hide_banner", "-loglevel", "error", "-y", "-ss", String(atSec), "-i", videoPath, "-frames:v", "1", "-q:v", "3", outPath], 60_000);
}
