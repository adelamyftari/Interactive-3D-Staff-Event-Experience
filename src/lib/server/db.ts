import { Client } from "@neondatabase/serverless";
import { databaseUrl } from "./data-dir.ts";
import { UserError } from "./errors.ts";

/**
 * Postgres (Neon) access for the party data.
 *
 * One connection per request, closed before the request ends: serverless functions cannot keep
 * connections between requests. Node 24 has WebSocket built in, which the Neon driver uses.
 *
 * Every change runs in one transaction that first locks the single app_state row, so draws and
 * list changes are applied one after another even across many server instances.
 */

export type Row = Record<string, unknown>;
export type Query = (text: string, params?: unknown[]) => Promise<Row[]>;

/** Tables live in their own schema (lucky_staff); tests use a separate, throwaway schema. */
export function dbSchema(): string {
  const schema = process.env.DATABASE_SCHEMA?.trim() || "lucky_staff";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error("DATABASE_SCHEMA must be a lower-case name (letters, digits, _).");
  return schema;
}

/** A table name, quoted and in the app's schema. */
export const table = (name: string) => `"${dbSchema()}"."${name}"`;

const code = (error: unknown) => (error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "");

/** Database errors the page can explain; anything else is logged on the server only. */
function explain(error: unknown): unknown {
  if (error instanceof UserError) return error;
  const sqlState = code(error);
  if (sqlState === "42P01" || sqlState === "3F000") return new UserError("The database is not set up yet: run npm run db:migrate.", 503);
  if (sqlState === "55P03" || sqlState === "57014") return new UserError("The database is busy. Please try again.", 503);
  if (sqlState === "23505") return new UserError("This change would record the same person or draw twice, so it was not saved.", 409);
  if (sqlState === "28P01" || sqlState === "28000") return new UserError("The database refused the connection: check DATABASE_URL.", 503);
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|WebSocket|getaddrinfo/i.test(String((error as Error)?.message ?? ""))) {
    return new UserError("The database could not be reached. Please try again.", 503);
  }
  return error;
}

