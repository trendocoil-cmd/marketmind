import { AppError } from "../../errors";
import { randomToken } from "../../crypto";
import type { Platform, SocialProvider } from "./types";

const providers = new Map<Platform, SocialProvider>();

export function registerSocialProvider(p: SocialProvider) {
  providers.set(p.platform, p);
}

export function getSocialProvider(platform: Platform): SocialProvider {
  const p = providers.get(platform);
  if (!p) throw new AppError("SOCIAL_NOT_CONNECTED", `No provider registered for ${platform}`);
  return p;
}

export function listSocialProviders(): { platform: Platform; available: boolean }[] {
  const all: Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK", "LINKEDIN", "PINTEREST"];
  return all.map((platform) => ({ platform, available: providers.get(platform)?.isConfigured() ?? false }));
}

/**
 * Dev-only mock social provider: lets the whole connect → publish → analytics flow run without a Meta app.
 * Never registered in production.
 */
export const mockInstagram: SocialProvider = {
  platform: "INSTAGRAM",
  isConfigured: () => true,
  getAuthUrl(redirectUri) {
    const state = randomToken(16);
    return { url: `${redirectUri}?code=mock_code&state=${state}`, state };
  },
  async exchangeCode() {
    return [
      {
        externalAccountId: "mock_ig_1789",
        username: "demo.business",
        displayName: "Demo Business",
        profileImageUrl: "https://placehold.co/160x160/FF5C8A/FFFFFF/png?text=IG",
        accessToken: `mock_token_${randomToken(8)}`,
        tokenExpiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000),
        scopes: ["instagram_business_basic", "instagram_business_content_publish"],
      },
    ];
  },
  async refreshToken() {
    return { accessToken: `mock_token_${randomToken(8)}`, expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000) };
  },
  async publish() {
    const id = `mock_media_${Date.now()}`;
    return { externalId: id, permalink: `https://instagram.com/p/${id}` };
  },
  async getMediaMetrics() {
    const r = (n: number) => Math.floor(Math.random() * n);
    const reach = 400 + r(4000);
    return { reach, views: reach + r(3000), impressions: reach + r(800), likes: r(400), comments: r(40), shares: r(60), saves: r(90) };
  },
  async listRecentMedia(_c, limit) {
    const topics = ["Behind the scenes", "Customer story", "New product", "Tip of the week", "Team photo", "Special offer"];
    return Array.from({ length: Math.min(limit, 12) }, (_, i) => ({
      id: `mock_existing_${i}`, caption: `${topics[i % topics.length]} #local`, mediaType: i % 3 === 0 ? "VIDEO" : "IMAGE", productType: i % 3 === 0 ? "REELS" : "FEED",
      timestamp: new Date(Date.now() - (i + 1) * 4 * 86400000).toISOString(), likes: 20 + ((i * 37) % 150), comments: (i * 7) % 20,
    }));
  },
  async getAccountMetrics(_c, since, until) {
    const out = [];
    let followers = 1200;
    for (let d = new Date(since); d <= until; d = new Date(d.getTime() + 86400000)) {
      followers += Math.floor(Math.random() * 12) - 2;
      out.push({ date: new Date(d), followers, reach: 300 + Math.floor(Math.random() * 900) });
    }
    return out;
  },
};
