import type { Guest, Lists, WinnersByDate } from "../../types/guests";
import { nameKey, sortDates } from "../guests.ts";
import { table, withTransaction, type Query, type Row } from "./db.ts";
import { UserError } from "./errors.ts";
import { installRules } from "./participant-rules.ts";
import type { Session, StoredState } from "./state.ts";
import { NO_WORKBOOK } from "./workbook.ts";

/**
 * The party state in Postgres. Each request reads it under a lock on the single app_state row,
 * runs the same rules as on this computer, and writes back only what changed, in one transaction.
 *
 * Tables (see db.ts): participants (registered per date), draw_pool (who can be drawn now),
 * removed_participants (taken off by hand), winners (every draw; clearing marks them cleared and
 * never deletes them), state_backups, app_settings (participant rules, import records).
 */

const KEPT_BACKUPS = 200;

export function databaseTransaction<T>(task: (session: Session) => Promise<T>): Promise<T> {
  return withTransaction((query) => task(new DatabaseSession(query)));
}

/** JSON with sorted keys, so values read back from jsonb compare equal to what was written. */
export const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item,
  );

const guestOf = (row: Row): Guest => ({ name: String(row.name), department: String(row.department ?? ""), casino: String(row.casino ?? "") });
const sameGuests = (a: Guest[] = [], b: Guest[] = []) =>
  a.length === b.length && a.every((guest, i) => guest.name === b[i].name && (guest.department ?? "") === (b[i].department ?? "") && (guest.casino ?? "") === (b[i].casino ?? ""));

const EMPTY: StoredState = {
  format: "lucky-staff-next/state",
  version: 1,
  sourceId: "",
  uploadedSource: null,
  lists: {},
  winners: {},
  removed: {},
  removeWinner: true,
  revision: 0,
  updatedAt: 0,
};

class DatabaseSession implements Session {
  readonly where = "the database";
  readonly restoreHint = "Restore it from the state_backups table.";
  /** The state as it is in the database now: writes compare against it. */
  private stored: StoredState = EMPTY;
  private readonly query: Query;

  constructor(query: Query) {
    this.query = query;
  }

  async workbook() {
    /* No data folder: the registered lists are the participants table. */
    return NO_WORKBOOK;
  }

  async read(): Promise<StoredState | null> {
    const q = this.query;
    const [app] = await q(`SELECT * FROM ${table("app_state")} WHERE id = 1 FOR UPDATE`);
    if (!app) throw new UserError("The database is not set up yet: run npm run db:migrate.", 503);

    const [rules] = await q(`SELECT value FROM ${table("app_settings")} WHERE key = 'participant_rules'`);
    installRules(rules?.value ?? null);

    const group = (rows: Row[]) => {
      const lists: Lists = {};
      for (const row of rows) (lists[String(row.event_date)] ??= []).push(guestOf(row));
      return lists;
    };
    const source = group(await q(`SELECT event_date, name, department, casino FROM ${table("participants")} ORDER BY event_date, position`));
    const pool = group(await q(`SELECT event_date, name, department, casino FROM ${table("draw_pool")} ORDER BY event_date, position`));
    const removed: Record<string, string[]> = {};
    for (const row of await q(`SELECT event_date, name_key FROM ${table("removed_participants")} ORDER BY event_date, removed_at, name_key`)) {
      (removed[String(row.event_date)] ??= []).push(String(row.name_key));
    }
    const winners: WinnersByDate = {};
    for (const row of await q(
      `SELECT request_id, event_date, name, department, casino, drawn_at FROM ${table("winners")} WHERE cleared_at IS NULL ORDER BY event_date, drawn_at, id`,
    )) {
      (winners[String(row.event_date)] ??= []).push({ ...guestOf(row), at: Number(row.drawn_at), id: String(row.request_id) });
    }

    const sourceDates = Array.isArray(app.source_dates) ? app.source_dates.map(String) : [];
    const hasSource = typeof app.source_origin === "string";
    const revision = Number(app.revision);
    if (revision === 0 && !hasSource && !Object.keys(pool).length && !Object.keys(winners).length) {
      this.stored = EMPTY;
      return null;
    }

    const sourceLists: Lists = Object.fromEntries(sortDates(new Set([...sourceDates, ...Object.keys(source)])).map((date) => [date, source[date] ?? []]));
    const state: StoredState = {
      format: "lucky-staff-next/state",
      version: 1,
      sourceId: String(app.source_id ?? ""),
      uploadedSource: hasSource
        ? {
            fileName: String(app.source_file_name ?? ""),
            loadedAt: Number(app.source_loaded_at ?? 0),
            lists: sourceLists,
            origin: app.source_origin === "import" ? "import" : "upload",
            duplicatesRemoved: Number(app.source_duplicates_removed ?? 0),
          }
        : null,
      lists: Object.fromEntries(sortDates(new Set([...Object.keys(sourceLists), ...Object.keys(pool)])).map((date) => [date, pool[date] ?? []])),
      winners,
      removed,
      removeWinner: true,
      revision,
      updatedAt: Number(app.updated_at ?? 0),
    };
    this.stored = structuredClone(state);
    return state;
  }

