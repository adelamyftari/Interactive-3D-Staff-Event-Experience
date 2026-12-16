import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { DataValidation, Lists } from "../../types/guests";
import { DATA_DIR } from "./data-dir.ts";
import { parseWorkbook } from "./parse-workbook.ts";
import { currentRules } from "./participant-rules.ts";

export { DATA_DIR };

/**
 * Guests registered per date in the organisers' workbook. A different count means the workbook
 * changed: the guest list panel says so, and `npm run check-data` fails until this is updated.
 */
export const EXPECTED_COUNTS: Record<string, number> = {
  "16.12.2026": 185,
  "17.12.2026": 203,
  "18.12.2026": 59,
};

export interface SourceWorkbook {
  /** Same fingerprint as the previous version's page id, so its saved state can be matched. */
  id: string;
  fileName: string;
  lists: Lists;
  duplicatesRemoved: number;
  validation: DataValidation;
}

export const listsId = (lists: Lists): string =>
  createHash("sha256").update(JSON.stringify(lists)).digest("hex").slice(0, 16);

export function validate(lists: Lists, duplicatesRemoved: number): DataValidation {
  const dates = [...new Set([...Object.keys(EXPECTED_COUNTS), ...Object.keys(lists)])].sort();
  const rows = dates.map((date) => ({ date, expected: EXPECTED_COUNTS[date] ?? null, actual: lists[date]?.length ?? 0 }));
  return { ok: rows.every((row) => row.expected === row.actual), dates: rows, duplicatesRemoved };
}

async function findWorkbook(): Promise<string> {
  let files: string[];
  try {
    files = await readdir(DATA_DIR);
  } catch {
    throw new Error(`The data folder is missing. Put the guest list workbook in ${DATA_DIR}.`);
  }
  const workbooks = files.filter((file) => /\.xlsx$/i.test(file) && !file.startsWith("~$"));
  if (workbooks.length !== 1) {
    throw new Error(workbooks.length ? "The data folder must hold exactly one .xlsx workbook." : `No .xlsx workbook found in ${DATA_DIR}.`);
  }
  return path.join(DATA_DIR, workbooks[0]);
}

type Cache = { key: string; workbook: SourceWorkbook };
const cache = globalThis as typeof globalThis & { __luckyWorkbook?: Cache };

/** Reads the workbook in the data folder, again only when the file changes. It is never written. */
export async function loadWorkbook(): Promise<SourceWorkbook> {
  const file = await findWorkbook();
  const { mtimeMs, size } = await stat(file);
  /* The participant rules shape the lists too: a change to either file reads the workbook again. */
  const key = `${file}:${mtimeMs}:${size}:${currentRules().version}`;
  if (cache.__luckyWorkbook?.key === key) return cache.__luckyWorkbook.workbook;

  const { lists, duplicates } = await parseWorkbook(await readFile(file));
  const workbook: SourceWorkbook = {
    id: listsId(lists),
    fileName: path.basename(file),
    lists,
    duplicatesRemoved: duplicates.length,
    validation: validate(lists, duplicates.length),
  };
  cache.__luckyWorkbook = { key, workbook };
  return workbook;
}
