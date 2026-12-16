/**
 * Checks that DATABASE_URL is loaded and the database is ready. Prints counts, never names or credentials.
 *
 * Usage: npm run db:check
 */
import { LATEST_MIGRATION, migrationVersion, table, withClient } from "../src/lib/server/db.ts";
import { requireDatabase } from "./db-env.ts";

requireDatabase();
try {
  await withClient(async (query) => {
    const [server] = await query("SELECT current_setting('server_version_num')::int / 10000 AS major");
    console.log(`Connected: PostgreSQL ${server.major}`);
    const version = await migrationVersion(query);
    console.log(`Tables: ${version === 0 ? "not created yet (run npm run db:migrate)" : `schema version ${version}${version < LATEST_MIGRATION ? " (run npm run db:migrate)" : ", up to date"}`}`);
    if (!version) return;
    const [app] = await query(`SELECT revision, source_origin FROM ${table("app_state")} WHERE id = 1`);
    const rows = await query(`
      SELECT d.event_date,
        (SELECT count(*) FROM ${table("participants")} p WHERE p.event_date = d.event_date) AS registered,
        (SELECT count(*) FROM ${table("draw_pool")} p WHERE p.event_date = d.event_date) AS in_draw,
        (SELECT count(*) FROM ${table("winners")} w WHERE w.event_date = d.event_date AND w.cleared_at IS NULL) AS winners,
        (SELECT count(*) FROM ${table("winners")} w WHERE w.event_date = d.event_date AND w.cleared_at IS NOT NULL) AS cleared,
        (SELECT count(*) FROM ${table("removed_participants")} r WHERE r.event_date = d.event_date) AS removed
      FROM ${table("event_dates")} d ORDER BY substring(d.event_date, 7, 4), substring(d.event_date, 4, 2), substring(d.event_date, 1, 2)`);
    const [rules] = await query(`SELECT count(*) AS n FROM ${table("app_settings")} WHERE key = 'participant_rules'`);
    console.log(`Guest list: ${app?.source_origin ? `${app.source_origin === "import" ? "imported" : "uploaded"}, revision ${app.revision}` : "none yet (run npm run db:import)"}`);
    console.log(`Participant rules: ${Number(rules.n) ? "stored" : "none"}`);
    for (const row of rows) {
      console.log(`  ${row.event_date}: ${row.registered} registered, ${row.in_draw} in the draw, ${row.winners} winners (${row.cleared} cleared earlier), ${row.removed} removed by hand`);
    }
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
