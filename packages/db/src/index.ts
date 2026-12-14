import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { SUPABASE_ROOT_CA } from "./supabase-ca";

export * from "../generated/prisma/client";

const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // DATABASE_POOL_MAX=1 for single-connection dev databases (e.g. `prisma dev`).
  const max = Number(process.env.DATABASE_POOL_MAX) || undefined;
  const adapter = new PrismaPg({ ...connectionOptions(connectionString), ...(max ? { max } : {}) });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/**
 * TLS: hosted databases are verified against a pinned CA, never with certificate checks turned off.
 * Supabase signs with its own root CA (not in Node's trust store), so it is bundled here; any other
 * host can supply one via DATABASE_CA_CERT (PEM). The sslmode query param is dropped because pg would
 * otherwise let it override the explicit ssl options.
 */
function connectionOptions(connectionString: string) {
  const url = new URL(connectionString);
  const host = url.hostname;
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n") || (/\.supabase\.(com|co)$/.test(host) ? SUPABASE_ROOT_CA : undefined);
  if (!ca) return { connectionString };
  url.searchParams.delete("sslmode");
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true, servername: host } };
}

/** Lazily-created singleton (survives hot reload in dev). */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    globalForPrisma.__prisma ??= createClient();
    return Reflect.get(globalForPrisma.__prisma, prop);
  },
});
