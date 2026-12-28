// Motion studio: scenes designed as animated HTML (springs, staggered type, device entrances, a slow camera)
// and filmed frame by frame in a headless Chrome → an mp4 per scene. Runs locally — no paid provider.
// When no Chrome is available (or MOTION=off) callers fall back to the still/ffmpeg renderer.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { Browser } from "playwright-core";
import { westernDigits } from "./digits";
import { createLogger } from "@marketmind/core";

const log = createLogger("motion");

const W = 1080;
const H = 1920;
const FPS = 30;
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

export interface MotionLook {
  base: string;
  glowTop: string;
  glowBottom: string;
}

function chromePath(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

let fontCss: string | null = null;
function fonts(): string {
  if (fontCss !== null) return fontCss;
  const here = (() => {
    try {
      return dirname(fileURLToPath(import.meta.url));
    } catch {
      return process.cwd();
    }
  })();
  const dirs = [process.env.MOTION_FONTS_DIR, resolve(here, "../../assets/fonts"), resolve(process.cwd(), "packages/services/assets/fonts"), resolve(process.cwd(), "../../packages/services/assets/fonts"), resolve(process.cwd(), "assets/fonts")];
  const dir = dirs.find((d) => d && existsSync(join(d, "Rubik.ttf")));
  if (!dir) {
    log.warn("motion.fonts_missing", {});
    return (fontCss = "");
  }
  const face = (family: string, file: string) => {
    const p = join(dir, file);
    return existsSync(p) ? `@font-face{font-family:'${family}';src:url(data:font/ttf;base64,${readFileSync(p).toString("base64")}) format('truetype');font-weight:300 900;}` : "";
  };
  return (fontCss = face("MM Arabic", "ReadexPro.ttf") + face("MM Hebrew", "Rubik.ttf"));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const text = (s: string) => westernDigits(s).replace(/\s+/g, " ").trim();

/** A real damped spring as a CSS linear() easing (overshoots a touch, then settles). */
function spring(damping = 0.62, freq = 1.15): string {
  const pts: string[] = [];
  const w = 2 * Math.PI * freq;
  const wd = w * Math.sqrt(1 - damping * damping);
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 1.4;
    const x = i === n ? 1 : 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + ((damping * w) / wd) * Math.sin(wd * t));
    pts.push(x.toFixed(4));
  }
  return `linear(${pts.join(",")})`;
}
const SPRING = spring();
const SOFT = spring(0.82, 1.0);
const OUT = "cubic-bezier(.16,1,.3,1)";

