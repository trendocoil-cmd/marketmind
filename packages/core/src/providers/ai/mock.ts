import type {
  ImageProvider,
  PresenterProvider,
  TextProvider,
  VideoProvider,
  VoiceProvider,
} from "./types";

/**
 * Mock adapters: deterministic, offline, zero-cost. Used in dev/tests and as the last-resort
 * fallback when no real provider is configured, so every flow works end-to-end before API keys exist.
 */

const PLACEHOLDER_IMAGE = (w: number, h: number, label: string) =>
  `https://placehold.co/${w}x${h}/6D4AFF/FFFFFF/png?text=${encodeURIComponent(label)}`;

const SIZES = { "1:1": [1080, 1080], "4:5": [1080, 1350], "9:16": [1080, 1920], "16:9": [1920, 1080] } as const;

export const mockText: TextProvider = {
  key: "mock",
  displayName: "Mock text (dev)",
  async generate(req) {
    const last = req.messages.at(-1)?.content ?? "";
    if (req.jsonSchema) {
      // Return an empty-but-valid object; agents provide richer fixture data via their own fallbacks.
      return { text: "{}", json: {}, usage: { inputTokens: last.length / 4, outputTokens: 2, costMicros: 0, model: "mock" } };
    }
    return {
      text: `[mock] ${last.slice(0, 200)}`,
      usage: { inputTokens: Math.ceil(last.length / 4), outputTokens: 20, costMicros: 0, model: "mock" },
    };
  },
};

export const mockImage: ImageProvider = {
  key: "mock",
  displayName: "Mock images (placeholder)",
  async generate(req) {
    const [w, h] = SIZES[req.aspectRatio];
    const count = req.count ?? 1;
    return {
      images: Array.from({ length: count }, (_, i) => ({
        url: PLACEHOLDER_IMAGE(w, h, `AI image ${i + 1}`),
        mimeType: "image/png",
        width: w,
        height: h,
      })),
      usage: { units: count, costMicros: 0, model: "mock" },
    };
  },
};

const mockJobs = new Map<string, number>();

function asyncMock(key: string, displayName: string) {
  return {
    key,
    displayName,
    async submit() {
      const jobId = `mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      mockJobs.set(jobId, Date.now());
      return { jobId };
    },
    async poll(jobId: string) {
      const started = mockJobs.get(jobId) ?? 0;
      if (Date.now() - started < 3000) return { state: "running" as const };
      return {
        state: "succeeded" as const,
        result: {
          url: "https://samplelib.com/lib/preview/mp4/sample-5s.mp4",
          mimeType: "video/mp4",
          width: 1080,
          height: 1920,
          durationSec: 5,
        },
        usage: { units: 5, costMicros: 0, model: "mock" },
      };
    },
  };
}

export const mockVideo: VideoProvider = { ...asyncMock("mock", "Mock video"), modes: ["text-to-video", "image-to-video"] };
export const mockPresenter: PresenterProvider = asyncMock("mock", "Mock presenter");

export const mockVoice: VoiceProvider = {
  key: "mock",
  displayName: "Mock voice",
  async synthesize(req) {
    return {
      audio: { url: "https://samplelib.com/lib/preview/mp3/sample-3s.mp3", mimeType: "audio/mpeg", durationSec: 3 },
      usage: { units: req.text.length, costMicros: 0, model: "mock" },
    };
  },
};
