import path from "node:path";

/**
 * Where the party's data lives.
 *
 * - Database (DATABASE_URL set, e.g. by Vercel's Neon integration): the guest lists, winners,
 *   participant rules and backups are kept in Postgres. Nothing is written to disk, which on Vercel
 *   is read-only (/var/task).
 * - Data folder (no DATABASE_URL): `data/` in the project on this computer (git-ignored), or a
 *   Railway volume (RAILWAY_VOLUME_MOUNT_PATH). LUCKY_DATA_DIR overrides both (tests).
 *
 * LUCKY_STORAGE=file or LUCKY_STORAGE=database forces one of the two.
 */

/* Read at run time only: the bundler must not trace or copy this folder into the build. */
export const DATA_DIR = path.resolve(
  /*turbopackIgnore: true*/ process.env.LUCKY_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data"),
);

export const onRailway = () => Boolean(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT);
export const onVercel = () => process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);
/** Reachable from the internet: never without a password, never on a disk that forgets. */
export const isHosted = () => onRailway() || onVercel();

/** The Postgres connection string. Never logged or sent to the page. */
export const databaseUrl = (): string => process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || "";

export function storageKind(): "database" | "file" {
  const forced = process.env.LUCKY_STORAGE?.trim().toLowerCase();
  if (forced === "file" || forced === "database") return forced;
  return databaseUrl() ? "database" : "file";
}

/** Why the data cannot be used safely here, or null when it can. */
export function storageProblem(): string | null {
  if (storageKind() === "database") return databaseUrl() ? null : "LUCKY_STORAGE is database, but DATABASE_URL is not set.";
  if (onVercel()) return "The database is not configured: connect the Neon database to this Vercel project (DATABASE_URL) and redeploy.";
  /* On Railway the container's own disk is wiped at every deploy: winners would silently disappear. */
  if (onRailway() && !process.env.LUCKY_DATA_DIR && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
    return "Persistent storage is missing: attach a Railway volume to this service (mount path /data) and redeploy.";
  }
  return null;
}