/** Splits a headline into at most two balanced lines (the second one is painted in the accent colour). */
function headlineLines(s: string): string[] {
  const words = text(s).split(" ").filter(Boolean);
  if (words.join(" ").length <= 16 || words.length < 3) return [words.join(" ")];
  let best = 1;
  let bestDiff = Infinity;
  for (let k = 1; k < words.length; k++) {
    const d = Math.abs(words.slice(0, k).join(" ").length - words.slice(k).join(" ").length);
    if (d < bestDiff) [best, bestDiff] = [k, d];
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

function page(body: string, css: string, rtl: boolean, bg: string): string {
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${fonts()}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${bg}}
body{font-family:'MM Arabic','MM Hebrew','Noto Sans Arabic','Noto Sans Hebrew',Arial,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.stage{position:absolute;inset:0;overflow:hidden}
.blob{position:absolute;border-radius:50%}
.word{display:inline-block;white-space:pre}
${css}</style></head><body>${body}</body></html>`;
}

function backdrop(look: MotionLook | null | undefined, dur: number): { html: string; css: string; bg: string } {
  if (!look) return { html: "", css: "", bg: "#ffffff" };
  return {
    bg: look.base,
    html: `<div class="blob b1"></div><div class="blob b2"></div>`,
    css: `.b1{width:${W * 1.04}px;height:${W * 1.04}px;left:${W * 0.86 - W * 0.52}px;top:${H * 0.04 - W * 0.52}px;background:${look.glowTop};animation:d1 ${dur}s linear both}
.b2{width:${W * 0.92}px;height:${W * 0.92}px;left:${W * 0.04 - W * 0.46}px;top:${H - W * 0.46}px;background:${look.glowBottom};animation:d2 ${dur}s linear both}
@keyframes d1{from{transform:translate(0,0) scale(1)}to{transform:translate(-36px,22px) scale(1.06)}}
@keyframes d2{from{transform:translate(0,0) scale(1)}to{transform:translate(30px,-26px) scale(1.07)}}`,
  };
}

/** Headline words fly in one after the other: from a soft blur and a little below, onto a spring. */
function headlineHtml(headline: string, opts: { accent: string; ink: string; top: number; size: number; delay: number }): { html: string; css: string; bottom: number } {
  const lines = headlineLines(headline);
  let k = 0;
  const html = lines
    .map((l, i) => {
      const words = l.split(" ").map((w) => `<span class="word" style="animation-delay:${(opts.delay + k++ * 0.075).toFixed(3)}s">${esc(w)}</span>`);
      return `<div class="hl${i === lines.length - 1 && lines.length > 1 ? " acc" : ""}">${words.join(" ")}</div>`;
    })
    .join("");
  const css = `.hls{position:absolute;left:60px;right:60px;top:${opts.top}px;text-align:center}
.hl{font-size:${opts.size}px;font-weight:800;line-height:1.18;color:${opts.ink};letter-spacing:-0.5px}
.hl.acc{color:${opts.accent}}
.hl .word{opacity:0;animation:wordIn .7s ${OUT} both}
@keyframes wordIn{from{opacity:0;filter:blur(14px);transform:translateY(34px) scale(.96)}to{opacity:1;filter:blur(0);transform:none}}`;
  return { html: `<div class="hls">${html}</div>`, css, bottom: opts.top + lines.length * opts.size * 1.18 };
}

function headlineSize(headline: string): number {
  const longest = Math.max(...headlineLines(headline).map((l) => l.length));
  return Math.max(56, Math.min(84, Math.floor(1900 / Math.max(longest, 1))));
}

async function shotData(image: Uint8Array, width: number): Promise<{ url: string; w: number; h: number }> {
  const buf = await sharp(Buffer.from(image), { limitInputPixels: 80_000_000 }).rotate().resize({ width: Math.round(width * 1.5), withoutEnlargement: true }).png({ compressionLevel: 6 }).toBuffer();
  const m = await sharp(buf).metadata();
  return { url: `data:image/png;base64,${buf.toString("base64")}`, w: m.width ?? width, h: m.height ?? width };
}

const STATUS_ICONS = `<svg width="62" height="18" viewBox="0 0 62 18"><g fill="#111"><rect x="0" y="11" width="4" height="7" rx="1"/><rect x="6" y="8" width="4" height="10" rx="1"/><rect x="12" y="5" width="4" height="13" rx="1"/><rect x="18" y="2" width="4" height="16" rx="1"/><rect x="31" y="3" width="25" height="13" rx="4" fill="none" stroke="#111" stroke-width="2"/><rect x="34" y="6" width="19" height="7" rx="2"/><rect x="58" y="7" width="2.5" height="5" rx="1"/></g></svg>`;

/** A real screenshot as a designed product moment: brand backdrop, the headline typed in, the device springing in, a slow scroll through long screens, a light sweep. */
export function screenSceneHtml(o: { shot: { url: string; w: number; h: number }; view: "mobile_screen" | "desktop_screen" | "mockup"; headline: string; accent: string; ink: string; rtl: boolean; look?: MotionLook | null; durationSec: number }): string {
  const dur = o.durationSec;
  const bd = backdrop(o.look, dur);
  const size = headlineSize(o.headline);
  const hl = headlineHtml(o.headline, { accent: o.accent, ink: o.ink, top: 150, size, delay: 0.12 });
  const top = Math.round(hl.bottom + 52);
  const bottom = 1372;
  const maxH = bottom - top;
  const ratio = o.shot.h / o.shot.w;
  const view = o.view === "mobile_screen" && ratio < 1.45 ? "mockup" : o.view;

  let device: string;
  let dw: number;
  let dh: number;
  let viewport: number; // visible height of the screenshot inside the device
  let imgW: number;
  if (view === "mobile_screen") {
    const bezel = 16;
    dh = Math.min(1100, maxH);
    const ih = dh - bezel * 2;
    const iw = Math.round(ih / 2.05);
    dw = iw + bezel * 2;
    const sb = Math.round(iw * 0.13);
    viewport = ih - sb;
    imgW = iw;
    device = `<div class="dev phone" style="width:${dw}px;height:${dh}px;padding:${bezel}px">
<div class="screen" style="border-radius:${Math.round(iw * 0.13)}px">
<div class="sbar" style="height:${sb}px;font-size:${Math.round(iw * 0.042)}px"><span class="time">9:41</span><span class="island" style="width:${Math.round(iw * 0.3)}px;height:${Math.round(iw * 0.085)}px"></span><span class="icons">${STATUS_ICONS}</span></div>
<div class="vp" style="height:${viewport}px"><img class="shot" src="${o.shot.url}" style="width:${iw}px"></div>
<div class="sweep"></div></div></div>`;
  } else if (view === "desktop_screen") {
    dw = 960;
    imgW = dw - 4;
    const bar = 54;
    viewport = Math.min(Math.round(imgW * ratio), maxH - bar);
    dh = viewport + bar + 4;
    device = `<div class="dev win" style="width:${dw}px;height:${dh}px"><div class="wbar" style="height:${bar}px"><i></i><i></i><i></i></div>
<div class="vp" style="height:${viewport}px"><img class="shot" src="${o.shot.url}" style="width:${imgW}px"></div><div class="sweep"></div></div>`;
  } else {
    dw = Math.min(900, Math.round(maxH / Math.max(ratio, 0.3)));
    imgW = dw;
    viewport = Math.min(Math.round(dw * ratio), maxH);
    dh = viewport;
    device = `<div class="dev card" style="width:${dw}px;height:${dh}px"><div class="vp" style="height:${viewport}px"><img class="shot" src="${o.shot.url}" style="width:${imgW}px"></div><div class="sweep"></div></div>`;
  }
  const overflow = Math.max(0, Math.round(imgW * ratio) - viewport);
  const scrollStart = 1.5;
  const scrollEnd = Math.max(scrollStart + 0.8, dur - 0.5);
  const y = Math.round(top + (maxH - dh) / 2);

  const css = `${bd.css}${hl.css}
.cam{position:absolute;inset:0;animation:cam ${dur}s linear both;transform-origin:50% 45%}
@keyframes cam{from{transform:scale(1)}to{transform:scale(1.035)}}
.devwrap{position:absolute;left:0;right:0;top:${y}px;display:flex;justify-content:center;perspective:1800px}
.dev{position:relative;transform-origin:50% 100%;animation:devIn 1.25s ${SPRING} .32s both, devFloat ${dur}s ease-in-out both}
@keyframes devIn{from{opacity:0;transform:translateY(240px) rotateX(24deg) scale(.9)}20%{opacity:1}to{opacity:1;transform:none}}
.shadow{position:absolute;left:50%;top:${y + dh - 40}px;width:${Math.round(dw * 0.86)}px;height:80px;margin-left:-${Math.round(dw * 0.43)}px;border-radius:50%;background:rgba(15,23,42,.28);filter:blur(34px);animation:shIn 1.1s ${OUT} .45s both}
@keyframes shIn{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
.phone{background:#0b0d12;border-radius:${Math.round(dw * 0.16)}px;box-shadow:inset 0 0 0 2px #2a2f3a,0 30px 70px rgba(15,23,42,.16)}
.screen{position:relative;width:100%;height:100%;overflow:hidden;background:#fff}
.sbar{position:relative;display:flex;align-items:center;justify-content:space-between;padding:0 8%;direction:ltr;font-family:'MM Hebrew',Arial,sans-serif;font-weight:600;color:#111;background:#fff}
.island{position:absolute;left:50%;top:22%;transform:translateX(-50%);background:#0b0d12;border-radius:999px}
.win{background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 0 0 2px rgba(15,23,42,.08),0 30px 70px rgba(15,23,42,.16)}
.wbar{display:flex;gap:10px;align-items:center;padding:0 22px;background:#f3f4f6;direction:ltr}
.wbar i{width:14px;height:14px;border-radius:50%;background:#d1d5db}
.card{background:#fff;border-radius:34px;overflow:hidden;box-shadow:0 0 0 2px rgba(15,23,42,.06),0 30px 70px rgba(15,23,42,.16)}
.vp{position:relative;overflow:hidden}
.shot{display:block;${overflow ? `animation:scroll ${(scrollEnd - scrollStart).toFixed(2)}s cubic-bezier(.45,0,.25,1) ${scrollStart}s both` : ""}}
@keyframes scroll{from{transform:translateY(0)}to{transform:translateY(-${overflow}px)}}
.sweep{position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 35%,rgba(255,255,255,.55) 50%,transparent 65%);transform:translateX(-120%);animation:sweep 1.1s ease-in-out 1.35s both}
@keyframes sweep{from{transform:translateX(-120%)}to{transform:translateX(120%)}}
@keyframes devFloat{0%,100%{translate:0 0}50%{translate:0 -10px}}`;
  const body = `<div class="stage">${bd.html}<div class="cam">${hl.html}<div class="shadow"></div><div class="devwrap">${device}</div></div></div>`;
  return page(body, css, o.rtl, bd.bg);
}

/** The closing card: logo springs in, the name rises, an accent rule draws, the call-to-action lands and breathes. */
export function endCardHtml(o: { businessName: string; cta?: string; site?: string; logo?: { url: string; w: number; h: number }; accent: string; ink: string; rtl: boolean; look?: MotionLook | null; durationSec: number }): string {
  const dur = o.durationSec;
  const bd = backdrop(o.look, dur);
  const name = text(o.businessName);
  const cta = o.cta ? text(o.cta) : "";
  const ctaSize = cta.length > 34 ? 34 : cta.length > 24 ? 38 : 44;
  const logo = o.logo ? (() => {
    const s = Math.min(300 / o.logo.w, 300 / o.logo.h);
    return `<img class="logo" src="${o.logo.url}" style="width:${Math.round(o.logo.w * s)}px;height:${Math.round(o.logo.h * s)}px">`;
  })() : "";
  const css = `${bd.css}
.cam{position:absolute;inset:0;animation:cam ${dur}s linear both}
@keyframes cam{from{transform:scale(1.02)}to{transform:scale(1)}}
.col{position:absolute;left:70px;right:70px;top:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;text-align:center;padding-bottom:120px}
.logo{object-fit:contain;animation:pop 1s ${SPRING} .1s both}
@keyframes pop{from{opacity:0;transform:scale(.55)}25%{opacity:1}to{opacity:1;transform:none}}
.name{margin-top:${logo ? 44 : 0}px;font-size:${name.length > 18 ? 72 : 92}px;font-weight:800;color:${o.ink};letter-spacing:-0.5px;line-height:1.1;animation:rise .9s ${OUT} .38s both}
@keyframes rise{from{opacity:0;filter:blur(10px);transform:translateY(40px)}to{opacity:1;filter:blur(0);transform:none}}
.rule{margin-top:40px;height:5px;width:120px;border-radius:5px;background:${o.accent};transform-origin:50% 50%;animation:draw .8s ${OUT} .62s both}
@keyframes draw{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.cta{margin-top:54px;max-width:900px;padding:30px 56px;border-radius:999px;background:${o.accent};color:#fff;font-size:${ctaSize}px;font-weight:700;line-height:1.25;box-shadow:0 18px 40px rgba(15,23,42,.18);animation:ctaIn 1s ${SOFT} .82s both, breathe 1.6s ease-in-out 2s infinite}
@keyframes ctaIn{from{opacity:0;transform:translateY(60px) scale(.92)}30%{opacity:1}to{opacity:1;transform:none}}
@keyframes breathe{0%,100%{scale:1}50%{scale:1.035}}
.site{margin-top:34px;font-size:36px;font-weight:600;color:${o.ink};opacity:.62;direction:ltr;animation:fade .8s ${OUT} 1.15s both}
@keyframes fade{from{opacity:0;transform:translateY(16px)}to{opacity:.62;transform:none}}`;
  const body = `<div class="stage">${bd.html}<div class="cam"><div class="col">${logo}<div class="name">${esc(name)}</div><div class="rule"></div>${cta ? `<div class="cta">${esc(cta)}</div>` : ""}${o.site ? `<div class="site">${esc(text(o.site))}</div>` : ""}</div></div></div>`;
  return page(body, css, o.rtl, bd.bg);
}

/** Filming a screenshot scene takes about 1.1 GB (browser + encoder): a smaller host animates it with ffmpeg instead. */
const SCREEN_FILMING_BYTES = 1.8 * 1024 ** 3;

export function canFilmScreens(): boolean {
  // process.constrainedMemory() is the container's own limit (0 or a huge number when there is none).
  const limit = process.constrainedMemory();
  return Math.min(limit > 0 ? limit : Infinity, totalmem()) >= SCREEN_FILMING_BYTES;
}

export interface MotionStudio {
  screenScene(o: { image: Uint8Array; view: "mobile_screen" | "desktop_screen" | "mockup"; headline: string; accent: string; ink: string; rtl: boolean; look?: MotionLook | null; durationSec: number; outPath: string }): Promise<void>;
  endCard(o: { businessName: string; cta?: string; site?: string; logo?: Uint8Array; accent: string; ink: string; rtl: boolean; look?: MotionLook | null; durationSec: number; outPath: string }): Promise<void>;
  close(): Promise<void>;
}

/** Opens a local Chrome for filming scenes; null when none is installed or motion is switched off. */
export async function openMotionStudio(): Promise<MotionStudio | null> {
  if (process.env.MOTION === "off") return null;
  const exe = chromePath();
  if (!exe) return null;
  let browser: Browser;
  try {
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--disable-gpu", "--hide-scrollbars", "--mute-audio", "--font-render-hinting=none", "--renderer-process-limit=1", "--disable-extensions", "--disable-background-networking", "--js-flags=--max-old-space-size=128"] });
  } catch (err) {
    log.warn("motion.launch_failed", { error: (err as Error).message });
    return null;
  }
  const film = async (html: string, durationSec: number, outPath: string) => {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, javaScriptEnabled: true, offline: true });
    const pg = await ctx.newPage();
    // Everything the scene needs is inline (data: URLs); nothing may be fetched from outside.
    await pg.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort()));
    try {
      await pg.setContent(html, { waitUntil: "load", timeout: 20_000 });
      await pg.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
        for (const a of document.getAnimations()) a.pause();
      });
      const frames = Math.max(1, Math.round(durationSec * FPS));
      const ff = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-threads", "2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(FPS), outPath], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      ff.stderr.on("data", (d) => (err += String(d)));
      const done = once(ff, "close");
      for (let f = 0; f < frames; f++) {
        await pg.evaluate((ms) => {
          for (const a of document.getAnimations()) a.currentTime = ms;
        }, (f * 1000) / FPS);
        const jpg = await pg.screenshot({ type: "jpeg", quality: 92 });
        if (!ff.stdin.write(jpg)) await once(ff.stdin, "drain");
      }
      ff.stdin.end();
      const [code] = (await done) as [number];
      if (code !== 0) throw new Error(`ffmpeg ${code}: ${err.slice(0, 300)}`);
    } finally {
      await ctx.close().catch(() => undefined);
    }
  };
  return {
    async screenScene(o) {
      const shot = await shotData(o.image, 960);
      await film(screenSceneHtml({ ...o, shot }), o.durationSec, o.outPath);
    },
    async endCard(o) {
      const logo = o.logo ? await shotData(o.logo, 300) : undefined;
      await film(endCardHtml({ ...o, logo }), o.durationSec, o.outPath);
    },
    async close() {
      await browser.close().catch(() => undefined);
    },
  };
}
