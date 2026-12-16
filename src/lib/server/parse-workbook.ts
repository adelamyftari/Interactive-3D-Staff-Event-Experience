import ExcelJS from "exceljs";
import type { CellValue } from "exceljs";
import type { Guest, Lists } from "../../types/guests";
import { clean, nameKey, sortDates } from "../guests.ts";
import { applyRulesToLists } from "./participant-rules.ts";

/**
 * Reads the staff party workbook. The rules are the approved ones from the previous version:
 * each casino has its own sheet, a header row with "Name Surname", "Department" and one column
 * per party date, and a ✅ in a date column puts the person on that date's list. A person who
 * appears twice on the same date is kept once.
 */

const CASINOS: Record<string, string> = {
  ICT: "International Casino Tirana",
  ACT: "Arena Casino",
  GCT: "Grand Casino Tirana",
  GCD: "Grand Casino Durrës",
  Administration: "HQ",
};
const IGNORED_SHEETS = new Set(["total group employees"]);
const DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

export interface ParsedWorkbook {
  lists: Lists;
  duplicates: { name: string; date: string }[];
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The text a cell shows, whatever Excel stored: plain text, rich text, a formula result or a date. */
function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return `${pad(value.getUTCDate())}.${pad(value.getUTCMonth() + 1)}.${value.getUTCFullYear()}`;
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return cellText(value.result as CellValue);
    if ("text" in value) return String(value.text);
    if ("error" in value) return "";
  }
  return String(value);
}

function findHeader(rows: string[][]) {
  for (const [index, row] of rows.entries()) {
    const labels = row.map(clean);
    const name = labels.findIndex((label) => label.toLowerCase() === "name surname");
    if (name < 0) continue;
    const dates = labels.flatMap((label, column) => {
      const match = label.match(DATE);
      return match ? [{ column, date: `${match[1].padStart(2, "0")}.${match[2].padStart(2, "0")}.${match[3]}` }] : [];
    });
    const department = labels.findIndex((label) => label.toLowerCase() === "department");
    return { index, name, department, dates };
  }
  return null;
}

export async function parseWorkbook(data: ArrayBuffer | Buffer): Promise<ParsedWorkbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data as ArrayBuffer);
  } catch {
    throw new Error("This file could not be read as an Excel workbook (.xlsx).");
  }

  const byDate = new Map<string, Map<string, Guest>>();
  const duplicates: ParsedWorkbook["duplicates"] = [];

  for (const sheet of workbook.worksheets) {
    const sheetName = clean(sheet.name);
    if (IGNORED_SHEETS.has(sheetName.toLowerCase())) continue;
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as CellValue[];
      rows.push(Array.from({ length: values.length }, (_, column) => cellText(values[column])));
    });
    const header = findHeader(rows);
    if (!header) continue;
    const casino = CASINOS[sheetName] ?? sheetName;

    for (const row of rows.slice(header.index + 1)) {
      const name = clean(row[header.name]);
      if (!name) continue;
      const person: Guest = { name, department: header.department >= 0 ? clean(row[header.department]) : "", casino };
      for (const { column, date } of header.dates) {
        if (!clean(row[column]).includes("✅")) continue;
        if (!byDate.has(date)) byDate.set(date, new Map());
        const guests = byDate.get(date)!;
        if (guests.has(nameKey(name))) duplicates.push({ name, date });
        else guests.set(nameKey(name), person);
      }
    }
  }

  if (!byDate.size) throw new Error("No guest list was found in this workbook.");
  const dates = sortDates(byDate.keys());
  /* The organisers' standing exclusions and name corrections, whatever the file says. */
  return { lists: applyRulesToLists(Object.fromEntries(dates.map((date) => [date, [...byDate.get(date)!.values()]]))), duplicates };
}
