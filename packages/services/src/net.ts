import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { type IncomingMessage, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { AppError } from "@marketmind/core";

/**
 * Fetch a URL a *user* typed (their website, a logo on it). Unlike vendor output, the host is untrusted:
 * every hop must be public http(s) that resolves only to public addresses (no localhost, private ranges,
 * link-local / cloud metadata, ULA), redirects are followed by hand and re-checked, and size + time are capped.
 */
const PRIVATE_V4 = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12],
  [0xc0000000, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xe0000000, 4], [0xf0000000, 4],
] as const;

function v4ToInt(ip: string) {
  return ip.split(".").reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
}

export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const n = v4ToInt(ip);
    return !PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPublicAddress(v6.slice(7));
  return !(v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff") || v6.startsWith("2001:db8"));
}

function parsePublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AppError("VALIDATION", "Invalid URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new AppError("VALIDATION", "Only http(s) URLs");
  if (u.username || u.password) throw new AppError("VALIDATION", "URL credentials are not allowed");
  if (u.port && u.port !== "80" && u.port !== "443") throw new AppError("VALIDATION", "Non-standard port");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new AppError("VALIDATION", "URL does not point to a public website");
  return u;
}

/**
 * DNS lookup used *by the socket itself*: the address that is checked is the address that is connected to,
 * so a hostname can't pass the check and then re-resolve to 127.0.0.1 / 169.254.169.254 (DNS rebinding).
 */
const publicLookup: LookupFunction = (hostname, options, cb) => {
  dnsLookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "", 4);
    const list = addrs as LookupAddress[];
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
      return cb(Object.assign(new Error("Non-public address"), { code: "ENOTPUBLIC" }), "", 4);
    }
    if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    cb(null, list[0]!.address, list[0]!.family);
  });
};

function getOnce(u: URL, accept: string, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, {
      method: "GET",
      lookup: publicLookup,
      signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; MarketMindBot/1.0; +brand setup)", accept, "accept-encoding": "identity" },
    }, resolve);
    req.on("error", (e) => reject((e as { code?: string }).code === "ENOTPUBLIC" ? new AppError("VALIDATION", "URL does not point to a public website") : e));
    req.end();
  });
}

export async function fetchPublic(raw: string, opts: { maxBytes: number; timeoutMs?: number; accept?: string }): Promise<{ url: string; bytes: Uint8Array; mime: string }> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
  let url = raw;
  for (let hop = 0; hop < 5; hop++) {
    const u = parsePublicUrl(url);
    const res = await getOnce(u, opts.accept ?? "*/*", signal);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, u).toString();
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new AppError("NOT_FOUND", `Fetch failed (${status})`);
    }
    if (Number(res.headers["content-length"] ?? 0) > opts.maxBytes) {
      res.destroy();
      throw new AppError("UPLOAD_REJECTED", "Remote file too large");
    }
    // Stream with a hard cap so a lying/absent content-length can't exhaust memory.
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res as AsyncIterable<Buffer>) {
      size += chunk.byteLength;
      if (size > opts.maxBytes) {
        res.destroy();
        throw new AppError("UPLOAD_REJECTED", "Remote file too large");
      }
      chunks.push(chunk);
    }
    const mime = String(res.headers["content-type"] ?? "application/octet-stream").split(";")[0]!.trim().toLowerCase();
    return { url: u.toString(), bytes: new Uint8Array(Buffer.concat(chunks)), mime };
  }
  throw new AppError("NOT_FOUND", "Too many redirects");
}
