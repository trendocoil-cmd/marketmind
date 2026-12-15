import { AppError, createLogger, type AccountMetrics, type ConnectedAccount, type MediaMetrics, type PublishRequest, type RecentMedia, type SocialCredentials, type SocialProvider } from "@marketmind/core";
import { randomToken } from "@marketmind/core/crypto";

/**
 * Instagram Graph API, two connection modes (no Facebook Page needed in either):
 *  - "Unified login" (Meta apps created from late 2025 on): set META_IG_CONFIG_ID. Facebook Login for Business with a
 *    configuration → graph.facebook.com/oauth/access_token → a system-user token that never expires; accounts come from
 *    /me/assigned_instagram_accounts and every call goes to graph.facebook.com.
 *  - "Instagram Login" (older apps): instagram.com/oauth/authorize → api.instagram.com/oauth/access_token (short-lived)
 *    → graph.instagram.com/access_token (60-day), with INSTAGRAM_APP_ID/SECRET.
 * Tokens from Instagram Login start with "IG"; everything else is a Facebook-graph token, so each call picks its host from the token.
 * Publishing: create media container → wait until FINISHED → media_publish.
 * We never see or store the user's Instagram password; tokens are encrypted at rest by the caller.
 */
const log = createLogger("instagram");

const SCOPES = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_insights", "instagram_business_manage_comments"];
const GRAPH = "https://graph.instagram.com";
const FB_GRAPH = "https://graph.facebook.com";

/** Unified login: the configuration ID from Meta app → Instagram → API setup with Unified login. */
const igConfigId = () => process.env.META_IG_CONFIG_ID || "";
const unified = () => Boolean(igConfigId());
const hostFor = (token?: string) => (token && !token.startsWith("IG") ? FB_GRAPH : GRAPH);

/** Instagram Login uses its own app ID/secret (Meta app → Instagram → API setup), not the Meta app's. */
const igAppId = () => (unified() ? process.env.META_APP_ID || "" : process.env.INSTAGRAM_APP_ID || process.env.META_APP_ID || "");
const igAppSecret = () => (unified() ? process.env.META_APP_SECRET || "" : process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || "");

function version() {
  return process.env.META_GRAPH_VERSION ?? "v23.0";
}

interface GraphError {
  error?: { message: string; type?: string; code?: number; error_subcode?: number };
}

