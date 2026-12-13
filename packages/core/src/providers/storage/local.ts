import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createHmac } from "node:crypto";
import type { StorageProvider } from "./types";

/**
 * Local-disk storage for development. Files live in ./.storage and are served through
 * /api/media/local/[...key] which verifies the HMAC signature + expiry (same semantics as S3 signed URLs).
 */
/** Monorepo root (dir holding package-lock.json) so web and worker share one store. */
function repoRoot() {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "package-lock.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return process.cwd();
}

const ROOT = resolve(process.env.LOCAL_STORAGE_DIR ?? join(repoRoot(), ".storage"));

function pathFor(key: string) {
  const p = resolve(ROOT, key);
  if (p !== ROOT && !p.startsWith(ROOT + "/")) throw new Error("Path traversal blocked");
  return p;
}

export function signLocal(key: string, expires: number): string {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "dev").update(`${key}:${expires}`).digest("base64url");
}

export const localStorage: StorageProvider = {
  key: "local",
  async put({ key, body }) {
    const p = pathFor(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  },
  async get(key) {
    return new Uint8Array(await readFile(pathFor(key)));
  },
  async delete(key) {
    await rm(pathFor(key), { force: true });
  },
  async deletePrefix(prefix) {
    await rm(pathFor(prefix), { recursive: true, force: true });
    return 1;
  },
  async signedUrl(key, expiresInSec = 3600) {
    const expires = Math.floor(Date.now() / 1000) + expiresInSec;
    const base = process.env.APP_URL ?? "http://localhost:3000";
    return `${base}/api/media/local/${key}?e=${expires}&s=${signLocal(key, expires)}`;
  },
  async presignUpload(key, contentType, _maxBytes, expiresInSec = 900) {
    const expires = Math.floor(Date.now() / 1000) + expiresInSec;
    const base = process.env.APP_URL ?? "http://localhost:3000";
    return {
      url: `${base}/api/media/local/${key}?e=${expires}&s=${signLocal(key, expires)}`,
      method: "PUT",
      headers: { "content-type": contentType },
      key,
      expiresAt: new Date(expires * 1000),
    };
  },
};
