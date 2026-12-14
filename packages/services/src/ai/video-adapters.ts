import { randomUUID } from "node:crypto";
import { AppError, type AsyncJobStatus, type GeneratedFile, type PresenterProvider, type ProviderRuntimeConfig, type VideoProvider } from "@marketmind/core";

/**
 * Video vendors:
 *  - Higgsfield   → one API key, many models (Kling 3.0, Seedance 2.5, MiniMax H3...). Model = endpoint path.
 *  - Gemini Omni  → Google's video model on the Gemini API (successor of Veo there).
 *  - HeyGen       → AI presenter (talking avatar) for "talk to camera" scenes.
 * Each clip is short (3–15 s); the Reel pipeline plans several scenes and stitches them into a 15–60 s Reel.
 * Keys never leave the server: they are stored encrypted in AIProvider (or read from env) and only sent to the vendor.
 */

const SAFE_ERR = 400;

async function vendorError(vendor: string, res: Response): Promise<AppError> {
  const body = (await res.text().catch(() => "")).slice(0, SAFE_ERR);
  // 4xx (bad input, auth, moderation) won't heal on retry; 429/5xx will.
  const retryable = res.status === 429 || res.status >= 500;
  return new AppError("AI_PROVIDER_ERROR", `${vendor} ${res.status}: ${body}`, { retryable });
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));
const isPublicHttps = (u?: string) => !!u && /^https:\/\//i.test(u) && !/^https:\/\/(localhost|127\.|10\.|192\.168\.)/i.test(u);

// ───────────── Higgsfield ─────────────

const HF_BASE = "https://api.higgsfield.ai";

type HfFamily = "kling" | "seedance" | "minimax" | "other";

/** USD per generated second (Higgsfield list prices, approximate) → micro-USD. */
const HF_PRICE_PER_SEC: Record<HfFamily, number> = { seedance: 0.118, kling: 0.126, minimax: 0.13, other: 0.12 }; // open.higgsfield.ai list prices, Dec 2026 — the run measures real spend via the dashboard;
const HF_RANGE: Record<HfFamily, { min: number; max: number }> = {
  kling: { min: 3, max: 15 },
  seedance: { min: 4, max: 30 },
  minimax: { min: 5, max: 15 },
  other: { min: 5, max: 10 },
};

/** Recommended models: cheapest strong model on Basic, Kling 3.0 on Growth, Kling 3.0 Pro on Pro. */
export const HIGGSFIELD_DEFAULT_MODELS: Record<string, string> = {
  default: "/bytedance/seedance-2.5/image-to-video",
  basic: "/bytedance/seedance-2.5/image-to-video",
  growth: "/kling-video/v3.0/std/image-to-video",
  pro: "/kling-video/v3.0/pro/image-to-video",
};

function hfFamily(path: string): HfFamily {
  if (path.includes("kling")) return "kling";
  if (path.includes("seedance")) return "seedance";
  if (path.includes("minimax")) return "minimax";
  return "other";
}