async function graph<T>(path: string, init: RequestInit & { token?: string; query?: Record<string, string> } = {}): Promise<T> {
  const url = new URL(path.startsWith("http") ? path : `${hostFor(init.token)}/${version()}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  if (init.token) url.searchParams.set("access_token", init.token);
  const res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(60_000) });
  const body = (await res.json().catch(() => ({}))) as T & GraphError;
  if (!res.ok || body.error) {
    const e = body.error;
    // 190 = invalid/expired token → reconnect required (not retryable)
    if (e?.code === 190 || res.status === 401) throw new AppError("SOCIAL_TOKEN_EXPIRED", e?.message ?? "Instagram token expired", { retryable: false });
    // 4/17/32/613 = rate limits → retryable
    const rateLimited = [4, 17, 32, 613].includes(e?.code ?? 0) || res.status === 429;
    throw new AppError("PUBLISH_FAILED", `Instagram API: ${e?.message ?? res.statusText}`, { retryable: rateLimited || res.status >= 500, details: { code: e?.code, subcode: e?.error_subcode } });
  }
  return body;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForContainer(containerId: string, token: string, timeoutMs = 5 * 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await graph<{ status_code: "IN_PROGRESS" | "FINISHED" | "ERROR" | "EXPIRED" | "PUBLISHED"; status?: string }>(containerId, { token, query: { fields: "status_code,status" } });
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new AppError("PUBLISH_FAILED", `Instagram could not process the media (${s.status ?? s.status_code})`, { retryable: false });
    await sleep(4000);
  }
  throw new AppError("PUBLISH_FAILED", "Instagram media processing timed out");
}

async function exchangeUnified(code: string, redirectUri: string): Promise<ConnectedAccount[]> {
  const tok = await graph<{ access_token: string; expires_in?: number }>(`${FB_GRAPH}/${version()}/oauth/access_token`, {
    query: { client_id: igAppId(), client_secret: igAppSecret(), redirect_uri: redirectUri, code: code.replace(/#_$/, "") },
  });
  const token = tok.access_token;
  // Granted permissions, read with the app token so a user token never has to inspect itself.
  const dbg = await graph<{ data?: { scopes?: string[]; expires_at?: number } }>(`${FB_GRAPH}/${version()}/debug_token`, {
    query: { input_token: token, access_token: `${igAppId()}|${igAppSecret()}` },
  }).catch(() => ({ data: undefined }));
  const scopes = dbg.data?.scopes ?? [];
  if (scopes.length && !scopes.some((s) => s === "instagram_basic" || s === "instagram_content_publish")) {
    throw new AppError("SOCIAL_NOT_CONNECTED", "Instagram permissions were not granted", { retryable: false });
  }
  const list = await graph<{ data: { id: string; username?: string; name?: string; profile_picture_url?: string }[] }>("me/assigned_instagram_accounts", {
    token, query: { fields: "id,username,name,profile_picture_url" },
  });
  if (!list.data?.length) throw new AppError("SOCIAL_NOT_CONNECTED", "No Instagram account was selected", { retryable: false });
  const expiresAt = dbg.data?.expires_at ? new Date(dbg.data.expires_at * 1000) : tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : undefined;
  return Promise.all(list.data.map(async (a) => {
    const p = a.username ? a : await graph<{ username: string; name?: string; profile_picture_url?: string }>(a.id, { token, query: { fields: "username,name,profile_picture_url" } }).catch(() => ({ username: a.id, name: undefined, profile_picture_url: undefined }));
    return { externalAccountId: a.id, username: p.username ?? a.id, displayName: p.name ?? p.username ?? a.id, profileImageUrl: p.profile_picture_url, accessToken: token, tokenExpiresAt: expiresAt, scopes };
  }));
}

export const instagramProvider: SocialProvider = {
  platform: "INSTAGRAM",
  isConfigured: () => Boolean(igAppId() && igAppSecret()),

  getAuthUrl(redirectUri) {
    const state = randomToken(24);
    if (unified()) {
      const url = new URL(`https://www.facebook.com/${version()}/dialog/oauth`);
      url.searchParams.set("client_id", igAppId());
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("config_id", igConfigId());
      url.searchParams.set("response_type", "code");
      url.searchParams.set("override_default_response_type", "true");
      url.searchParams.set("state", state);
      return { url: url.toString(), state };
    }
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.searchParams.set("client_id", igAppId());
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPES.join(","));
    url.searchParams.set("state", state);
    url.searchParams.set("enable_fb_login", "0");
    return { url: url.toString(), state };
  },

  async exchangeCode(code, redirectUri): Promise<ConnectedAccount[]> {
    if (unified()) return exchangeUnified(code, redirectUri);
    const form = new URLSearchParams({
      client_id: igAppId(),
      client_secret: igAppSecret(),
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code: code.replace(/#_$/, ""),
    });
    const short = await graph<{ access_token: string; user_id: string | number; permissions?: string[] | string }>("https://api.instagram.com/oauth/access_token", { method: "POST", body: form });
    const long = await graph<{ access_token: string; expires_in: number }>(`${GRAPH}/access_token`, {
      query: { grant_type: "ig_exchange_token", client_secret: igAppSecret(), access_token: short.access_token },
    });
    const me = await graph<{ user_id?: string; id: string; username: string; name?: string; profile_picture_url?: string; account_type?: string }>("me", {
      token: long.access_token,
      query: { fields: "user_id,id,username,name,profile_picture_url,account_type" },
    });
    const scopes = Array.isArray(short.permissions) ? short.permissions : (short.permissions ?? SCOPES.join(",")).split(",");
    return [
      {
        externalAccountId: String(me.user_id ?? me.id ?? short.user_id),
        username: me.username,
        displayName: me.name ?? me.username,
        profileImageUrl: me.profile_picture_url,
        accessToken: long.access_token,
        tokenExpiresAt: new Date(Date.now() + long.expires_in * 1000),
        scopes,
      },
    ];
  },

  async refreshToken(creds) {
    // System-user tokens from Unified login never expire.
    if (hostFor(creds.accessToken) === FB_GRAPH) return { accessToken: creds.accessToken };
    const r = await graph<{ access_token: string; expires_in: number }>(`${GRAPH}/refresh_access_token`, { query: { grant_type: "ig_refresh_token", access_token: creds.accessToken } });
    return { accessToken: r.access_token, expiresAt: new Date(Date.now() + r.expires_in * 1000) };
  },

  async publish(creds: SocialCredentials, req: PublishRequest) {
    const token = creds.accessToken;
    const user = creds.externalAccountId;
    let creationId: string;
    if (req.kind === "CAROUSEL") {
      const children: string[] = [];
      for (const url of req.mediaUrls.slice(0, 10)) {
        const isVideo = /\.(mp4|mov)(\?|$)/i.test(url);
        const c = await graph<{ id: string }>(`${user}/media`, { method: "POST", token, query: { is_carousel_item: "true", ...(isVideo ? { media_type: "VIDEO", video_url: url } : { image_url: url }) } });
        await waitForContainer(c.id, token);
        children.push(c.id);
      }
      creationId = (await graph<{ id: string }>(`${user}/media`, { method: "POST", token, query: { media_type: "CAROUSEL", children: children.join(","), caption: req.caption ?? "" } })).id;
    } else if (req.kind === "REEL") {
      creationId = (await graph<{ id: string }>(`${user}/media`, {
        method: "POST", token,
        query: { media_type: "REELS", video_url: req.mediaUrls[0]!, caption: req.caption ?? "", share_to_feed: String(req.shareToFeed ?? true), ...(req.coverUrl ? { cover_url: req.coverUrl } : {}) },
      })).id;
    } else if (req.kind === "STORY_IMAGE" || req.kind === "STORY_VIDEO") {
      creationId = (await graph<{ id: string }>(`${user}/media`, {
        method: "POST", token,
        query: { media_type: "STORIES", ...(req.kind === "STORY_VIDEO" ? { video_url: req.mediaUrls[0]! } : { image_url: req.mediaUrls[0]! }) },
      })).id;
    } else {
      creationId = (await graph<{ id: string }>(`${user}/media`, { method: "POST", token, query: { image_url: req.mediaUrls[0]!, caption: req.caption ?? "" } })).id;
    }
    await waitForContainer(creationId, token);
    const published = await graph<{ id: string }>(`${user}/media_publish`, { method: "POST", token, query: { creation_id: creationId } });
    const info = await graph<{ permalink?: string }>(published.id, { token, query: { fields: "permalink" } }).catch(() => ({ permalink: undefined }));
    log.info("published", { mediaId: published.id });
    return { externalId: published.id, permalink: info.permalink };
  },

  async getMediaMetrics(creds, externalId): Promise<MediaMetrics> {
    const res = await graph<{ data: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] }>(`${externalId}/insights`, {
      token: creds.accessToken,
      query: { metric: "reach,views,likes,comments,shares,saved,total_interactions" },
    });
    const v = (name: string) => {
      const m = res.data.find((d) => d.name === name);
      return m?.total_value?.value ?? m?.values?.[0]?.value ?? 0;
    };
    return { reach: v("reach"), views: v("views"), likes: v("likes"), comments: v("comments"), shares: v("shares"), saves: v("saved"), raw: res.data };
  },

  async listRecentMedia(creds, limit): Promise<RecentMedia[]> {
    const res = await graph<{ data: { id: string; caption?: string; media_type: string; media_product_type?: string; timestamp: string; permalink?: string; like_count?: number; comments_count?: number; media_url?: string; thumbnail_url?: string }[] }>(`${creds.externalAccountId}/media`, {
      token: creds.accessToken,
      query: { fields: "id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count,media_url,thumbnail_url", limit: String(Math.min(limit, 50)) },
    });
    return res.data.map((m) => ({ id: m.id, caption: m.caption, mediaType: m.media_type, productType: m.media_product_type, timestamp: m.timestamp, permalink: m.permalink, likes: m.like_count, comments: m.comments_count, imageUrl: m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url }));
  },

  async getAccountMetrics(creds, since, until): Promise<AccountMetrics[]> {
    const profile = await graph<{ followers_count: number }>(creds.externalAccountId, { token: creds.accessToken, query: { fields: "followers_count" } });
    const insights = await graph<{ data: { name: string; values: { value: number; end_time: string }[] }[] }>(`${creds.externalAccountId}/insights`, {
      token: creds.accessToken,
      query: { metric: "reach", period: "day", since: String(Math.floor(since.getTime() / 1000)), until: String(Math.floor(until.getTime() / 1000)) },
    }).catch(() => ({ data: [] }));
    const reach = insights.data.find((d) => d.name === "reach")?.values ?? [];
    const days = reach.length ? reach : [{ value: 0, end_time: until.toISOString() }];
    return days.map((d, i) => ({ date: new Date(d.end_time), followers: i === days.length - 1 ? profile.followers_count : profile.followers_count, reach: d.value, raw: d }));
  },
};

/**
 * Facebook Pages — same interface; publishing goes to graph.facebook.com/{page-id}/photos|videos with a Page token.
 * Registered as "not configured" until the Facebook flow is enabled, so the UI shows it as "coming soon".
 */
export const facebookProvider: SocialProvider = {
  platform: "FACEBOOK",
  isConfigured: () => process.env.FACEBOOK_PAGES_ENABLED === "true" && Boolean(process.env.META_APP_ID),
  getAuthUrl() {
    throw new AppError("SOCIAL_NOT_CONNECTED", "Facebook Pages connection is not enabled yet");
  },
  async exchangeCode() {
    throw new AppError("SOCIAL_NOT_CONNECTED", "Facebook Pages connection is not enabled yet");
  },
  async refreshToken(c) {
    return { accessToken: c.accessToken };
  },
  async publish() {
    throw new AppError("PUBLISH_FAILED", "Facebook publishing is not enabled yet", { retryable: false });
  },
  async getMediaMetrics() {
    return {};
  },
  async getAccountMetrics() {
    return [];
  },
};
