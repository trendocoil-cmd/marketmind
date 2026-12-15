/**
 * One-off: builds the static voice / presenter previews shown in Settings → Voice & presenter.
 * Playing a preview must never spend provider credits, so they are rendered once and committed.
 *   npx tsx --env-file=.env scripts/generate-previews.mts [--voices] [--presenters]
 * Cost (Dec 2026): voices ≈ 1.5k ElevenLabs characters; presenters ≈ 4 × 6 s HeyGen Avatar 6 Turbo ≈ $1.2.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRESENTER_OPTIONS, VOICE_OPTIONS } from "../packages/core/src/config/voices";
import { elevenLabsVoice, geminiVoice } from "../packages/services/src/ai/adapters";
import { heygenPresenter } from "../packages/services/src/ai/video-adapters";

const OUT = join(import.meta.dirname, "../apps/web/public/previews");
const LINES = {
  he: "שלום! אני הקול של העסק שלכם. ככה יישמעו הסרטונים שלכם באינסטגרם.",
  ar: "مرحباً! أنا صوت مشروعك. هكذا ستبدو فيديوهاتك على إنستغرام.",
  en: "Hi! I'm your business's voice. This is how your Instagram videos will sound.",
} as const;
const NATIVE_STYLE = "Speak everyday northern Palestinian (Galilee) colloquial Arabic, as Arab citizens of Israel ('48) do, with a natural local accent; relaxed and warm, like talking to a friend.";
const NATIVE_LINES = { ar: "مرحبا! أنا صوت مصلحتك. هيك رح تنسمع فيديوهاتك عالإنستغرام." } as const;
const all = process.argv.length <= 2 || (process.argv.length === 3 && process.argv.includes("--new"));
const eleven = elevenLabsVoice({ apiKey: process.env.ELEVENLABS_API_KEY } as never);
const gemini = geminiVoice({ apiKey: process.env.GEMINI_API_KEY } as never);
const voice = { synthesize: (r: Parameters<typeof eleven.synthesize>[0]) => (r.voiceId?.startsWith("gemini:") ? gemini : eleven).synthesize(r) };
const fileId = (id: string) => id.replace(":", "-");

if (all || process.argv.includes("--voices")) {
  mkdirSync(join(OUT, "voices"), { recursive: true });
  // Native voices (lang set) only get a preview in their own language, spoken in their dialect.
  const only = process.argv.includes("--new") ? (id: string, lang: string) => !existsSync(join(OUT, "voices", `${fileId(id)}-${lang}.mp3`)) : () => true;
  for (const v of VOICE_OPTIONS) {
    const lines = v.lang ? { [v.lang]: NATIVE_LINES[v.lang as keyof typeof NATIVE_LINES] } : LINES;
    for (const [lang, text] of Object.entries(lines)) {
      if (!only(v.id, lang)) continue;
      const { audio } = await voice.synthesize({ text, language: lang as keyof typeof LINES, voiceId: v.id, style: v.lang === "ar" ? NATIVE_STYLE : undefined });
      const dest = join(OUT, "voices", `${fileId(v.id)}-${lang}.mp3`);
      if (audio.mimeType.includes("wav")) {
        // Gemini returns WAV: previews are always mp3.
        const tmpWav = join(tmpdir(), `mm-prev-${Date.now()}.wav`);
        writeFileSync(tmpWav, audio.data!);
        execFileSync("ffmpeg", ["-v", "error", "-y", "-i", tmpWav, "-b:a", "128k", dest]);
        rmSync(tmpWav, { force: true });
      } else writeFileSync(dest, audio.data!);
      console.log("voice", v.name, lang, audio.data!.length);
    }
  }
}

if (all || process.argv.includes("--presenters")) {
  mkdirSync(join(OUT, "presenters"), { recursive: true });
  const hg = heygenPresenter({ apiKey: process.env.HEYGEN_API_KEY } as never);
  const tmp = mkdtempSync(join(tmpdir(), "mm-prev-"));
  try {
    for (const p of PRESENTER_OPTIONS) {
      const video = join(OUT, "presenters", `${p.id}.mp4`);
      const poster = join(OUT, "presenters", `${p.id}.jpg`);
      if (existsSync(video)) {
        // Already rendered (and paid for): only (re)build the poster.
        if (!existsSync(poster)) execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.3", "-i", video, "-frames:v", "1", "-q:v", "4", poster]);
        console.log("presenter", p.name, "exists");
        continue;
      }
      const v = VOICE_OPTIONS.find((x) => x.gender === p.gender)!;
      const { audio } = await voice.synthesize({ text: LINES.he, language: "he", voiceId: v.id });
      const { jobId } = await hg.submit({ script: "", language: "he", aspectRatio: "9:16", avatarId: p.id, audio: { data: audio.data!, mimeType: audio.mimeType } });
      let url: string | undefined;
      for (let i = 0; i < 90 && !url; i++) {
        await new Promise((r) => setTimeout(r, 10_000));
        const s = await hg.poll(jobId);
        if (s.state === "failed") throw new Error(`${p.name}: ${s.error}`);
        if (s.state === "succeeded") url = s.result!.url;
      }
      if (!url) throw new Error(`${p.name}: timed out`);
      const raw = join(tmp, `${p.id}.mp4`);
      writeFileSync(raw, Buffer.from(await (await fetch(url)).arrayBuffer()));
      // Small, fast-start H.264 for the settings card + a poster frame.
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", raw, "-vf", "scale=432:-2", "-c:v", "libx264", "-crf", "28", "-preset", "slow", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", video]);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.3", "-i", raw, "-frames:v", "1", "-vf", "scale=432:-2", "-q:v", "4", poster]);
      console.log("presenter", p.name, "ok");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
