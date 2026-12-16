import path from "node:path";

/**
 * The private data folder: the guest list workbook, the participant rules, the saved draw state
 * and its backups. It is never part of the source code or the build:
 * - on this computer: `data/` in the project (git-ignored);
 * - on Railway: the persistent volume (Railway sets RAILWAY_VOLUME_MOUNT_PATH when one is attached);
 * - LUCKY_DATA_DIR overrides both (tests point it at invented data).
 */
/* Read at run time only: the bundler must not trace or copy this folder into the build. */
export const DATA_DIR = path.resolve(
  /*turbopackIgnore: true*/ process.env.LUCKY_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data"),
);

export const onRailway = () => Boolean(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT);

/**
 * On Railway the container's own disk is wiped at every deploy: without a volume, winners and
 * list changes would silently disappear. The data endpoints refuse to work until one is attached.
 */
export function storageProblem(): string | null {
  if (!onRailway() || process.env.LUCKY_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH) return null;
  return "Persistent storage is missing: attach a Railway volume to this service (mount path /data) and redeploy.";
}
