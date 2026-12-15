/**
 * Generic social network contract. Instagram is the first implementation; Facebook Pages,
 * TikTok, LinkedIn and Pinterest implement the same interface later.
 */

export type Platform = "INSTAGRAM" | "FACEBOOK" | "TIKTOK" | "LINKEDIN" | "PINTEREST";

export interface OAuthStart {
  url: string;
  /** Opaque state the caller must store (cookie) and verify on callback — CSRF protection. */
  state: string;
  codeVerifier?: string;
}

export interface ConnectedAccount {
  externalAccountId: string;
  username?: string;
  displayName?: string;
  profileImageUrl?: string;
  pageId?: string;
  accessToken: string; // caller encrypts before storing
  refreshToken?: string;
  tokenExpiresAt?: Date;
  scopes: string[];
}

export interface SocialCredentials {
  externalAccountId: string;
  accessToken: string; // decrypted, in memory only
  pageId?: string | null;
}

export type PublishKind = "IMAGE" | "CAROUSEL" | "REEL" | "STORY_IMAGE" | "STORY_VIDEO";

export interface PublishRequest {
  kind: PublishKind;
  /** Publicly reachable (signed) URLs — Instagram fetches media itself. */
  mediaUrls: string[];
  caption?: string;
  coverUrl?: string;
  shareToFeed?: boolean;
}

export interface PublishResult {
  externalId: string;
  permalink?: string;
}

export interface MediaMetrics {
  views?: number;
  reach?: number;
  impressions?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  clicks?: number;
  raw?: unknown;
}

/** A post already on the account (for the audit of the owner's existing content). */
export interface RecentMedia {
  id: string;
  caption?: string;
  mediaType: string; // IMAGE | VIDEO | CAROUSEL_ALBUM
  productType?: string; // FEED | REELS | STORY
  timestamp: string;
  permalink?: string;
  likes?: number;
  comments?: number;
  /** The picture (image post, first album item) or a video's cover: used to learn the brand's look. */
  imageUrl?: string;
}

export interface AccountMetrics {
  date: Date;
  followers: number;
  reach?: number;
  impressions?: number;
  profileViews?: number;
  websiteClicks?: number;
  raw?: unknown;
}

export interface SocialProvider {
  platform: Platform;
  isConfigured(): boolean;
  getAuthUrl(redirectUri: string): OAuthStart;
  exchangeCode(code: string, redirectUri: string, codeVerifier?: string): Promise<ConnectedAccount[]>;
  /** Refresh / extend a long-lived token before it expires. */
  refreshToken(creds: SocialCredentials): Promise<{ accessToken: string; expiresAt?: Date }>;
  publish(creds: SocialCredentials, req: PublishRequest): Promise<PublishResult>;
  getMediaMetrics(creds: SocialCredentials, externalId: string): Promise<MediaMetrics>;
  getAccountMetrics(creds: SocialCredentials, since: Date, until: Date): Promise<AccountMetrics[]>;
  /** Latest posts on the account, newest first. */
  listRecentMedia?(creds: SocialCredentials, limit: number): Promise<RecentMedia[]>;
  revoke?(creds: SocialCredentials): Promise<void>;
}
