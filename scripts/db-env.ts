/**
 * Shared by the database scripts: says whether DATABASE_URL was loaded and from where, without
 * ever printing it (or any part of it that would let someone connect).
 */
import { existsSync, readFileSync } from "node:fs";
import { databaseUrl, storageKind } from "../src/lib/server/data-dir.ts";
import { dbSchema } from "../src/lib/server/db.ts";

export function requireDatabase(): void {
  const url = databaseUrl();
  const inFile = existsSync(".env.local") && /^\s*(export\s+)?(DATABASE_URL|POSTGRES_URL)\s*=/m.test(readFileSync(".env.local", "utf8"));
  if (!url) {
    console.error(
      inFile
        ? "DATABASE_URL is in .env.local but empty. Paste the Neon connection string there and save the file."
        : "DATABASE_URL is not set. Put it in .env.local (git-ignored) or in the environment, e.g. with: vercel env pull .env.local",
    );
    process.exit(1);
  }
  let host = "";
  try {
    const parsed = new URL(url);
    if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new Error();
    host = parsed.hostname;
  } catch {
    console.error("DATABASE_URL is set but is not a postgres:// connection string.");
    process.exit(1);
  }
  if (storageKind() !== "database") {
    console.error("LUCKY_STORAGE=file is set: the database scripts need the database.");
    process.exit(1);
  }
  const provider = host.endsWith(".neon.tech") ? "Neon" : "Postgres";
  console.log(`DATABASE_URL: loaded (${inFile ? ".env.local or environment" : "environment"}), ${provider}${host.includes("-pooler") ? ", pooled connection" : ""}`);
  console.log(`Schema: ${dbSchema()}`);
}
