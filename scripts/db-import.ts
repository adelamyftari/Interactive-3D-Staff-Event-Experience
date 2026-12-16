/**
 * Imports this computer's private data into the database:
 * - the participant rules (data/participant-rules.json),
 * - the guest workbook in data/ (all dates, after the rules: exclusions and renames),
 * - the results confirmed here (data/state.json: winners, people removed by hand, the lists),
 *   once, and only into a database that has no draw history of its own.
 *
 * Safe to run again: what is already there is left as it is. Prints counts, never names.
 *
 * Usage: npm run db:import              (saves)
 *        npm run db:import -- --dry-run  (shows what would happen, saves nothing)
 *        npm run db:import -- --without-results  (rules and workbook only)
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../src/lib/server/data-dir.ts";
import { LATEST_MIGRATION, migrationVersion, withClient } from "../src/lib/server/db.ts";
import { readRulesFile } from "../src/lib/server/participant-rules.ts";
import { DryRun, importLocalData, type LocalImportReport } from "../src/lib/server/state.ts";
import { EXPECTED_COUNTS, loadWorkbook, NO_WORKBOOK } from "../src/lib/server/workbook.ts";
import { requireDatabase } from "./db-env.ts";

const apply = !process.argv.includes("--dry-run");
const withResults = !process.argv.includes("--without-results");

requireDatabase();
try {
  const version = await withClient(migrationVersion);
  if (version < LATEST_MIGRATION) {
    console.error("The database tables are not set up (or not up to date). Run npm run db:migrate first.");
    process.exit(1);
  }

  const rules = readRulesFile();
  console.log(rules ? "Participant rules: data/participant-rules.json" : "Participant rules: none (no data/participant-rules.json)");
  const workbook = await loadWorkbook();
  if (workbook.id === NO_WORKBOOK.id) {
    console.error(`No .xlsx workbook found in ${DATA_DIR}.`);
    process.exit(1);
  }
  console.log(`Workbook: ${workbook.fileName}`);
  const stateFile = path.join(DATA_DIR, "state.json");
  const localState = withResults && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null;
  console.log(localState ? "Results on this computer: data/state.json" : "Results on this computer: not imported");

  let report: LocalImportReport;
  try {
    report = await importLocalData({ workbook, rules, localState, apply });
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
    report = error.report;
  }

  console.log("");
  console.log(apply ? "Import" : "Dry run (nothing saved)");
  console.log(`  rules: ${report.rules}, workbook: ${report.workbook}, results: ${report.results}`);
  console.log(`  ${report.changed ? (apply ? "saved" : "would save") : "no changes needed"} (revision ${report.revision})`);
  for (const row of report.dates) {
    const expected = EXPECTED_COUNTS[row.date];
    const check = expected === undefined || expected === row.registered ? "" : `  (expected ${expected} registered)`;
    console.log(`  ${row.date}: ${row.registered} registered, ${row.inDraw} in the draw, ${row.winners} winners, ${row.removedByHand} removed by hand${check}`);
  }
  if (report.results === "database-has-results") {
    console.log("\nThe database already has draw results of its own, so data/state.json was not imported again.");
    console.log("To merge it anyway, use Guest list → Data and backup → Import a backup on the page.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
