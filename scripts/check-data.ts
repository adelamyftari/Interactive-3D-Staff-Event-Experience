/**
 * Checks the private workbook: it can be read, and the number of guests per date matches
 * EXPECTED_COUNTS. Prints only counts, never names.
 *
 * Usage: npm run check-data
 */
import { DATA_DIR, loadWorkbook, NO_WORKBOOK } from "../src/lib/server/workbook.ts";

try {
  const workbook = await loadWorkbook();
  if (workbook.id === NO_WORKBOOK.id) {
    console.error(`No .xlsx workbook found in ${DATA_DIR}.`);
    process.exit(1);
  }
  const { fileName, validation } = workbook;
  console.log(`Workbook: ${fileName}`);
  for (const { date, expected, actual } of validation.dates) {
    const mark = expected === actual ? "ok" : `expected ${expected ?? "no list"}`;
    console.log(`  ${date}: ${actual} guests (${mark})`);
  }
  console.log(`  Duplicates removed: ${validation.duplicatesRemoved}`);
  if (!validation.ok) {
    console.error("The counts differ. If the workbook changed on purpose, update EXPECTED_COUNTS in src/lib/server/workbook.ts.");
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