export function higgsfieldVideo(cfg: ProviderRuntimeConfig): VideoProvider {
  const apiKey = cfg.apiKey; // "KEY_ID:KEY_SECRET"
  const byPlan = (cfg.config?.modelsByPlan as Record<string, string> | undefined) ?? {};
  const extra = (cfg.config?.extraBody as Record<string, unknown> | undefined) ?? {};
  // Admin's per-plan model → admin's single model → recommended model for the plan.
  const modelFor = (tier?: string) => {
    const path = (tier ? byPlan[tier] : undefined) || cfg.model || (tier ? HIGGSFIELD_DEFAULT_MODELS[tier] : undefined) || HIGGSFIELD_DEFAULT_MODELS.default!;
    if (!/^\/[a-z0-9./_-]+$/i.test(path)) throw new AppError("AI_PROVIDER_ERROR", "Invalid Higgsfield model path", { retryable: false });
    return path;
  };
  const headers = () => {
    if (!apiKey) throw new AppError("AI_NO_PROVIDER", "Higgsfield has no API key", { retryable: false });
    return { authorization: `Key ${apiKey}`, "content-type": "application/json", accept: "application/json" };
  };

  return {
    key: "higgsfield",
    displayName: "Higgsfield (Kling / Seedance / MiniMax)",
    modes: ["image-to-video", "text-to-video"],
    durationRange: (tier) => HF_RANGE[hfFamily(modelFor(tier))],
    async submit(req) {
      let path = modelFor(req.tier);
      const fam = hfFamily(path);
      const image = isPublicHttps(req.imageUrl) ? req.imageUrl : undefined;
      // Vendors fetch the start frame themselves → it must be a public HTTPS URL; otherwise fall back to text-to-video.
      if (!image) path = path.replace(/image-to-video$/, "text-to-video");
      const { min, max } = HF_RANGE[fam];
      const duration = clamp(req.durationSec, min, max);
      const prompt = req.prompt.slice(0, 2400);
      // Image-to-video framing follows the start frame; text-to-video defaults to 16:9, so ask for the Reel's ratio explicitly.
      const frame = image ? { image_url: image } : { aspect_ratio: req.aspectRatio };
      const body: Record<string, unknown> =
        fam === "kling"
          ? { prompt, duration, sound: "off", ...frame }
          : fam === "seedance"
            ? { prompt, duration, resolution: "720p", generate_audio: false, ...frame }
            : fam === "minimax"
              ? { prompt, duration, aspect_ratio: req.aspectRatio, ...(image ? { image_url: image } : {}) }
              : { prompt, duration, ...(image ? { image_url: image } : {}) };
      const res = await fetch(`${HF_BASE}${path}`, {
        method: "POST",
        headers: { ...headers(), "idempotency-key": randomUUID() },
        body: JSON.stringify({ ...body, ...extra }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw await vendorError("Higgsfield", res);
      const out = (await res.json()) as { request_id?: string };
      if (!out.request_id) throw new AppError("AI_PROVIDER_ERROR", "Higgsfield returned no request_id");
      return { jobId: out.request_id, usage: { units: duration, costMicros: Math.round(duration * HF_PRICE_PER_SEC[fam] * 1_000_000), model: path } };
    },
    async poll(jobId): Promise<AsyncJobStatus<GeneratedFile>> {
      if (!/^[a-zA-Z0-9-]+$/.test(jobId)) return { state: "failed", error: "Invalid job id" };
      const res = await fetch(`${HF_BASE}/requests/${jobId}/status`, { headers: headers(), signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) return { state: "running" };
      if (!res.ok) return { state: "failed", error: `Higgsfield status ${res.status}` };
      const s = (await res.json()) as { status: string; video?: { url?: string }; error?: string };
      if (s.status === "queued") return { state: "pending" };
      if (s.status === "in_progress") return { state: "running" };
      if (s.status === "completed" && s.video?.url) return { state: "succeeded", result: { url: s.video.url, mimeType: "video/mp4" } };
      if (s.status === "nsfw") return { state: "failed", error: "Higgsfield moderation rejected the clip" };
      return { state: "failed", error: s.error ?? `Higgsfield ${s.status}` };
    },
  };
}

// ───────────── Google Gemini Omni (Gemini API · Interactions) ─────────────

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_PRICE_PER_SEC = 0.07;

type GeminiPart = { type?: string; data?: string; uri?: string; mime_type?: string; mimeType?: string };

/** Finds the first video part anywhere in an interaction (the response nests it under steps[].content[]). */
function findVideo(node: unknown, depth = 0): GeminiPart | null {
  if (!node || typeof node !== "object" || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const v = findVideo(n, depth + 1);
      if (v) return v;
    }
    return null;
  }
  const o = node as GeminiPart & Record<string, unknown>;
  if (o.type === "video" && (o.data || o.uri)) return o;
  for (const v of Object.values(o)) {
    const found = findVideo(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export function geminiOmniVideo(cfg: ProviderRuntimeConfig): VideoProvider {
  const apiKey = cfg.apiKey;
  const model = cfg.model || "gemini-omni-1.2-flash";
  const resolution = (cfg.config?.resolution as string | undefined) ?? "720p";
  const headers = () => {
    if (!apiKey) throw new AppError("AI_NO_PROVIDER", "Gemini has no API key", { retryable: false });
    return { "x-goog-api-key": apiKey, "content-type": "application/json" };
  };
  return {
    key: "gemini-omni",
    displayName: "Google Gemini Omni",
    modes: ["image-to-video", "text-to-video"],
    durationRange: () => ({ min: 3, max: 15 }),
    async submit(req) {
      const duration = clamp(req.durationSec, 3, 15);
      const input = req.imageData
        ? [
            { type: "image", data: Buffer.from(req.imageData.data).toString("base64"), mime_type: req.imageData.mimeType },
            { type: "text", text: req.prompt },
          ]
        : req.prompt;
      const res = await fetch(`${GEMINI_BASE}/interactions`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ model, input, response_format: { type: "video", aspect_ratio: req.aspectRatio, resolution, duration: `${duration}s` } }),
        signal: AbortSignal.timeout(5.5 * 60_000),
      });
      if (!res.ok) throw await vendorError("Gemini", res);
      const out = (await res.json()) as { id?: string; name?: string };
      const id = out.id ?? out.name?.split("/").pop();
      if (!id) throw new AppError("AI_PROVIDER_ERROR", "Gemini returned no interaction id");
      return { jobId: id, usage: { units: duration, costMicros: Math.round(duration * GEMINI_PRICE_PER_SEC * 1_000_000), model } };
    },
    async poll(jobId) {
      if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) return { state: "failed", error: "Invalid job id" };
      const res = await fetch(`${GEMINI_BASE}/interactions/${jobId}`, { headers: headers(), signal: AbortSignal.timeout(120_000) });
      if (res.status === 429 || res.status >= 500) return { state: "running" };
      if (!res.ok) return { state: "failed", error: `Gemini status ${res.status}` };
      const body = (await res.json()) as { status?: string; error?: { message?: string } } & Record<string, unknown>;
      if (body.error) return { state: "failed", error: body.error.message ?? "Gemini failed" };
      const v = findVideo(body);
      if (v?.data) return { state: "succeeded", result: { data: new Uint8Array(Buffer.from(v.data, "base64")), mimeType: v.mime_type ?? v.mimeType ?? "video/mp4" } };
      if (v?.uri) return { state: "succeeded", result: { url: v.uri, mimeType: v.mime_type ?? v.mimeType ?? "video/mp4" } };
      if (body.status && /fail|cancel/i.test(body.status)) return { state: "failed", error: `Gemini ${body.status}` };
      return { state: "running" };
    },
  };
}

// ───────────── HeyGen (AI presenter) ─────────────

const HEYGEN_BASE = "https://api.heygen.com/v3";

// Stock presenters (Avatar 6 "looks", portrait framing) offered to businesses; the first of each is the default.
export const HEYGEN_PRESENTERS = {
  female: [
    { id: "e692d852ad954ab1921abe69f5b0969e", name: "Mabel" },
    { id: "e743e1875f3846b5bc858eb02cb4fb57", name: "Reem" },
  ],
  male: [
    { id: "f38ecd53efa64ba28106d4e6067dc395", name: "Gareth" },
    { id: "0820f36ea67d4c1c8b2351107340ee3d", name: "Landon" },
  ],
} as const;

const HEYGEN_AUDIO_EXT: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a" };

export function heygenPresenter(cfg: ProviderRuntimeConfig): PresenterProvider {
  const apiKey = cfg.apiKey;
  const avatarId = (cfg.config?.avatarId as string | undefined) || HEYGEN_PRESENTERS.female[0].id;
  const voices = (cfg.config?.voices as Record<string, string | undefined> | undefined) ?? {};
  // Avatar 6 Turbo: $0.05/s at 1080p, the newest engine the stock looks support.
  const engine = (cfg.config?.engine as string | undefined) || "heygen-avatar-6-turbo";
  const headers = () => {
    if (!apiKey) throw new AppError("AI_NO_PROVIDER", "HeyGen has no API key", { retryable: false });
    return { "x-api-key": apiKey, "content-type": "application/json", accept: "application/json" };
  };
  return {
    key: "heygen",
    displayName: "HeyGen (AI presenter)",
    async submit(req) {
      const avatar = req.avatarId ?? avatarId;
      // Own narration first: HeyGen has no stock Hebrew voices, and this keeps one brand voice across every scene.
      let speech: Record<string, unknown>;
      if (req.audio) {
        const ext = HEYGEN_AUDIO_EXT[req.audio.mimeType] ?? "mp3";
        const form = new FormData();
        form.append("file", new Blob([Buffer.from(req.audio.data)], { type: req.audio.mimeType }), `narration.${ext}`);
        const up = await fetch(`${HEYGEN_BASE}/assets`, { method: "POST", headers: { "x-api-key": headers()["x-api-key"] }, body: form, signal: AbortSignal.timeout(60_000) });
        if (!up.ok) throw await vendorError("HeyGen upload", up);
        const asset = ((await up.json()) as { data?: { asset_id?: string } }).data?.asset_id;
        if (!asset) throw new AppError("AI_PROVIDER_ERROR", "HeyGen returned no asset_id");
        speech = { audio_asset_id: asset };
      } else {
        // No voice configured → HeyGen speaks with the avatar's default voice.
        const voice = voices[req.language] ?? voices.default;
        speech = { script: req.script.slice(0, 5000), ...(voice ? { voice_id: voice } : {}) };
      }
      const res = await fetch(`${HEYGEN_BASE}/videos`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          type: "avatar",
          avatar_id: avatar,
          ...speech,
          aspect_ratio: req.aspectRatio,
          resolution: "1080p",
          engine: { type: engine },
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw await vendorError("HeyGen", res);
      const out = (await res.json()) as { data?: { video_id?: string }; video_id?: string };
      const id = out.data?.video_id ?? out.video_id;
      if (!id) throw new AppError("AI_PROVIDER_ERROR", "HeyGen returned no video_id");
      return { jobId: id };
    },
    async poll(jobId) {
      if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) return { state: "failed", error: "Invalid job id" };
      const res = await fetch(`${HEYGEN_BASE}/videos/${jobId}`, { headers: headers(), signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) return { state: "running" };
      if (!res.ok) return { state: "failed", error: `HeyGen status ${res.status}` };
      const raw = (await res.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
      const d = (raw.data ?? raw) as { status?: string; video_url?: string; duration?: number; failure_message?: string };
      if (d.status === "completed" && d.video_url) return { state: "succeeded", result: { url: d.video_url, mimeType: "video/mp4", durationSec: d.duration } };
      if (d.status === "failed") return { state: "failed", error: d.failure_message ?? "HeyGen failed" };
      return { state: d.status === "pending" || d.status === "waiting" ? "pending" : "running" };
    },
  };
}
