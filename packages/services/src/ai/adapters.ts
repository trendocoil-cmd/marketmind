import Anthropic from "@anthropic-ai/sdk";
import { AppError, type ImageProvider, type ProviderRuntimeConfig, type TextProvider, type VoiceProvider } from "@marketmind/core";
import { registerProvider } from "@marketmind/core/providers/ai/registry";
import { geminiOmniVideo, heygenPresenter, higgsfieldVideo } from "./video-adapters";

/**
 * Real AI vendor adapters. Each one implements a provider interface from @marketmind/core and is
 * registered under the key stored in AIProvider.key. Admins enable / prioritise them in the Admin Panel.
 * Adding a vendor = one factory here + one row in the Admin Panel. No agent code changes.
 */

// ───────────── Text: Anthropic Claude ─────────────

/** USD per 1M tokens → micro-USD per token: $4 / 1M = 4 micros per token. */
const CLAUDE_PRICING: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-fable-5-2": { input: 8, output: 40 },
};

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export function anthropicText(cfg: ProviderRuntimeConfig): TextProvider {
  const apiKey = cfg.apiKey || process.env.ANTHROPIC_API_KEY;
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 180_000 });
  const model = cfg.model || "claude-opus-5-5";
  const effort = (cfg.config?.effort as Effort | undefined) ?? "medium";

  return {
    key: "anthropic",
    displayName: "Anthropic Claude",
    async generate(req) {
      const last = req.messages.length - 1;
      const messages: Anthropic.Beta.Messages.BetaMessageParam[] = req.messages.map((m, i) =>
        i === last && m.role === "user" && req.images?.length
          ? {
              role: "user",
              content: [
                ...req.images.map((img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.mimeType as "image/png", data: Buffer.from(img.data).toString("base64") } })),
                { type: "text" as const, text: m.content },
              ],
            }
          : { role: m.role, content: m.content },
      );
      const tools: Anthropic.Beta.Messages.BetaToolUnion[] | undefined = req.web
        ? [
            { type: "web_search_20260318", name: "web_search", max_uses: req.web.maxSearches },
            { type: "web_fetch_20260318", name: "web_fetch", max_uses: req.web.maxFetches },
          ]
        : undefined;
      let response!: Anthropic.Beta.Messages.BetaMessage;
      const usage = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, searches: 0 };
      // Server-side web tools can pause a long turn; resend with the partial turn to let it finish.
      for (let round = 0; round < 4; round++) {
        response = await client.beta.messages.create(
          {
            model,
            max_tokens: req.maxTokens ?? 16000,
            // Stable system prompt first → prompt caching across the many calls for the same business.
            system: req.system ? [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }] : undefined,
            messages,
            ...(tools ? { tools } : {}),
            output_config: {
              effort: req.effort ?? effort,
              ...(req.jsonSchema ? { format: { type: "json_schema" as const, schema: req.jsonSchema.schema } } : {}),
            },
            // On a safety decline the API re-runs the request on a fallback model inside the same call.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal: req.signal },
        );
        usage.input += response.usage.input_tokens;
        usage.cacheWrite += response.usage.cache_creation_input_tokens ?? 0;
        usage.cacheRead += response.usage.cache_read_input_tokens ?? 0;
        usage.output += response.usage.output_tokens;
        usage.searches += response.usage.server_tool_use?.web_search_requests ?? 0;
        if (response.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: response.content as Anthropic.Beta.Messages.BetaContentBlockParam[] });
      }

      if (response.stop_reason === "refusal") {
        throw new AppError("AI_PROVIDER_ERROR", `Claude declined the request (${response.stop_details?.category ?? "unknown"})`, { retryable: false });
      }
      if (response.stop_reason === "max_tokens") {
        throw new AppError("AI_PROVIDER_ERROR", "Claude response was cut off (max_tokens)");
      }
      // With web tools the answer is the text after the last tool result; earlier text is narration.
      let lastTool = -1;
      response.content.forEach((b, i) => { if (b.type !== "text" && b.type !== "thinking") lastTool = i; });
      const text = response.content.slice(lastTool + 1).flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      let json: unknown;
      if (req.jsonSchema) {
        try {
          json = JSON.parse(text);
        } catch {
          throw new AppError("AI_PROVIDER_ERROR", "Claude returned invalid JSON");
        }
      }
      const price = CLAUDE_PRICING[response.model] ?? CLAUDE_PRICING[model] ?? { input: 4, output: 20 };
      const inputTokens = usage.input + usage.cacheWrite + usage.cacheRead;
      return {
        text,
        json,
        usage: {
          inputTokens,
          outputTokens: usage.output,
          costMicros: Math.round(
            usage.input * price.input +
              usage.cacheWrite * price.input * 1.25 +
              usage.cacheRead * price.input * 0.1 +
              usage.output * price.output +
              usage.searches * 10_000, // web search: $10 per 1,000 searches
          ),
          model: response.model,
        },
      };
    },
  };
}

