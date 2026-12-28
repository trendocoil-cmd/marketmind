import { westernDigits } from "./digits";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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

/** A transparent full-frame (1080×1920) layer that animates in over the scene: fades in and rises `rise` px, starting at `delay` s. */
export interface ComposeLayer { path: string; delay: number; rise: number; drift?: number }

export interface ComposeScene {
  kind: "video" | "image";
  path: string;
  /** Designed scene: the base is a static backdrop (no push-in) and the layers carry the motion. */
  layers?: ComposeLayer[];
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

/** Cuts [fromSec, toSec) of an audio file into a new mp3 (re-encoded, so cuts are sample-accurate). */
export async function cutAudio(input: string, fromSec: number, toSec: number, out: string): Promise<void> {
  await run(["-v", "error", "-y", "-ss", fromSec.toFixed(3), "-to", toSec.toFixed(3), "-i", input, "-c:a", "libmp3lame", "-b:a", "160k", out], 60_000);
}

/** Plays a finished video slightly faster (picture and sound together). */
export async function speedVideo(input: string, out: string, factor: number): Promise<void> {
  const f = Math.min(1.08, Math.max(1, factor)).toFixed(4);
  await run(["-v", "error", "-y", "-threads", "1", "-i", input, "-filter_complex", `[0:v]setpts=PTS/${f}[v];[0:a]atempo=${f}[a]`, "-map", "[v]", "-map", "[a]", ...LOW_MEMORY, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-x264-params", "rc-lookahead=10:sync-lookahead=0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], 300_000);
}

/** Plays a voice clip slightly faster (factor ≤ 1.15 keeps it natural); returns mp3 bytes. */
export async function speedAudio(bytes: Uint8Array, factor: number): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), "mm-tempo-"));
  try {
    const inp = join(dir, "in.mp3");
    const out = join(dir, "out.mp3");
    await writeFile(inp, bytes);
    await run(["-v", "error", "-y", "-i", inp, "-af", `atempo=${Math.min(1.15, Math.max(1, factor)).toFixed(3)}`, "-c:a", "libmp3lame", "-b:a", "160k", out], 60_000);
    return new Uint8Array(await readFile(out));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Pauses in a voice take: [start, end] of every stretch quieter than -35 dB for at least `minSec`. */
export async function silences(path: string, minSec = 0.22): Promise<[number, number][]> {
  let stderr = "";
  try {
    const r = await run(["-hide_banner", "-i", path, "-af", `silencedetect=noise=-35dB:d=${minSec}`, "-f", "null", "-"], 60_000);
    stderr = r.stderr;
  } catch (err) {
    if (err instanceof AppError) throw err;
    stderr = (err as { stderr?: string }).stderr ?? "";
  }
  const out: [number, number][] = [];
  let start: number | null = null;
  for (const line of stderr.split("\n")) {
    const a = /silence_start: (-?[\d.]+)/.exec(line);
    const b = /silence_end: ([\d.]+)/.exec(line);
    if (a) start = Math.max(0, Number(a[1]));
    if (b && start !== null) {
      out.push([start, Number(b[1])]);
      start = null;
    }
  }
  return out;
}

/** A soft built-in transition swoosh (filtered pink noise with a quick swell), used when no vendor SFX exists. */
export async function synthWhoosh(out: string): Promise<void> {
  await run(["-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=0.7:c=pink:r=44100:a=0.6", "-af", "highpass=f=500,lowpass=f=6000,afade=t=in:st=0:d=0.32:curve=qsin,afade=t=out:st=0.32:d=0.38:curve=qsin,volume=0.5", "-ac", "2", out], 30_000);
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

const clean = (s?: string) => westernDigits(s ?? "").replace(/\p{Extended_Pictographic}|️/gu, "").replace(/\s+/g, " ").trim();

const FONT = "'Noto Sans Hebrew', 'Noto Sans Arabic', 'Heebo', 'Assistant', 'Arial', sans-serif";

/** Transparent 1080×1920 PNG: headline near the top, subtitle in the lower third (above Instagram's UI). */
export async function captionPng(opts: { headline?: string; subtitle?: string; rtl: boolean; accent?: string }): Promise<Buffer> {
  const dir = opts.rtl ? "rtl" : "ltr";
  const parts: string[] = [];
  // Clean, light style: the headline is big white type with a soft shadow (no box); the subtitle sits in a white pill.
  const defs = `<defs><filter id="sh" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation="10"/><feOffset dy="4" result="b"/><feComponentTransfer><feFuncA type="linear" slope="0.55"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="pill" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="6"/><feComponentTransfer><feFuncA type="linear" slope="0.18"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
  parts.push(defs);
  const headline = clean(opts.headline);
  const subtitle = clean(opts.subtitle);
  if (headline) {
    // A white label with dark type: readable on any footage, in the same clean family as the subtitles.
    const lines = wrap(headline, 20, 2);
    const size = 58;
    const lh = Math.round(size * 1.28);
    const padX = 44;
    const padY = 26;
    const widest = Math.max(...lines.map((l) => l.length));
    const boxW = Math.min(W - 140, Math.round(widest * size * 0.56) + padX * 2);
    const boxH = lines.length * lh + padY * 2;
    const x = (W - boxW) / 2;
    const yTop = 230;
    parts.push(`<rect x="${x}" y="${yTop}" width="${boxW}" height="${boxH}" rx="30" fill="#ffffff" fill-opacity="0.96" filter="url(#pill)"/>`);
    lines.forEach((l, i) => {
      parts.push(`<text x="${W / 2}" y="${yTop + padY + lh * i + size * 1.0}" font-family="${FONT}" font-size="${size}" font-weight="800" fill="${i === lines.length - 1 && lines.length > 1 && opts.accent ? opts.accent : "#111318"}" text-anchor="middle" direction="${dir}">${escapeXml(l)}</text>`);
    });
  }
  if (subtitle) {
    const lines = wrap(subtitle, 30, 3);
    const size = 46;
    const lh = Math.round(size * 1.36);
    const padX = 40;
    const padY = 24;
    const widest = Math.max(...lines.map((l) => l.length));
    const boxW = Math.min(W - 112, Math.round(widest * size * 0.55) + padX * 2);
    const boxH = lines.length * lh + padY * 2;
    const x = (W - boxW) / 2;
    const yTop = 1440 - (lines.length - 1) * 30;
    parts.push(`<rect x="${x}" y="${yTop}" width="${boxW}" height="${boxH}" rx="30" fill="#ffffff" fill-opacity="0.95" filter="url(#pill)"/>`);
    lines.forEach((l, i) => {
      parts.push(`<text x="${W / 2}" y="${yTop + padY + lh * i + size * 1.02}" font-family="${FONT}" font-size="${size}" font-weight="600" fill="#111318" text-anchor="middle" direction="${dir}">${escapeXml(l)}</text>`);
    });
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

/**
 * Memory-safe settings for every encode: hosts report many CPU cores, and ffmpeg would keep dozens of 1080×1920
 * frames per core in memory. Two threads is plenty for a 30-second Reel.
 */
export const LOW_MEMORY = ["-threads", "2"] as const;
const LOW_MEMORY_FILTERS = ["-filter_threads", "1", "-filter_complex_threads", "1"];

/**
 * One scene at a time, then a plain join. Doing it all in one ffmpeg graph held every scene's frames at once
 * (~1.9 GB for a 7-scene Reel) and the 1 GB worker was killed in the middle of every Reel. Scenes are encoded
 * alike, so joining them copies the picture without re-encoding; the sound is mixed in the same last step.
 */
export async function composeReel(opts: { scenes: ComposeScene[]; workDir: string; outPath: string; logoPath?: string; rtl: boolean; accent?: string; musicPath?: string; whooshPath?: string }): Promise<{ durationSec: number }> {
  const { scenes } = opts;
  if (!scenes.length) throw new AppError("VIDEO_GENERATION_FAILED", "Nothing to compose");
  const started = Date.now();
  // Scene boundaries sit on whole frames, so rounding never adds up and the voice stays in sync.
  const bounds = [0];
  for (const s of scenes) bounds.push(bounds.at(-1)! + s.durationSec);
  const frameAt = bounds.map((x) => Math.round(x * FPS));
  const total = frameAt.at(-1)! / FPS;
  try {
    const parts: string[] = [];
    for (const [i, s] of scenes.entries()) {
      parts.push(await renderScenePart(s, i, Math.max(1, frameAt[i + 1]! - frameAt[i]!), opts));
    }
    const list = join(opts.workDir, "parts.txt");
    await writeFile(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
    await joinWithSound(scenes, frameAt.map((f) => f / FPS), total, list, opts);
  } catch (err) {
    if (err instanceof AppError) throw err;
    log.error("compose.ffmpeg_failed", { stderr: String((err as { stderr?: string }).stderr ?? "").slice(-1500) });
    throw new AppError("VIDEO_GENERATION_FAILED", "Reel composition failed", { cause: err });
  }
  log.info("compose.done", { scenes: scenes.length, durationSec: total, ms: Date.now() - started });
  return { durationSec: total };
}

/** The picture of one scene (media, motion layers, captions, logo) as a silent mp4 of exactly `frames` frames. */
async function renderScenePart(s: ComposeScene, i: number, frames: number, opts: Parameters<typeof composeReel>[0]): Promise<string> {
  const d = (frames / FPS).toFixed(3);
  // Decoders run on one thread too: each extra one holds its own full frames.
  const still = ["-threads", "1", "-loop", "1", "-framerate", String(FPS), "-t", d, "-i"];
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y", ...LOW_MEMORY_FILTERS];
  const filters: string[] = [];
  let idx = 0;
  const push = !s.layers && s.kind === "image";
  if (s.kind === "image") {
    // Sized once here instead of on every frame inside ffmpeg.
    const k = push ? 1.1 : 1;
    const sized = join(opts.workDir, `sized-${i}.png`);
    await writeFile(sized, await sharp(await readFile(s.path), { limitInputPixels: 80_000_000 }).resize(Math.round(W * k), Math.round(H * k), { fit: "cover" }).png({ compressionLevel: 3 }).toBuffer());
    args.push(...still, sized);
  } else args.push("-threads", "1", "-i", s.path);
  idx++;
  const v = push
    ? // Slow push-in on stills (crop window drifts down) — cheap and smooth.
      `[0:v]crop=${W}:${H}:x='(in_w-out_w)/2':y='(in_h-out_h)*t/${d}',setsar=1,fps=${FPS},format=yuv420p`
    : s.kind === "image"
      ? `[0:v]setsar=1,fps=${FPS},format=yuv420p`
      : `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=${d},trim=duration=${d},setpts=PTS-STARTPTS,format=yuv420p`;
  // Clean cuts between scenes (a dip to black flashes on light designs); only the opening fades in.
  filters.push(`${v}${i === 0 ? ",fade=t=in:st=0:d=0.18" : ""}[b]`);
  let base = "b";
  // Motion layers: each fades in and rises into place with an ease-out (cubic), then drifts gently.
  for (const [k, l] of (s.layers ?? []).entries()) {
    args.push(...still, l.path);
    const p = `min(max((t-${l.delay})/0.6,0),1)`;
    const y = `${l.rise}*pow(1-${p},3)-${l.drift ?? 0}*t/${d}`;
    filters.push(`[${idx++}:v]format=rgba,setpts=PTS-STARTPTS,fade=t=in:st=${l.delay}:d=0.45:alpha=1[l${k}]`);
    filters.push(`[${base}][l${k}]overlay=x=0:y='${y}':eval=frame:format=auto[b${k}]`);
    base = `b${k}`;
  }
  const cap = join(opts.workDir, `cap-${i}.png`);
  await writeFile(cap, await captionPng({ headline: s.headline, subtitle: s.subtitle, rtl: opts.rtl, accent: opts.accent }));
  args.push("-i", cap);
  filters.push(`[${base}][${idx++}:v]overlay=0:0:format=auto[c]`);
  base = "c";
  if (opts.logoPath) {
    args.push("-i", opts.logoPath);
    filters.push(`[${idx++}:v]scale=170:-1,format=rgba,colorchannelmixer=aa=0.92[logo]`);
    filters.push(`[c][logo]overlay=${opts.rtl ? "48" : "W-w-48"}:96[d]`);
    base = "d";
  }
  filters.push(`[${base}]format=yuv420p[vout]`);
  const out = join(opts.workDir, `part-${i}.mp4`);
  args.push(
    "-filter_complex", filters.join(";"), "-map", "[vout]", "-an", "-frames:v", String(frames),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", String(FPS), "-video_track_timescale", "15360", ...LOW_MEMORY, "-x264-params", "rc-lookahead=10:sync-lookahead=0", out,
  );
  await run(args, 5 * 60_000);
  return out;
}

/** Joins the scene pictures (no re-encode) and mixes the voice, cut swooshes and ducked music under them. */
async function joinWithSound(scenes: ComposeScene[], starts: number[], total: number, list: string, opts: Parameters<typeof composeReel>[0]): Promise<void> {
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y", ...LOW_MEMORY_FILTERS, "-f", "concat", "-safe", "0", "-i", list, "-f", "lavfi", "-t", total.toFixed(3), "-i", "anullsrc=r=44100:cl=stereo"];
  let idx = 2;
  const filters: string[] = [];
  const labels = ["[1:a]"];
  for (const [i, s] of scenes.entries()) {
    const src = s.clipAudio ? (s.kind === "video" && (await hasAudio(s.path)) ? s.path : null) : s.voicePath;
    if (!src) continue;
    const delay = Math.round(starts[i]! * 1000);
    args.push("-vn", "-i", src);
    filters.push(`[${idx++}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${(starts[i + 1]! - starts[i]!).toFixed(3)},asetpts=PTS-STARTPTS,adelay=${delay}|${delay}[a${i}]`);
    labels.push(`[a${i}]`);
  }
  // Soft "motion" swoosh on every cut (slightly before it, so it lands on the transition).
  if (opts.whooshPath && scenes.length > 1) {
    const cuts = starts.slice(1, -1);
    args.push("-i", opts.whooshPath);
    filters.push(`[${idx++}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.45,asplit=${cuts.length}${cuts.map((_, k) => `[w${k}]`).join("")}`);
    for (const [k, c] of cuts.entries()) {
      const ms = Math.max(0, Math.round((c - 0.18) * 1000));
      filters.push(`[w${k}]adelay=${ms}|${ms}[wd${k}]`);
      labels.push(`[wd${k}]`);
    }
  }
  filters.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=first[speech]`);
  if (opts.musicPath) {
    // Music bed under the voice: ducked whenever someone speaks, faded in/out at the edges.
    args.push("-stream_loop", "-1", "-i", opts.musicPath);
    filters.push(`[${idx++}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.32,afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, total - 1.5).toFixed(2)}:d=1.5[mus]`);
    filters.push(`[speech]asplit=2[sp1][sp2]`);
    filters.push(`[mus][sp1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck]`);
    filters.push(`[sp2][duck]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,atrim=0:${total.toFixed(3)}[aout]`);
  } else filters.push(`[speech]loudnorm=I=-14:TP=-1.5:LRA=11,atrim=0:${total.toFixed(3)}[aout]`);
  args.push("-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-movflags", "+faststart", "-t", total.toFixed(3), opts.outPath);
  await run(args, 5 * 60_000);
}

/** A JPEG frame (cover image) from the composed Reel. */
export async function extractCover(videoPath: string, outPath: string, atSec = 1): Promise<void> {
  await run(["-hide_banner", "-loglevel", "error", "-y", "-ss", String(atSec), "-i", videoPath, "-frames:v", "1", "-q:v", "3", outPath], 60_000);
}

// ───────────── Designed screen scenes (real screenshot in a device, kinetic headline) ─────────────

/**
 * Builds a designed scene around one of the owner's real screenshots, in the style of a product ad:
 * a clean brand backdrop, a bold headline (last line in the accent colour) and the screenshot inside a phone
 * (mobile) or browser window (desktop) — or, for an already designed graphic, floating with a soft shadow.
 * Returns the static backdrop and the layers that animate in.
 */
/** The backdrop of the owner's own ad (sampled from their video): page colour and two soft corner shapes. */
export interface ScreenLook { base: string; glowTop: string; glowBottom: string }

export async function renderScreenScene(opts: { image: Uint8Array; view: "mobile_screen" | "desktop_screen" | "mockup"; headline: string; accent: string; surface: string; ink: string; rtl: boolean; dir: string; key: string; look?: ScreenLook | null; height?: number; deviceBottom?: number; background?: Uint8Array }): Promise<{ base: string; layers: ComposeLayer[] }> {
  const { accent, ink } = opts;
  // Canvas: a 9:16 Reel scene by default; a post passes its own height (no subtitles, so the device can go lower).
  const H = opts.height ?? 1920;
  const base = join(opts.dir, `${opts.key}-base.png`);
  // The owner's own ad look when we have it (their page colour + two soft corner shapes), else a plain white page.
  const lk = opts.look;
  const backdrop = lk
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${lk.base}"/><circle cx="${W * 0.86}" cy="${H * 0.04}" r="${W * 0.52}" fill="${lk.glowTop}"/><circle cx="${W * 0.04}" cy="${H * 1.0}" r="${W * 0.46}" fill="${lk.glowBottom}"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#ffffff"/></svg>`;
  // The owner's own template, when they uploaded one, is the page itself.
  await writeFile(base, opts.background
    ? await sharp(Buffer.from(opts.background), { limitInputPixels: 80_000_000 }).rotate().resize(W, H, { fit: "cover" }).png().toBuffer()
    : await sharp(Buffer.from(backdrop)).png().toBuffer());

  // Headline layer.
  const lines = wrap(clean(opts.headline), 18, 2);
  const size = lines.some((l) => l.length > 14) ? 68 : 78;
  const hl = join(opts.dir, `${opts.key}-hl.png`);
  const dir = opts.rtl ? "rtl" : "ltr";
  const texts = lines
    .map((l, i) => `<text x="${W / 2}" y="${230 + i * size * 1.18}" font-family="${FONT}" font-size="${size}" font-weight="800" fill="${i === lines.length - 1 && lines.length > 1 ? accent : ink}" text-anchor="middle" direction="${dir}">${escapeXml(l)}</text>`)
    .join("");
  await writeFile(hl, await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${texts}</svg>`)).png().toBuffer());

  // Device layer.
  const top = lines.length > 1 ? 420 : 340;
  // The device ends above the subtitle band (≈ y 1400) so captions never cover the screen.
  const maxH = (opts.deviceBottom ?? 1340) - top;
  const src = sharp(Buffer.from(opts.image), { limitInputPixels: 80_000_000 }).rotate();
  const meta = await src.metadata();
  const ratio = (meta.height ?? 1) / (meta.width ?? 1);
  let shot: Buffer;
  let frame: { w: number; h: number; svg: string; ix: number; iy: number };
  const roundMask = (w: number, h: number, r: number) => Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`);
  // A short phone crop (e.g. one chat bubble group) reads better as a floating card than in a half-empty phone.
  const view = opts.view === "mobile_screen" && ratio < 1.45 ? "mockup" : opts.view;
  if (view === "mobile_screen") {
    // A real phone proportion (≈ 1:2) whatever the screenshot's length: long ones are cropped from the top,
    // short ones sit at the top of a white screen.
    const bezel = 16;
    const ih = Math.min(1120, maxH - bezel * 2);
    const iw = Math.round(ih / 2.05);
    // A real phone: a status bar (time, signal, battery) with the Dynamic Island on top, the screenshot below it.
    const bar = Math.round(iw * 0.13);
    const ch = ih - bar;
    const fitted = await src.resize({ width: iw }).png().toBuffer();
    const fh = (await sharp(fitted).metadata()).height ?? ch;
    const content = fh >= ch
      ? await sharp(fitted).extract({ left: 0, top: 0, width: iw, height: ch }).png().toBuffer()
      : await sharp({ create: { width: iw, height: ch, channels: 4, background: "#ffffff" } }).composite([{ input: fitted, left: 0, top: Math.round(Math.min(90, (ch - fh) / 2)) }]).png().toBuffer();
    const islandW = Math.round(iw * 0.3);
    const status = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${iw}" height="${bar}"><rect width="${iw}" height="${bar}" fill="#ffffff"/>
      <rect x="${(iw - islandW) / 2}" y="${Math.round(bar * 0.22)}" width="${islandW}" height="${Math.round(bar * 0.5)}" rx="${Math.round(bar * 0.25)}" fill="#0b0b0f"/>
      <text x="${Math.round(iw * 0.13)}" y="${Math.round(bar * 0.62)}" font-family="${FONT}" font-size="${Math.round(bar * 0.36)}" font-weight="700" fill="#111318" text-anchor="middle">9:41</text>
      <g fill="#111318" transform="translate(${Math.round(iw * 0.76)} ${Math.round(bar * 0.36)})"><rect x="0" y="9" width="4" height="6" rx="1"/><rect x="6" y="6" width="4" height="9" rx="1"/><rect x="12" y="3" width="4" height="12" rx="1"/><rect x="26" y="2" width="26" height="13" rx="4" fill="none" stroke="#111318" stroke-width="2"/><rect x="29" y="5" width="18" height="7" rx="2"/></g></svg>`);
    const screen = await sharp({ create: { width: iw, height: ih, channels: 4, background: "#ffffff" } })
      .composite([{ input: await sharp(status).png().toBuffer(), left: 0, top: 0 }, { input: content, left: 0, top: bar }])
      .png()
      .toBuffer();
    shot = await sharp(screen).composite([{ input: roundMask(iw, ih, 48), blend: "dest-in" }]).png().toBuffer();
    const w = iw + bezel * 2;
    const h = ih + bezel * 2;
    frame = { w, h, ix: bezel, iy: bezel, svg: `<rect width="${w}" height="${h}" rx="64" fill="#0b0b0f"/>` };
  } else if (view === "desktop_screen") {
    const bar = 52;
    const iw = 960;
    const ih = Math.min(Math.round(iw * ratio), maxH - bar - 200);
    shot = await src.resize(iw, ih, { fit: "cover", position: "top" }).png().toBuffer();
    const h = ih + bar;
    frame = {
      w: iw, h, ix: 0, iy: bar,
      svg: `<rect width="${iw}" height="${h}" rx="22" fill="#ffffff"/><rect width="${iw}" height="${bar}" rx="22" fill="#eef0f4"/><rect y="${bar - 22}" width="${iw}" height="22" fill="#eef0f4"/>
        <circle cx="34" cy="${bar / 2}" r="8" fill="#ff5f57"/><circle cx="60" cy="${bar / 2}" r="8" fill="#febc2e"/><circle cx="86" cy="${bar / 2}" r="8" fill="#28c840"/>`,
    };
  } else {
    const maxW = 960;
    let iw = maxW;
    let ih = Math.round(iw * ratio);
    if (ih > maxH - 120) {
      ih = maxH - 120;
      iw = Math.round(ih / ratio);
    }
    shot = await src.resize(iw, ih, { fit: "cover" }).composite([{ input: roundMask(iw, ih, 32), blend: "dest-in" }]).png().toBuffer();
    frame = { w: iw, h: ih, ix: 0, iy: 0, svg: "" };
  }
  const x = Math.round((W - frame.w) / 2);
  // A post (no subtitles) centres the device in the space under the headline; a Reel scene keeps it high.
  const y = opts.height ? top + Math.max(0, Math.round((maxH - frame.h) / 2)) : top;
  const shadow = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="28"/></filter></defs>
    <rect x="${x + 10}" y="${y + 34}" width="${frame.w - 20}" height="${frame.h}" rx="60" fill="#0f172a" opacity="0.16" filter="url(#s)"/>
    <g transform="translate(${x},${y})">${frame.svg}</g></svg>`;
  const dev = join(opts.dir, `${opts.key}-dev.png`);
  await writeFile(dev, await sharp(Buffer.from(shadow)).composite([{ input: shot, left: x + frame.ix, top: y + frame.iy }]).png().toBuffer());
  return { base, layers: [{ path: hl, delay: 0.05, rise: 40 }, { path: dev, delay: 0.25, rise: 260, drift: 24 }] };
}

/** A designed product post (one still image): the owner's real screenshot in its device on their ad backdrop. */
export async function renderProductPost(opts: { image: Uint8Array; view: "mobile_screen" | "desktop_screen" | "mockup"; headline: string; accent: string; surface: string; ink: string; rtl: boolean; look?: ScreenLook | null; height: number; background?: Uint8Array }): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "mm-post-"));
  try {
    const r = await renderScreenScene({ ...opts, dir, key: "post", deviceBottom: opts.height - 70 });
    const layers = await Promise.all(r.layers.map(async (l) => ({ input: await readFile(l.path) })));
    return await sharp(await readFile(r.base)).composite(layers).png().toBuffer();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * An owner's already designed tall slide (its own headline, a phone, sometimes letterboxed in black) is cut down to
 * just its phone, so it can sit under our own headline instead of a slide shrunk inside a slide. The phone is found by
 * its dark bezel: the only thing that draws long unbroken dark vertical lines. Anything else is returned as is.
 */
export async function focusDevice(image: Uint8Array): Promise<Uint8Array> {
  try {
    let img = sharp(Buffer.from(image), { limitInputPixels: 80_000_000 }).rotate();
    // Black letterbox bars (a screenshot of a Reel / video frame) are trimmed first.
    const trimmed = await img.png().toBuffer().then((b) => sharp(b).trim({ background: "#000000", threshold: 40 }).png().toBuffer()).catch(() => null);
    if (trimmed) img = sharp(trimmed);
    const { data, info } = await img.clone().greyscale().resize({ width: 360 }).raw().toBuffer({ resolveWithObject: true });
    const w = info.width, h = info.height;
    const base = trimmed ?? (await img.png().toBuffer());
    if (h / w < 1.5) return new Uint8Array(base);
    // Longest dark run in each column.
    const runs: { x: number; top: number; len: number }[] = [];
    for (let x = 0; x < w; x++) {
      let best = { top: 0, len: 0 }, start = -1;
      for (let y = 0; y <= h; y++) {
        const dark = y < h && data[y * w + x]! < 70;
        if (dark && start < 0) start = y;
        if (!dark && start >= 0) { if (y - start > best.len) best = { top: start, len: y - start }; start = -1; }
      }
      runs.push({ x, ...best });
    }
    const bezel = runs.filter((r) => r.len > h * 0.3);
    if (bezel.length < 2) return new Uint8Array(base);
    const left = Math.min(...bezel.map((r) => r.x)), right = Math.max(...bezel.map((r) => r.x));
    const top = Math.min(...bezel.map((r) => r.top)), bottom = Math.max(...bezel.map((r) => r.top + r.len));
    if (right - left < w * 0.3 || (right - left) * (bottom - top) > w * h * 0.85) return new Uint8Array(base);
    const meta = await sharp(base).metadata();
    const k = (meta.width ?? w) / w;
    const pad = 4;
    const box = { left: Math.max(0, Math.round((left - pad) * k)), top: Math.max(0, Math.round((top - pad) * k)) };
    const width = Math.min((meta.width ?? 0) - box.left, Math.round((right - left + pad * 2) * k));
    const height = Math.min((meta.height ?? 0) - box.top, Math.round((bottom - top + pad * 2) * k));
    return new Uint8Array(await sharp(base).extract({ ...box, width, height }).png().toBuffer());
  } catch {
    return image;
  }
}

// ───────────── Real photo posts: one consistent grade + frame for the whole grid ─────────────

export type PhotoGrade = "natural" | "warm" | "rich" | "bright" | "cool" | "moody";

/** Subtle, professional grades (a colourist's "look", not an Instagram filter): the photo stays true to life. */
const GRADES: Record<PhotoGrade, { brightness: number; saturation: number; contrast: number; tint?: [number, number, number]; tintAlpha?: number }> = {
  natural: { brightness: 1.02, saturation: 1.04, contrast: 1.03 },
  warm: { brightness: 1.03, saturation: 1.08, contrast: 1.04, tint: [255, 170, 90], tintAlpha: 0.05 },
  rich: { brightness: 1.0, saturation: 1.08, contrast: 1.07, tint: [120, 40, 20], tintAlpha: 0.04 },
  bright: { brightness: 1.07, saturation: 1.03, contrast: 1.0 },
  cool: { brightness: 1.02, saturation: 0.96, contrast: 1.05, tint: [70, 110, 170], tintAlpha: 0.04 },
  moody: { brightness: 0.95, saturation: 0.95, contrast: 1.12, tint: [20, 25, 35], tintAlpha: 0.07 },
};

/**
 * The owner's real photo as a feed tile: cropped to the post shape on its most interesting area, the business's one
 * grade applied, then its frame — clean, a small logo mark, or a short headline bar in the brand colour.
 */
export async function renderPhotoPost(opts: { image: Uint8Array; height: number; grade: PhotoGrade; frame: "clean" | "logo_corner" | "caption_bar"; headline?: string; accent: string; rtl: boolean; logo?: Uint8Array | null }): Promise<Buffer> {
  const Wp = 1080;
  const Hp = opts.height;
  const g = GRADES[opts.grade] ?? GRADES.natural;
  const contrast = g.contrast;
  const base = sharp(Buffer.from(opts.image), { limitInputPixels: 80_000_000 }).rotate()
    .resize(Wp, Hp, { fit: "cover", position: sharp.strategy.attention })
    .modulate({ brightness: g.brightness, saturation: g.saturation })
    .linear(contrast, -(128 * contrast) + 128);
  let buf = await base.png().toBuffer();
  const layers: import("sharp").OverlayOptions[] = [];
  if (g.tint && g.tintAlpha) {
    const [r, gg, bb] = g.tint;
    layers.push({ input: { create: { width: Wp, height: Hp, channels: 4, background: { r, g: gg, b: bb, alpha: g.tintAlpha } } }, blend: "soft-light" });
  }
  const headline = clean(opts.headline);
  if (opts.frame === "caption_bar" && headline) {
    const lines = wrap(headline, 24, 2);
    const size = 54;
    const lh = Math.round(size * 1.25);
    const barH = lines.length * lh + 70;
    const dir = opts.rtl ? "rtl" : "ltr";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Wp}" height="${Hp}">
      <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></linearGradient></defs>
      <rect x="0" y="${Hp - barH - 160}" width="${Wp}" height="160" fill="url(#fade)"/>
      <rect x="0" y="${Hp - barH}" width="${Wp}" height="${barH}" fill="${opts.accent}"/>
      ${lines.map((l, i) => `<text x="${Wp / 2}" y="${Hp - barH + 35 + lh * i + size * 0.95}" font-family="${FONT}" font-size="${size}" font-weight="800" fill="#ffffff" text-anchor="middle" direction="${dir}">${escapeXml(l)}</text>`).join("")}
    </svg>`;
    layers.push({ input: Buffer.from(svg) });
  }
  if (opts.logo && opts.frame !== "clean") {
    // A small round mark in the top corner (the start side), on a soft white disc so any logo reads on any photo.
    const d = 132;
    const logo = await sharp(Buffer.from(opts.logo)).resize(d - 22, d - 22, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
    const disc = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="#ffffff" fill-opacity="0.92"/></svg>`);
    const mark = await sharp(disc).composite([{ input: logo, gravity: "center" }]).png().toBuffer();
    layers.push({ input: mark, top: 44, left: opts.rtl ? Wp - d - 44 : 44 });
  }
  if (layers.length) buf = await sharp(buf).composite(layers).png().toBuffer();
  return buf;
}
