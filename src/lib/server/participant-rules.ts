import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Guest, Lists } from "../../types/guests";
import { clean, nameKey } from "../guests.ts";
import { DATA_DIR, storageKind } from "./data-dir.ts";

/**
 * Standing decisions of the organisers about who takes part, kept in the private data folder
 * (participant-rules.json, next to the workbook) so that no employee name is in the source code:
 *
 *   { "excludedDepartments": ["Executive Board"], "excludedNames": ["..."], "renames": { "Long Name": "Short Name" } }
 *
 * They apply to every list the application reads (the data folder workbook, an uploaded workbook,
 * a restored backup and a guest added by hand), so an excluded person can never come back into a
 * draw by any route. Winner history is left as it was recorded.
 *
 * With a database, the rules are stored in it (npm run db:import copies this file there) and read
 * with the party data in every request; the file is not read by the server then.
 * Where neither is available (a fresh Railway volume), the same JSON can be given in the
 * PARTICIPANT_RULES environment variable. Without any of these there are no rules.
 */

export interface ParticipantRules {
  /** Changes whenever the file does: part of the workbook cache key. */
  version: string;
  excludedDepartments: Set<string>;
  excludedNames: Set<string>;
  renames: Map<string, string>;
}

const RULES_FILE = path.join(/*turbopackIgnore: true*/ DATA_DIR, "participant-rules.json");
const NONE: ParticipantRules = { version: "none", excludedDepartments: new Set(), excludedNames: new Set(), renames: new Map() };
let cached: ParticipantRules = NONE;

const strings = (value: unknown, field: string, source: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new Error(`${field} in ${source} must be a list of names.`);
  return value.map(clean).filter(Boolean);
};

/* Rules handed over by the database (or the import script), which win over everything else. */
let installed: { version: string; text: string } | null = null;

/** Sets the rules from the database for this server instance; null falls back to the environment. */
export function installRules(record: unknown): void {
  if (record === null || record === undefined) {
    installed = null;
    return;
  }
  const text = JSON.stringify(record);
  installed = { version: `db:${createHash("sha256").update(text).digest("hex").slice(0, 16)}`, text };
}

/** Reads and checks a rules file, for the import script. */
export function readRulesFile(): unknown | null {
  let text: string;
  try {
    text = readFileSync(/*turbopackIgnore: true*/ RULES_FILE, "utf8");
  } catch {
    return null;
  }
  const record: unknown = JSON.parse(text);
  installRules(record);
  currentRules();
  return record;
}

/** Where the rules come from now: the database, else the file (by its date and size), else the environment variable. */
function rulesSource(): { version: string; source: string; read: () => string } | null {
  if (installed) {
    const { version, text } = installed;
    return { version, source: "the participant rules in the database", read: () => text };
  }
  /* With a database, the server never reads the rules file: the database holds the imported copy. */
  if (storageKind() !== "database") {
    try {
      const { mtimeMs, size } = statSync(/*turbopackIgnore: true*/ RULES_FILE);
      return { version: `file:${mtimeMs}:${size}`, source: RULES_FILE, read: () => readFileSync(/*turbopackIgnore: true*/ RULES_FILE, "utf8") };
    } catch {
      /* No file: look at the environment. */
    }
  }
  const text = process.env.PARTICIPANT_RULES?.trim();
  if (!text) return null;
  return { version: `env:${createHash("sha256").update(text).digest("hex").slice(0, 16)}`, source: "PARTICIPANT_RULES", read: () => text };
}

/** The rules as they stand now; read again only when they change. */
export function currentRules(): ParticipantRules {
  const found = rulesSource();
  if (!found) return (cached = NONE);
  if (cached.version === found.version) return cached;
  const { version, source } = found;
  let record: Record<string, unknown>;
  try {
    record = JSON.parse(found.read());
  } catch {
    throw new Error(`${source} cannot be read as JSON. Fix it or restore it from a backup.`);
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error(`${source} must be a JSON object.`);
  const renames = record.renames ?? {};
  if (typeof renames !== "object" || Array.isArray(renames) || !Object.values(renames).every((to) => typeof to === "string" && clean(to))) {
    throw new Error(`renames in ${source} must map each old name to a new one.`);
  }
  cached = {
    version,
    excludedDepartments: new Set(strings(record.excludedDepartments, "excludedDepartments", source).map((department) => department.toLowerCase())),
    excludedNames: new Set(strings(record.excludedNames, "excludedNames", source).map(nameKey)),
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