// ───────────── Image: OpenAI Images API (HTTP) ─────────────

// gpt-image-2 takes any size whose sides are multiples of 16, so each ratio is exact (4:5 used to come back as 2:3).
const OPENAI_SIZES = { "1:1": "1024x1024", "4:5": "1024x1280", "9:16": "1008x1792", "16:9": "1792x1008" } as const;

export function openAiImage(cfg: ProviderRuntimeConfig): ImageProvider {
  const apiKey = cfg.apiKey || process.env.OPENAI_API_KEY;
  const model = cfg.model || "gpt-image-2";
  return {
    key: "openai-image",
    displayName: "OpenAI Images",
    async generate(req) {
      if (!apiKey) throw new AppError("AI_NO_PROVIDER", "OpenAI image provider has no API key");
      const prompt = [
        req.prompt,
        req.style ? `Visual style: ${req.style}.` : "",
        req.brandColors?.length ? `Use the brand color palette ${req.brandColors.join(", ")}.` : "",
        req.negativePrompt ? `Avoid: ${req.negativePrompt}.` : "",
        // Unasked-for text came back as invented English brand names; our own overlays add the real text and logo.
        "Do not add any text, letters, logos, labels or signage unless the prompt explicitly asks for them.",
        "Social-media ready, high quality.",
      ].filter(Boolean).join(" ");
      let res: Response;
      if (req.references?.length) {
        // A new picture built from the business's own photos goes through the edits endpoint, which takes several images.
        const form = new FormData();
        form.append("model", model);
        for (const [i, r] of req.references.entries()) form.append("image[]", new Blob([r.data as BlobPart], { type: r.mimeType }), `photo-${i + 1}.${r.mimeType.includes("png") ? "png" : "jpg"}`);
        form.append("prompt", prompt);
        form.append("size", OPENAI_SIZES[req.aspectRatio]);
        form.append("n", String(req.count ?? 1));
        form.append("quality", "high");
        form.append("output_format", "jpeg");
        res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { authorization: `Bearer ${apiKey}` }, body: form, signal: req.signal ?? AbortSignal.timeout(230_000) });
      } else {
        res = await fetch("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({ model, prompt, size: OPENAI_SIZES[req.aspectRatio], n: req.count ?? 1, output_format: "jpeg" }),
          signal: req.signal ?? AbortSignal.timeout(180_000),
        });
      }
      if (!res.ok) throw new AppError("AI_PROVIDER_ERROR", `OpenAI images ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as { data: { b64_json?: string; url?: string }[] };
      return {
        images: body.data.map((d) => ({
          data: d.b64_json ? new Uint8Array(Buffer.from(d.b64_json, "base64")) : undefined,
          url: d.url,
          mimeType: "image/jpeg",
        })),
        usage: { units: body.data.length, model },
      };
    },
    async edit(req) {
      if (!apiKey) throw new AppError("AI_NO_PROVIDER", "OpenAI image provider has no API key");
      const form = new FormData();
      form.append("model", model);
      form.append("image[]", new Blob([req.image.data as BlobPart], { type: req.image.mimeType }), `source.${req.image.mimeType.includes("png") ? "png" : "jpg"}`);
      form.append("prompt", `${req.instruction}\nEdit this exact picture: keep its layout, framing, style, fonts, colours and every element the instruction does not mention identical. Any text you change must be crisp, correctly spelled and in the same language and font as the original.`);
      form.append("size", "auto");
      form.append("quality", "high");
      form.append("output_format", "png");
      const res = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}` },
        body: form,
        signal: req.signal ?? AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new AppError("AI_PROVIDER_ERROR", `OpenAI image edit ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as { data: { b64_json?: string; url?: string }[] };
      return {
        images: body.data.map((d) => ({ data: d.b64_json ? new Uint8Array(Buffer.from(d.b64_json, "base64")) : undefined, url: d.url, mimeType: "image/png" })),
        usage: { units: 1, model },
      };
    },
  };
}

// ───────────── Voice: ElevenLabs (HTTP) ─────────────

const HEBREW_TTS_MODELS = new Set(["eleven_v3"]);

export function elevenLabsVoice(cfg: ProviderRuntimeConfig): VoiceProvider {
  const apiKey = cfg.apiKey || process.env.ELEVENLABS_API_KEY;
  // eleven_v3 is the model that speaks Hebrew; multilingual_v2 rejects language_code "he".
  const model = cfg.model || "eleven_v3";
  const voices = (cfg.config?.voices as Record<string, string> | undefined) ?? {};
  return {
    key: "elevenlabs",
    displayName: "ElevenLabs",
    async synthesize(req) {
      if (!apiKey) throw new AppError("AI_NO_PROVIDER", "ElevenLabs has no API key");
      if (req.voiceId?.startsWith("gemini:")) throw new AppError("AI_NO_PROVIDER", "Not an ElevenLabs voice");
      const voiceId = req.voiceId ?? voices[`${req.language}_${req.gender ?? "female"}`] ?? voices.default;
      if (!voiceId) throw new AppError("AI_NO_PROVIDER", "No ElevenLabs voice configured (config.voices)");
      const useModel = req.language === "he" && !HEBREW_TTS_MODELS.has(model) ? "eleven_v3" : model;
      const path = req.timestamps ? "/with-timestamps" : "";
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}${path}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: req.timestamps ? "application/json" : "audio/mpeg" },
        body: JSON.stringify({ text: req.text, model_id: useModel, language_code: req.language }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => null) as { detail?: { status?: string; message?: string } } | null;
        throw new AppError("AI_PROVIDER_ERROR", `ElevenLabs ${res.status}${detail?.detail?.status ? ` (${detail.detail.status})` : ""}`, {
          retryable: res.status === 429 || res.status >= 500,
        });
      }
      if (req.timestamps) {
        const j = (await res.json()) as { audio_base64: string; alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } };
        const a = j.alignment;
        return {
          audio: { data: new Uint8Array(Buffer.from(j.audio_base64, "base64")), mimeType: "audio/mpeg" },
          usage: { units: req.text.length, model: useModel },
          alignment: a ? { characters: a.characters, startSec: a.character_start_times_seconds, endSec: a.character_end_times_seconds } : undefined,
        };
      }
      return {
        audio: { data: new Uint8Array(await res.arrayBuffer()), mimeType: "audio/mpeg" },
        usage: { units: req.text.length, model: useModel },
      };
    },
    async music(req) {
      return audioAsset(apiKey, "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128", {
        prompt: req.prompt.slice(0, 2000), music_length_ms: Math.round(Math.min(120, Math.max(10, req.durationSec)) * 1000), model_id: "music_v1", force_instrumental: true,
      }, Math.ceil(req.durationSec), "music_v1");
    },
    async soundEffect(req) {
      return audioAsset(apiKey, "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
        text: req.prompt.slice(0, 500), duration_seconds: Math.min(5, Math.max(0.5, req.durationSec)), prompt_influence: 0.6,
      }, 1, "sound-generation");
    },
  };
}

async function audioAsset(apiKey: string | undefined, url: string, body: Record<string, unknown>, units: number, model: string) {
  if (!apiKey) throw new AppError("AI_NO_PROVIDER", "ElevenLabs has no API key");
  const res = await fetch(url, { method: "POST", headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: "audio/mpeg" }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { detail?: { status?: string } } | null;
    throw new AppError("AI_PROVIDER_ERROR", `ElevenLabs ${res.status}${detail?.detail?.status ? ` (${detail.detail.status})` : ""}`, { retryable: res.status === 429 || res.status >= 500 });
  }
  return { audio: { data: new Uint8Array(await res.arrayBuffer()), mimeType: "audio/mpeg" }, usage: { units, model } };
}

// ───────────── Voice + music: Google Gemini TTS / Lyria (Gemini API) ─────────────

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models";

async function geminiAudio(apiKey: string | undefined, model: string, body: Record<string, unknown>, timeoutMs: number): Promise<{ data: Uint8Array; mimeType: string }> {
  if (!apiKey) throw new AppError("AI_NO_PROVIDER", "Gemini has no API key");
  const res = await fetch(`${GEMINI_API}/${model}:generateContent`, { method: "POST", headers: { "x-goog-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new AppError("AI_PROVIDER_ERROR", `Gemini ${model} ${res.status}`, { retryable: res.status === 429 || res.status >= 500 });
  const j = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data: string; mimeType: string } }[] } }[] };
  const part = j.candidates?.[0]?.content?.parts?.find((x) => x.inlineData)?.inlineData;
  if (!part) throw new AppError("AI_PROVIDER_ERROR", `Gemini ${model} returned no audio`);
  return { data: new Uint8Array(Buffer.from(part.data, "base64")), mimeType: part.mimeType.includes("wav") || part.mimeType.includes("L16") ? "audio/wav" : part.mimeType };
}

/**
 * Gemini TTS (voices "gemini:<Name>", directed by a natural-language style: accent, dialect, mood) and Lyria music.
 * No character timing: the Reel pipeline cuts its takes at detected pauses instead.
 */
/**
 * Gemini TTS speaks its whole prompt: a voice direction sent with the lines (free text, a "Say this ...:" prefix or
 * fenced director's notes alike) was read aloud — translated into the content language — in most takes, and sometimes
 * crowded out script lines. This model takes no separate instruction field, so only the lines are sent; they are
 * already written in the business's spoken dialect, which the voice follows.
 */
export function geminiTtsPrompt(text: string, _style?: string): string {
  return text;
}

export function geminiVoice(cfg: ProviderRuntimeConfig): VoiceProvider {
  const apiKey = cfg.apiKey || process.env.GEMINI_API_KEY;
  const ttsModel = cfg.model || "gemini-3.8-flash-tts";
  const musicModel = (cfg.config?.musicModel as string | undefined) || "lyria-3.5";
  return {
    key: "gemini-voice",
    displayName: "Google Gemini TTS / Lyria",
    async synthesize(req) {
      const name = req.voiceId?.startsWith("gemini:") ? req.voiceId.slice(7) : req.gender === "male" ? "Achird" : "Kore";
      const audio = await geminiAudio(apiKey, ttsModel, {
        contents: [{ parts: [{ text: geminiTtsPrompt(req.text, req.style) }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: name } } } },
      }, 180_000);
      return { audio, usage: { units: req.text.length, model: ttsModel } };
    },
    async music(req) {
      const audio = await geminiAudio(apiKey, musicModel, { contents: [{ parts: [{ text: `About ${Math.round(req.durationSec)} seconds. ${req.prompt}` }] }] }, 200_000);
      return { audio, usage: { units: Math.ceil(req.durationSec), model: musicModel } };
    },
  };
}

let registered = false;

export function registerAdapters() {
  if (registered) return;
  registered = true;
  registerProvider("TEXT", "anthropic", anthropicText);
  registerProvider("IMAGE", "openai-image", openAiImage);
  registerProvider("VOICE", "elevenlabs", elevenLabsVoice);
  registerProvider("VOICE", "gemini-voice", geminiVoice);
  registerProvider("VIDEO", "higgsfield", higgsfieldVideo);
  registerProvider("VIDEO", "gemini-omni", geminiOmniVideo);
  registerProvider("PRESENTER", "heygen", heygenPresenter);
}

/** Adapters an admin can pick per kind in the Admin Panel. */
export const ADAPTER_CATALOG = {
  TEXT: [{ key: "anthropic", name: "Anthropic Claude", defaultModel: "claude-opus-5-5", costUnit: "1k_tokens" }],
  IMAGE: [{ key: "openai-image", name: "OpenAI Images", defaultModel: "gpt-image-2", costUnit: "image" }],
  VIDEO: [
    { key: "higgsfield", name: "Higgsfield — Kling 3.0 / Seedance 2.5 / MiniMax H3 (key = KEY_ID:KEY_SECRET; model = endpoint path)", defaultModel: "/bytedance/seedance-2.5/image-to-video", costUnit: "second" },
    { key: "gemini-omni", name: "Google Gemini Omni (Gemini API)", defaultModel: "gemini-omni-1.2-flash", costUnit: "second" },
  ],
  VOICE: [
    { key: "elevenlabs", name: "ElevenLabs", defaultModel: "eleven_v3", costUnit: "1k_chars" },
    { key: "gemini-voice", name: "Google Gemini TTS + Lyria music (Gemini API)", defaultModel: "gemini-3.8-flash-tts", costUnit: "1k_chars" },
  ],
  PRESENTER: [{ key: "heygen", name: "HeyGen (config: avatarId, voices{he,en,ar})", defaultModel: "", costUnit: "request" }],
} as const;
