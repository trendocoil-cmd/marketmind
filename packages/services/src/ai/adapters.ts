import Anthropic from "@anthropic-ai/sdk";
import { AppError, type ImageProvider, type ProviderRuntimeConfig, type TextProvider, type VideoProvider, type VoiceProvider, type PresenterProvider } from "@marketmind/core";
import { registerProvider } from "@marketmind/core/providers/ai/registry";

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
      const response = await client.beta.messages.create(
        {
          model,
          max_tokens: req.maxTokens ?? 16000,
          // Stable system prompt first → prompt caching across the many calls for the same business.
          system: req.system ? [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }] : undefined,
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          output_config: {
            effort,
            ...(req.jsonSchema ? { format: { type: "json_schema" as const, schema: req.jsonSchema.schema } } : {}),
          },
          // On a safety decline the API re-runs the request on a fallback model inside the same call.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal: req.signal },
      );

      if (response.stop_reason === "refusal") {
        throw new AppError("AI_PROVIDER_ERROR", `Claude declined the request (${response.stop_details?.category ?? "unknown"})`, { retryable: false });
      }
      if (response.stop_reason === "max_tokens") {
        throw new AppError("AI_PROVIDER_ERROR", "Claude response was cut off (max_tokens)");
      }
      const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      let json: unknown;
      if (req.jsonSchema) {
        try {
          json = JSON.parse(text);
        } catch {
          throw new AppError("AI_PROVIDER_ERROR", "Claude returned invalid JSON");
        }
      }
      const price = CLAUDE_PRICING[response.model] ?? CLAUDE_PRICING[model] ?? { input: 4, output: 20 };
      const inputTokens = response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
      return {
        text,
        json,
        usage: {
          inputTokens,
          outputTokens: response.usage.output_tokens,
          costMicros: Math.round(
            response.usage.input_tokens * price.input +
              (response.usage.cache_creation_input_tokens ?? 0) * price.input * 1.25 +
              (response.usage.cache_read_input_tokens ?? 0) * price.input * 0.1 +
              response.usage.output_tokens * price.output,
          ),
          model: response.model,
        },
      };
    },
  };
}

// ───────────── Image: OpenAI Images API (HTTP) ─────────────

const OPENAI_SIZES = { "1:1": "1024x1024", "4:5": "1024x1536", "9:16": "1024x1536", "16:9": "1536x1024" } as const;

export function openAiImage(cfg: ProviderRuntimeConfig): ImageProvider {
  const apiKey = cfg.apiKey || process.env.OPENAI_API_KEY;
  const model = cfg.model || "gpt-image-1";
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
        "No misspelled text. Social-media ready, high quality.",
      ].filter(Boolean).join(" ");
      const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model, prompt, size: OPENAI_SIZES[req.aspectRatio], n: req.count ?? 1 }),
        signal: req.signal ?? AbortSignal.timeout(180_000),
      });
      if (!res.ok) throw new AppError("AI_PROVIDER_ERROR", `OpenAI images ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as { data: { b64_json?: string; url?: string }[] };
      return {
        images: body.data.map((d) => ({
          data: d.b64_json ? new Uint8Array(Buffer.from(d.b64_json, "base64")) : undefined,
          url: d.url,
          mimeType: "image/png",
        })),
        usage: { units: body.data.length, model },
      };
    },
  };
}

// ───────────── Voice: ElevenLabs (HTTP) ─────────────

export function elevenLabsVoice(cfg: ProviderRuntimeConfig): VoiceProvider {
  const apiKey = cfg.apiKey;
  const model = cfg.model || "eleven_multilingual_v2";
  const voices = (cfg.config?.voices as Record<string, string> | undefined) ?? {};
  return {
    key: "elevenlabs",
    displayName: "ElevenLabs",
    async synthesize(req) {
      if (!apiKey) throw new AppError("AI_NO_PROVIDER", "ElevenLabs has no API key");
      const voiceId = req.voiceId ?? voices[`${req.language}_${req.gender ?? "female"}`] ?? voices.default;
      if (!voiceId) throw new AppError("AI_NO_PROVIDER", "No ElevenLabs voice configured (config.voices)");
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: "POST",
        headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({ text: req.text, model_id: model }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new AppError("AI_PROVIDER_ERROR", `ElevenLabs ${res.status}`);
      return {
        audio: { data: new Uint8Array(await res.arrayBuffer()), mimeType: "audio/mpeg" },
        usage: { units: req.text.length, model },
      };
    },
  };
}

// ───────────── Video / presenter: integration templates ─────────────

/**
 * Placeholder adapters for video vendors (image-to-video, text-to-video, AI presenter).
 * They are registered so the Admin Panel can list them; until the vendor's HTTP calls are filled in
 * they fail fast with AI_NO_PROVIDER and the fallback chain moves to the next provider.
 * Filling one in means implementing submit() + poll() against the vendor's REST API — nothing else changes.
 */
function pendingVideo(key: string, displayName: string): VideoProvider {
  return {
    key,
    displayName,
    modes: ["text-to-video", "image-to-video"],
    async submit() {
      throw new AppError("AI_NO_PROVIDER", `${displayName} adapter is not connected yet`, { retryable: false });
    },
    async poll() {
      return { state: "failed", error: `${displayName} adapter is not connected yet` };
    },
  };
}

function pendingPresenter(key: string, displayName: string): PresenterProvider {
  return {
    key,
    displayName,
    async submit() {
      throw new AppError("AI_NO_PROVIDER", `${displayName} adapter is not connected yet`, { retryable: false });
    },
    async poll() {
      return { state: "failed", error: `${displayName} adapter is not connected yet` };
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
  registerProvider("VIDEO", "runway", () => pendingVideo("runway", "Runway"));
  registerProvider("VIDEO", "kling", () => pendingVideo("kling", "Kling"));
  registerProvider("VIDEO", "luma", () => pendingVideo("luma", "Luma"));
  registerProvider("PRESENTER", "heygen", () => pendingPresenter("heygen", "HeyGen"));
  registerProvider("PRESENTER", "synthesia", () => pendingPresenter("synthesia", "Synthesia"));
}

/** Adapters an admin can pick per kind in the Admin Panel. */
export const ADAPTER_CATALOG = {
  TEXT: [{ key: "anthropic", name: "Anthropic Claude", defaultModel: "claude-opus-5-5", costUnit: "1k_tokens" }],
  IMAGE: [{ key: "openai-image", name: "OpenAI Images", defaultModel: "gpt-image-1", costUnit: "image" }],
  VIDEO: [
    { key: "runway", name: "Runway (image/text-to-video)", defaultModel: "", costUnit: "second" },
    { key: "kling", name: "Kling", defaultModel: "", costUnit: "second" },
    { key: "luma", name: "Luma", defaultModel: "", costUnit: "second" },
  ],
  VOICE: [{ key: "elevenlabs", name: "ElevenLabs", defaultModel: "eleven_multilingual_v2", costUnit: "1k_chars" }],
  PRESENTER: [
    { key: "heygen", name: "HeyGen", defaultModel: "", costUnit: "request" },
    { key: "synthesia", name: "Synthesia", defaultModel: "", costUnit: "request" },
  ],
} as const;