  async write(next: StoredState): Promise<void> {
    const q = this.query;
    const before = this.stored;
    const source = next.uploadedSource?.lists ?? {};

    const dates = sortDates(new Set([...Object.keys(source), ...Object.keys(next.lists), ...Object.keys(next.winners), ...Object.keys(next.removed)]));
    if (dates.length) await q(`INSERT INTO ${table("event_dates")} (event_date) SELECT unnest($1::text[]) ON CONFLICT (event_date) DO NOTHING`, [dates]);

    /* A date's list is written again only when it changed. */
    const rewrite = async (name: "participants" | "draw_pool", previous: Lists, now: Lists) => {
      for (const date of new Set([...Object.keys(previous), ...Object.keys(now)])) {
        const guests = now[date] ?? [];
        if (sameGuests(previous[date], guests)) continue;
        await q(`DELETE FROM ${table(name)} WHERE event_date = $1`, [date]);
        if (!guests.length) continue;
        await q(
          `INSERT INTO ${table(name)} (event_date, name_key, name, department, casino, position)
           SELECT $1, k, n, d, c, p FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::int[]) AS t(k, n, d, c, p)`,
          [date, guests.map((g) => nameKey(g.name)), guests.map((g) => g.name), guests.map((g) => g.department ?? ""), guests.map((g) => g.casino ?? ""), guests.map((_, i) => i)],
        );
      }
    };
    await rewrite("participants", before.uploadedSource?.lists ?? {}, source);
    await rewrite("draw_pool", before.lists, next.lists);

    for (const date of new Set([...Object.keys(before.removed), ...Object.keys(next.removed)])) {
      const was = new Set(before.removed[date] ?? []);
      const now = new Set(next.removed[date] ?? []);
      const gone = [...was].filter((key) => !now.has(key));
      const added = [...now].filter((key) => !was.has(key));
      if (gone.length) await q(`DELETE FROM ${table("removed_participants")} WHERE event_date = $1 AND name_key = ANY($2::text[])`, [date, gone]);
      if (added.length) {
        await q(`INSERT INTO ${table("removed_participants")} (event_date, name_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`, [date, added]);
      }
    }

    /* Winners: new draws are added; winners cleared from a date are marked cleared, never deleted. */
    const byId = (winners: WinnersByDate) =>
      new Map(Object.entries(winners).flatMap(([date, list]) => list.map((winner) => [winner.id, { ...winner, date }] as const)));
    const was = byId(before.winners);
    const now = byId(next.winners);
    const cleared = [...was.keys()].filter((id) => !now.has(id));
    if (cleared.length) await q(`UPDATE ${table("winners")} SET cleared_at = now() WHERE request_id = ANY($1::text[]) AND cleared_at IS NULL`, [cleared]);
    const added = [...now.values()].filter((winner) => !was.has(winner.id));
    if (added.length) {
      await q(
        `INSERT INTO ${table("winners")} (request_id, event_date, name_key, name, department, casino, drawn_at)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bigint[])
         ON CONFLICT (request_id) DO UPDATE SET cleared_at = NULL
           WHERE ${table("winners")}.event_date = EXCLUDED.event_date AND ${table("winners")}.name_key = EXCLUDED.name_key`,
        [
          added.map((w) => w.id),
          added.map((w) => w.date),
          added.map((w) => nameKey(w.name)),
          added.map((w) => w.name),
          added.map((w) => w.department ?? ""),
          added.map((w) => w.casino ?? ""),
          added.map((w) => Math.round(w.at)),
        ],
      );
    }

    const uploaded = next.uploadedSource;
    await q(
      `UPDATE ${table("app_state")} SET revision = $1, source_id = $2, source_origin = $3, source_file_name = $4,
         source_loaded_at = $5, source_duplicates_removed = $6, source_dates = $7, updated_at = $8 WHERE id = 1`,
      [
        next.revision,
        next.sourceId,
        uploaded ? (uploaded.origin ?? "upload") : null,
        uploaded?.fileName ?? "",
        Math.round(uploaded?.loadedAt ?? 0),
        uploaded?.duplicatesRemoved ?? 0,
        Object.keys(source),
        Math.round(next.updatedAt),
      ],
    );
    this.stored = structuredClone(next);
  }

  async backup(state: StoredState, reason: string): Promise<void> {
    await this.query(`INSERT INTO ${table("state_backups")} (revision, reason, state) VALUES ($1, $2, $3::jsonb)`, [state.revision, reason, JSON.stringify(state)]);
    await this.query(
      `DELETE FROM ${table("state_backups")} WHERE id < (SELECT id FROM ${table("state_backups")} ORDER BY id DESC OFFSET $1 LIMIT 1)`,
      [KEPT_BACKUPS - 1],
    );
  }

  async getSetting(key: string): Promise<unknown | null> {
    const [row] = await this.query(`SELECT value FROM ${table("app_settings")} WHERE key = $1`, [key]);
    return row ? row.value : null;
  }

  /** Saves a setting; says whether it changed. */
  async setSetting(key: string, value: unknown): Promise<boolean> {
    const current = await this.getSetting(key);
    if (current !== null && stableJson(current) === stableJson(value)) return false;
    await this.query(
      `INSERT INTO ${table("app_settings")} (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    );
    return true;
  }

  /** Whether any draw or hand removal was ever recorded (cleared winners included). */
  async hasHistory(): Promise<boolean> {
    const [row] = await this.query(
      `SELECT EXISTS (SELECT 1 FROM ${table("winners")}) OR EXISTS (SELECT 1 FROM ${table("removed_participants")}) AS any`,
    );
    return Boolean(row?.any);
  }
}
