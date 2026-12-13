/**
 * Object storage contract. Implementations: local disk (dev) and S3-compatible (Cloudflare R2 / AWS S3).
 * Keys are always namespaced per business: businesses/{businessId}/{folder}/{file}
 */

export type StorageFolder = "uploads" | "brand" | "generated" | "published" | "thumbnails" | "reports";

export interface PutObjectArgs {
  key: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
}

export interface PresignedUpload {
  url: string;
  method: "PUT" | "POST";
  headers?: Record<string, string>;
  fields?: Record<string, string>;
  key: string;
  expiresAt: Date;
}

export interface StorageProvider {
  key: string;
  put(args: PutObjectArgs): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
  /** Short-lived signed GET URL (private bucket — nothing is public by default). */
  signedUrl(key: string, expiresInSec?: number): Promise<string>;
  /** Direct browser → storage upload, so large videos never pass through our API servers. */
  presignUpload(key: string, contentType: string, maxBytes: number, expiresInSec?: number): Promise<PresignedUpload>;
}

export function businessKey(businessId: string, folder: StorageFolder, fileName: string): string {
  if (!/^[a-z0-9]+$/i.test(businessId)) throw new Error("Invalid businessId for storage key");
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  return `businesses/${businessId}/${folder}/${safe}`;
}
