/**
 * AI provider contracts. Agents depend ONLY on these interfaces; concrete adapters
 * (Anthropic, OpenAI, Runway, ElevenLabs, HeyGen, ...) are registered in ./registry.ts
 * and selected at runtime from the AIProvider table (priority + fallback).
 */

export interface UsageReport {
  inputTokens?: number;
  outputTokens?: number;
  /** Generic billable units (images, seconds of video, characters of voice). */
  units?: number;
  /** Provider cost in micro-USD (1/1,000,000 USD) if the adapter can compute it. */
  costMicros?: number;
  model?: string;
}

export interface ProviderMeta {
  /** Adapter key, matches AIProvider.key in the DB. */
  key: string;
  displayName: string;
}

// ── Text ──────────────────────────────────────────────

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface TextRequest {
  system?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  /** When set, the adapter must return JSON matching this JSON-Schema in `json`. */
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  /** Let the model search and read the public web (vendor-side, so no fetch happens on our servers). */
  web?: { maxSearches: number; maxFetches: number };
  /** Images shown to the model with the last user message (e.g. the business logo). */
  images?: { data: Uint8Array; mimeType: string }[];
  /** Reasoning depth for this call (e.g. "low" for plain translation); defaults to the provider's setting. */
  effort?: "low" | "medium" | "high";
  signal?: AbortSignal;
}

export interface TextResult {
  text: string;
  json?: unknown;
  usage: UsageReport;
}

export interface TextProvider extends ProviderMeta {
  generate(req: TextRequest): Promise<TextResult>;
}

// ── Image ─────────────────────────────────────────────

export interface ImageRequest {
  prompt: string;
  negativePrompt?: string;
  aspectRatio: "1:1" | "4:5" | "9:16" | "16:9";
  /** Reference images (signed URLs) — logo, product photos — for brand consistency. */
  referenceImageUrls?: string[];
  /** The business's own photos the picture is built from (bytes): the first is the main subject. */
  references?: { data: Uint8Array; mimeType: string }[];
  brandColors?: string[];
  style?: string;
  count?: number;
  signal?: AbortSignal;
}

export interface GeneratedFile {
  /** Either raw bytes or a temporary URL the worker will download and store. */
  data?: Uint8Array;
  url?: string;
  mimeType: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface ImageResult {
  images: GeneratedFile[];
  usage: UsageReport;
}

/** Edit an existing picture (e.g. the owner's screenshot): keep its layout, change only what the instruction says. */
export interface ImageEditRequest {
  image: { data: Uint8Array; mimeType: string };
  instruction: string;
  signal?: AbortSignal;
}

export interface ImageProvider extends ProviderMeta {
  generate(req: ImageRequest): Promise<ImageResult>;
  edit?(req: ImageEditRequest): Promise<ImageResult>;
}

// ── Video (async: submit → poll) ─────────────────────

export type VideoMode = "text-to-video" | "image-to-video";

export interface VideoRequest {
  mode: VideoMode;
  prompt: string;
  /** Public HTTPS URL of the start frame (vendors that fetch media themselves). */
  imageUrl?: string;
  /** Start frame bytes (vendors that accept inline media). */
  imageData?: { data: Uint8Array; mimeType: string };
  durationSec: number;
  aspectRatio: "9:16" | "1:1" | "16:9";
  /** Subscription tier → lets an adapter pick a cheaper / stronger model per plan. */
  tier?: string;
}

export interface AsyncJobStatus<T> {
  state: "pending" | "running" | "succeeded" | "failed";
  result?: T;
  error?: string;
  usage?: UsageReport;
}

export interface VideoProvider extends ProviderMeta {
  modes: VideoMode[];
  /** Hard limits of the underlying model; the pipeline plans scene lengths within them. */
  durationRange?: (tier?: string) => { min: number; max: number };
  submit(req: VideoRequest): Promise<{ jobId: string; usage?: UsageReport }>;
  poll(jobId: string): Promise<AsyncJobStatus<GeneratedFile>>;
}

// ── Voice ─────────────────────────────────────────────

export interface VoiceRequest {
  text: string;
  language: "he" | "en" | "ar";
  voiceId?: string;
  gender?: "female" | "male";
  /** Also return when each character is spoken (one natural take can then be cut per scene). */
  timestamps?: boolean;
  /** Delivery direction for vendors that take one (accent / dialect / mood), e.g. Gemini TTS. */
  style?: string;
}

/** Per-character timing of a synthesized take (same length arrays). */
export interface VoiceAlignment { characters: string[]; startSec: number[]; endSec: number[] }

export interface AudioAssetRequest { prompt: string; durationSec: number }

export interface VoiceProvider extends ProviderMeta {
  synthesize(req: VoiceRequest): Promise<{ audio: GeneratedFile; usage: UsageReport; alignment?: VoiceAlignment }>;
  /** Instrumental background music (optional capability). */
  music?(req: AudioAssetRequest): Promise<{ audio: GeneratedFile; usage: UsageReport }>;
  /** A short sound effect, e.g. a transition swoosh (optional capability). */
  soundEffect?(req: AudioAssetRequest): Promise<{ audio: GeneratedFile; usage: UsageReport }>;
}

// ── AI presenter / avatar ────────────────────────────

export interface PresenterRequest {
  script: string;
  language: "he" | "en" | "ar";
  avatarId?: string;
  /** Pre-recorded narration (e.g. the business's ElevenLabs voice). The avatar lip-syncs to it and `script` is not spoken. */
  audio?: { data: Uint8Array; mimeType: string };
  backgroundUrl?: string;
  aspectRatio: "9:16" | "1:1";
}

export interface PresenterProvider extends ProviderMeta {
  submit(req: PresenterRequest): Promise<{ jobId: string; usage?: UsageReport }>;
  poll(jobId: string): Promise<AsyncJobStatus<GeneratedFile>>;
}

export type AIKind = "TEXT" | "IMAGE" | "VIDEO" | "VOICE" | "PRESENTER";

export interface ProviderByKind {
  TEXT: TextProvider;
  IMAGE: ImageProvider;
  VIDEO: VideoProvider;
  VOICE: VoiceProvider;
  PRESENTER: PresenterProvider;
}

/** Runtime config passed to an adapter factory (decrypted API key, model, extra JSON config). */
export interface ProviderRuntimeConfig {
  apiKey?: string;
  model?: string;
  config?: Record<string, unknown>;
}
