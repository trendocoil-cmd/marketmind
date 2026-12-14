import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "prisma/config";

// The single .env lives at the repo root.
config({ path: resolve(import.meta.dirname, "../../.env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  // Migrations need a direct/session connection (Supabase: port 5432); the app itself uses the
  // pooled DATABASE_URL (Supabase transaction pooler: port 6543). Falls back to DATABASE_URL locally.
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || "" },
});
