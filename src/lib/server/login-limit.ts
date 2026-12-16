import { createHmac } from "node:crypto";
import { storageKind } from "./data-dir.ts";
import { table, withClient } from "./db.ts";

/**
 * Slows down password guessing: after MAX_FAILURES wrong passwords from one address within
 * WINDOW_MINUTES, that address must wait. With a database the count is shared by every server
 * instance (Vercel runs many); otherwise it is kept in this process.
 * The address is stored only as a keyed hash, never as it is.
 */

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 10;
const memory = new Map<string, { count: number; since: number }>();

const keyOf = (client: string, secret: string) => createHmac("sha256", secret).update(`login:${client}`).digest("base64url");

/** Seconds to wait before trying again, or 0. */
export async function waitSeconds(client: string, secret: string, now = Date.now()): Promise<number> {
  const key = keyOf(client, secret);
  let entry: { count: number; since: number } | undefined;
  if (storageKind() === "database") {
    const [row] = await withClient((query) => query(`SELECT failures, (extract(epoch FROM window_start) * 1000)::bigint AS since FROM ${table("login_attempts")} WHERE client = $1`, [key]));
    entry = row ? { count: Number(row.failures), since: Number(row.since) } : undefined;
  } else {
    entry = memory.get(key);
  }
  const end = (entry?.since ?? 0) + WINDOW_MINUTES * 60_000;
  return entry && entry.count >= MAX_FAILURES && end > now ? Math.ceil((end - now) / 1000) : 0;
}

export async function recordFailure(client: string, secret: string, now = Date.now()): Promise<void> {
  const key = keyOf(client, secret);
  if (storageKind() === "database") {
    await withClient((query) =>
      query(
        `INSERT INTO ${table("login_attempts")} AS a (client, failures, window_start) VALUES ($1, 1, now())
         ON CONFLICT (client) DO UPDATE SET
           failures = CASE WHEN a.window_start < now() - make_interval(mins => $2) THEN 1 ELSE a.failures + 1 END,
           window_start = CASE WHEN a.window_start < now() - make_interval(mins => $2) THEN now() ELSE a.window_start END`,
        [key, WINDOW_MINUTES],
      ),
    );
    return;
  }
  const entry = memory.get(key);
  if (!entry || now - entry.since > WINDOW_MINUTES * 60_000) memory.set(key, { count: 1, since: now });
  else entry.count += 1;
  if (memory.size > 5000) memory.clear();
}

export async function clearFailures(client: string, secret: string): Promise<void> {
  const key = keyOf(client, secret);
  if (storageKind() === "database") {
    /* Old entries go too, so the table never grows. */
    await withClient((query) => query(`DELETE FROM ${table("login_attempts")} WHERE client = $1 OR window_start < now() - interval '1 day'`, [key]));
    return;
  }
  memory.delete(key);
}
