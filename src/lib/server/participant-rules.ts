import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Guest, Lists } from "../../types/guests";
import { clean, nameKey } from "../guests.ts";
import { DATA_DIR } from "./data-dir.ts";

/**
 * Standing decisions of the organisers about who takes part, kept in the private data folder
 * (participant-rules.json, next to the workbook) so that no employee name is in the source code:
 *
 *   { "excludedDepartments": ["Executive Board"], "excludedNames": ["..."], "renames": { "Long Name": "Short Name" } }
 *
 * They apply to every list the application reads (the data folder workbook, an uploaded workbook,
 * a restored backup and a guest added by hand), so an excluded person can never come back into a
 * draw by any route. Winner history is left as it was recorded. Without the file there are no rules.
 */

export interface ParticipantRules {
  /** Changes whenever the file does: part of the workbook cache key. */
  version: string;
  excludedDepartments: Set<string>;
  excludedNames: Set<string>;
  renames: Map<string, string>;
}

const RULES_FILE = path.join(DATA_DIR, "participant-rules.json");
const NONE: ParticipantRules = { version: "none", excludedDepartments: new Set(), excludedNames: new Set(), renames: new Map() };
let cached: ParticipantRules = NONE;

const strings = (value: unknown, field: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new Error(`${field} in ${RULES_FILE} must be a list of names.`);
  return value.map(clean).filter(Boolean);
};

/** The rules as the file says now; read again only when the file changes. */
export function currentRules(): ParticipantRules {
  let version: string;
  try {
    const { mtimeMs, size } = statSync(RULES_FILE);
    version = `${mtimeMs}:${size}`;
  } catch {
    return (cached = NONE);
  }
  if (cached.version === version) return cached;
  let record: Record<string, unknown>;
  try {
    record = JSON.parse(readFileSync(RULES_FILE, "utf8"));
  } catch {
    throw new Error(`${RULES_FILE} cannot be read. Fix it or restore it from a backup.`);
  }
  const renames = record.renames ?? {};
  if (typeof renames !== "object" || Array.isArray(renames) || !Object.values(renames).every((to) => typeof to === "string" && clean(to))) {
    throw new Error(`renames in ${RULES_FILE} must map each old name to a new one.`);
  }
  cached = {
    version,
    excludedDepartments: new Set(strings(record.excludedDepartments, "excludedDepartments").map((department) => department.toLowerCase())),
    excludedNames: new Set(strings(record.excludedNames, "excludedNames").map(nameKey)),
    renames: new Map(Object.entries(renames as Record<string, string>).map(([from, to]) => [nameKey(from), clean(to)])),
  };
  return cached;
}

export const displayName = (name: string, rules = currentRules()): string => rules.renames.get(nameKey(name)) ?? clean(name);

export function isExcluded(guest: Pick<Guest, "name" | "department">, rules = currentRules()): boolean {
  return rules.excludedNames.has(nameKey(displayName(guest.name, rules))) || rules.excludedDepartments.has(clean(guest.department).toLowerCase());
}

/** A guest with the agreed name, or null when that person is excluded. */
export function applyRules<T extends Guest>(guest: T, rules = currentRules()): T | null {
  if (isExcluded(guest, rules)) return null;
  const name = displayName(guest.name, rules);
  return name === guest.name ? guest : { ...guest, name };
}

/** Every date's list with the rules applied; a rename can never leave the same person twice. */
export function applyRulesToLists(lists: Lists, rules = currentRules()): Lists {
  return Object.fromEntries(
    Object.entries(lists).map(([date, guests]) => {
      const seen = new Set<string>();
      const kept: Guest[] = [];
      for (const guest of guests) {
        const ruled = applyRules(guest, rules);
        if (!ruled || seen.has(nameKey(ruled.name))) continue;
        seen.add(nameKey(ruled.name));
        kept.push(ruled);
      }
      return [date, kept];
    }),
  );
}