export async function withClient<T>(task: (query: Query) => Promise<T>): Promise<T> {
  const connectionString = databaseUrl();
  if (!connectionString) throw new UserError("DATABASE_URL is not set.", 503);
  const client = new Client({ connectionString });
  try {
    await client.connect();
  } catch (error) {
    throw explain(error);
  }
  try {
    return await task(async (text, params) => (await client.query(text, params as unknown[])).rows as Row[]);
  } catch (error) {
    throw explain(error);
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Runs the task in one transaction: everything is saved, or nothing is. */
export function withTransaction<T>(task: (query: Query) => Promise<T>): Promise<T> {
  return withClient(async (query) => {
    await query("BEGIN");
    try {
      await query("SET LOCAL lock_timeout = '15s'");
      await query("SET LOCAL statement_timeout = '30s'");
      const result = await task(query);
      await query("COMMIT");
      return result;
    } catch (error) {
      await query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
}

/* ---------------------------------------------------------------- migrations */

/**
 * Each migration only adds (IF NOT EXISTS): none drops or rewrites a table, so running them again,
 * or on a database that already holds results, changes nothing that exists.
 */
const MIGRATIONS: { version: number; name: string; statements: (s: string) => string[] }[] = [
  {
    version: 1,
    name: "party data: dates, participants, draw pool, hand removals, winners, backups, settings",
    statements: (s) => [
      `CREATE TABLE IF NOT EXISTS "${s}".app_state (
        id smallint PRIMARY KEY CHECK (id = 1),
        revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
        source_id text NOT NULL DEFAULT '',
        source_origin text CHECK (source_origin IN ('import', 'upload')),
        source_file_name text NOT NULL DEFAULT '',
        source_loaded_at bigint NOT NULL DEFAULT 0,
        source_duplicates_removed integer NOT NULL DEFAULT 0,
        source_dates text[] NOT NULL DEFAULT '{}',
        updated_at bigint NOT NULL DEFAULT 0
      )`,
      `INSERT INTO "${s}".app_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS "${s}".event_dates (
        event_date text PRIMARY KEY CHECK (event_date ~ '^[0-9]{2}\\.[0-9]{2}\\.[0-9]{4}$'),
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
      /* Who is registered for each date (the imported or uploaded workbook, after the participant rules). */
      `CREATE TABLE IF NOT EXISTS "${s}".participants (
        event_date text NOT NULL REFERENCES "${s}".event_dates (event_date),
        name_key text NOT NULL CHECK (name_key <> ''),
        name text NOT NULL CHECK (name <> ''),
        department text NOT NULL DEFAULT '',
        casino text NOT NULL DEFAULT '',
        position integer NOT NULL CHECK (position >= 0),
        PRIMARY KEY (event_date, name_key),
        UNIQUE (event_date, position)
      )`,
      /* Who can be drawn now, in list order: registered people minus winners, hand removals and exclusions, plus guests added by hand. */
      `CREATE TABLE IF NOT EXISTS "${s}".draw_pool (
        event_date text NOT NULL REFERENCES "${s}".event_dates (event_date),
        name_key text NOT NULL CHECK (name_key <> ''),
        name text NOT NULL CHECK (name <> ''),
        department text NOT NULL DEFAULT '',
        casino text NOT NULL DEFAULT '',
        position integer NOT NULL CHECK (position >= 0),
        PRIMARY KEY (event_date, name_key),
        UNIQUE (event_date, position)
      )`,
      `CREATE TABLE IF NOT EXISTS "${s}".removed_participants (
        event_date text NOT NULL REFERENCES "${s}".event_dates (event_date),
        name_key text NOT NULL CHECK (name_key <> ''),
        removed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (event_date, name_key)
      )`,
      /* Every draw ever made. Clearing a date's winners marks them cleared; rows are never deleted. */
      `CREATE TABLE IF NOT EXISTS "${s}".winners (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        request_id text NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9_-]{8,64}$'),
        event_date text NOT NULL REFERENCES "${s}".event_dates (event_date),
        name_key text NOT NULL CHECK (name_key <> ''),
        name text NOT NULL,
        department text NOT NULL DEFAULT '',
        casino text NOT NULL DEFAULT '',
        drawn_at bigint NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT now(),
        cleared_at timestamptz
      )`,
      /* Nobody can be a current winner twice on one date. */
      `CREATE UNIQUE INDEX IF NOT EXISTS winners_one_current_win_per_person ON "${s}".winners (event_date, name_key) WHERE cleared_at IS NULL`,
      `CREATE INDEX IF NOT EXISTS winners_current_by_date ON "${s}".winners (event_date, drawn_at) WHERE cleared_at IS NULL`,
      `CREATE TABLE IF NOT EXISTS "${s}".state_backups (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        created_at timestamptz NOT NULL DEFAULT now(),
        revision bigint NOT NULL,
        reason text NOT NULL,
        state jsonb NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS "${s}".app_settings (
        key text PRIMARY KEY,
        value jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      /* Wrong-password counts per visitor, stored as a keyed hash of the address, never the address itself. */
      `CREATE TABLE IF NOT EXISTS "${s}".login_attempts (
        client text PRIMARY KEY,
        failures integer NOT NULL,
        window_start timestamptz NOT NULL
      )`,
    ],
  },
];

export const LATEST_MIGRATION = MIGRATIONS.at(-1)!.version;

/** Brings the schema up to date. Safe to run any number of times, also while the app is in use. */
export function migrate(): Promise<{ schema: string; applied: number[]; current: number }> {
  const schema = dbSchema();
  return withTransaction(async (query) => {
    /* Two migrations started at once wait for each other. */
    await query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lucky-staff-migrate:${schema}`]);
    await query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await query(`CREATE TABLE IF NOT EXISTS "${schema}".schema_migrations (
      version integer PRIMARY KEY,
      name text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const done = new Set((await query(`SELECT version FROM "${schema}".schema_migrations`)).map((row) => Number(row.version)));
    const applied: number[] = [];
    for (const migration of MIGRATIONS) {
      if (done.has(migration.version)) continue;
      for (const statement of migration.statements(schema)) await query(statement);
      await query(`INSERT INTO "${schema}".schema_migrations (version, name) VALUES ($1, $2)`, [migration.version, migration.name]);
      applied.push(migration.version);
    }
    return { schema, applied, current: Math.max(0, ...done, ...applied) };
  });
}

/** The applied migration version, or 0 when the schema is not there yet. */
export async function migrationVersion(query: Query): Promise<number> {
  const exists = await query("SELECT to_regclass($1) AS name", [`"${dbSchema()}".schema_migrations`]);
  if (!exists[0]?.name) return 0;
  const rows = await query(`SELECT coalesce(max(version), 0) AS version FROM ${table("schema_migrations")}`);
  return Number(rows[0]?.version ?? 0);
}
