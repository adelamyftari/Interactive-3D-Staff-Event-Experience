import { createHash, randomInt } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DrawResult, Guest, ImportSummary, Lists, PublicState, Winner, WinnersByDate } from "../../types/guests";
import { clean, defaultDate, nameKey, sortDates } from "../guests.ts";
import { storageKind } from "./data-dir.ts";
import { UserError } from "./errors.ts";
import { applyRules, applyRulesToLists, currentRules, installRules, isExcluded } from "./participant-rules.ts";
import { databaseTransaction, stableJson } from "./store-db.ts";
import { DATA_DIR, listsId, loadWorkbook, NO_WORKBOOK, validate, type SourceWorkbook } from "./workbook.ts";

/**
 * The saved state of the party: who is still in the draw, the winners and the settings.
 * It is kept in the database when there is one (store-db.ts: one transaction per request, under a
 * row lock, so two requests can never draw at the same time, on any server), otherwise in a JSON
 * file in the private data folder (every change through one queue in this process).
 * It never depends on one browser.
 *
 * Rules, per date and independent between dates: a winner leaves that date's draw at once and
 * cannot be drawn again until that date's winners are cleared; clearing returns them to the draw,
 * except people who were removed by hand or are excluded for good (see participant-rules.ts).
 */

export interface UploadedSource {
  fileName: string;
  loadedAt: number;
  lists: Lists;
  /** "import": the organisers' workbook brought in with npm run db:import; otherwise uploaded on the page. */
  origin?: "import" | "upload";
  duplicatesRemoved?: number;
}

export interface StoredState {
  format: "lucky-staff-next/state";
  version: 1;
  /** The fingerprint of the source lists that `lists` were made from. */
  sourceId: string;
  uploadedSource: UploadedSource | null;
  lists: Lists;
  winners: WinnersByDate;
  /** Name keys taken off a date's list by hand: nothing brings them back except adding them again or restoring the list. */
  removed: Record<string, string[]>;
  /** Always true: winners leave the draw. Kept in the file for older backups. */
  removeWinner: boolean;
  revision: number;
  updatedAt: number;
}

export { UserError };

const STATE_FILE = path.join(/*turbopackIgnore: true*/ DATA_DIR, "state.json");
const BACKUP_DIR = path.join(/*turbopackIgnore: true*/ DATA_DIR, "backups");
const KEPT_BACKUPS = 60;
const MAX_GUESTS_PER_DATE = 5000;
const DATE = /^\d{2}\.\d{2}\.\d{4}$/;

/* ---------------------------------------------------------------- storage */

/** One request's access to the stored state: the data folder or the database. */
export interface Session {
  /** Where the state is, for messages. */
  readonly where: string;
  readonly restoreHint: string;
  /** The saved state (not yet checked), or null when nothing was ever saved. */
  read(): Promise<unknown | null>;
  /** The data folder's workbook; none with a database. */
  workbook(): Promise<SourceWorkbook>;
  write(state: StoredState): Promise<void>;
  backup(state: StoredState, reason: string): Promise<void>;
  /* Database only. */
  getSetting?(key: string): Promise<unknown | null>;
  setSetting?(key: string, value: unknown): Promise<boolean>;
  hasHistory?(): Promise<boolean>;
}

const shared = globalThis as typeof globalThis & { __luckyQueue?: Promise<unknown> };

/** Runs one change at a time, across every route of this server process. */
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = (shared.__luckyQueue ?? Promise.resolve()).then(task, task);
  shared.__luckyQueue = run.catch(() => undefined);
  return run;
}

const fileSession: Session = {
  where: STATE_FILE,
  restoreHint: `Restore a backup from ${BACKUP_DIR}.`,
  async read() {
    let text: string;
    try {
      text = await readFile(/*turbopackIgnore: true*/ STATE_FILE, "utf8");
    } catch {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch {
      return { unreadable: true };
    }
  },
  workbook: loadWorkbook,
  write: (state) => writeAtomically(STATE_FILE, JSON.stringify(state, null, 1)),
  backup: fileBackup,
};

/** Runs one operation on the stored state: in one database transaction, or through the file queue. */
function transact<T>(task: (session: Session) => Promise<T>): Promise<T> {
  return storageKind() === "database" ? databaseTransaction(task) : serialized(() => task(fileSession));
}

/* ---------------------------------------------------------------- files */

async function writeAtomically(file: string, text: string) {
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(/*turbopackIgnore: true*/ temporary, text, "utf8");
  /* Windows can briefly lock a file that a virus scanner is reading: try again before giving up. */
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(/*turbopackIgnore: true*/ temporary, file);
      return;
    } catch (error) {
      if (attempt >= 8) {
        await rm(/*turbopackIgnore: true*/ temporary, { force: true });
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
}

/** Keeps a copy of the state before anything that replaces or clears data. */
const backup = (session: Session, state: StoredState, reason: string) => session.backup(state, reason);

async function fileBackup(state: StoredState, reason: string) {
  /* Milliseconds and the revision keep two backups in the same second apart; the name still sorts by time. */
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").replace(".", "-").replace("Z", "");
  await writeAtomically(path.join(/*turbopackIgnore: true*/ BACKUP_DIR, `state-${stamp}-r${state.revision}-${reason}.json`), JSON.stringify(state));
  const files = (await readdir(/*turbopackIgnore: true*/ BACKUP_DIR)).filter((file) => file.startsWith("state-")).sort();
  await Promise.all(files.slice(0, Math.max(0, files.length - KEPT_BACKUPS)).map((file) => rm(/*turbopackIgnore: true*/ path.join(BACKUP_DIR, file), { force: true })));
}

async function save(session: Session, state: StoredState) {
  state.revision += 1;
  state.updatedAt = Date.now();
  await session.write(state);
}

/* ---------------------------------------------------------------- rules */

const clone = <T>(value: T): T => structuredClone(value);

/** Who may be drawn: the lists under the standing rules, without each date's winners and hand removals. */
function eligibleLists(lists: Lists, winners: WinnersByDate, removed: Record<string, string[]>): Lists {
  return Object.fromEntries(Object.entries(applyRulesToLists(lists)).map(([date, guests]) => {
    const out = new Set([...(winners[date] ?? []).map((winner) => nameKey(winner.name)), ...(removed[date] ?? [])]);
    return [date, guests.filter((guest) => !out.has(nameKey(guest.name)))];
  }));
}

const wonOn = (state: StoredState, date: string) => new Set((state.winners[date] ?? []).map((winner) => nameKey(winner.name)));

function sourceOf(state: StoredState, workbook: SourceWorkbook) {
  if (!state.uploadedSource && workbook.id === NO_WORKBOOK.id) {
    return { kind: "none" as const, fileName: "", loadedAt: 0, lists: {} as Lists, validation: workbook.validation };
  }
  if (!state.uploadedSource) {
    return { kind: "workbook" as const, fileName: workbook.fileName, loadedAt: 0, lists: workbook.lists, validation: workbook.validation };
  }
  const { fileName, loadedAt, lists, origin, duplicatesRemoved } = state.uploadedSource;
  return { kind: origin === "import" ? ("workbook" as const) : ("upload" as const), fileName, loadedAt, lists, validation: validate(lists, duplicatesRemoved ?? 0) };
}

function initialState(workbook: SourceWorkbook): StoredState {
  return {
    format: "lucky-staff-next/state",
    version: 1,
    sourceId: workbook.id,
    uploadedSource: null,
    lists: applyRulesToLists(workbook.lists),
    winners: {},
    removed: {},
    removeWinner: true,
    revision: 0,
    updatedAt: Date.now(),
  };
}

async function load(session: Session): Promise<{ state: StoredState; workbook: SourceWorkbook }> {
  /* Read first: with a database, this also brings the participant rules the workbook is read under. */
  const saved = await session.read();
  const workbook = await session.workbook();
  if (saved === null) {
    /* First start: begin from the workbook (or from nothing, until one is imported or uploaded). */
    const state = initialState(workbook);
    await save(session, state);
    return { state, workbook };
  }

  let state: StoredState;
  try {
    state = parseStoredState(saved);
  } catch {
    /* Never start over silently: the unreadable state stays where it is until someone looks at it. */
    throw new UserError(`The saved state in ${session.where} cannot be read. ${session.restoreHint}`, 500);
  }

  /*
   * The workbook in the data folder changed: start from its lists, and keep every winner out of the draw.
   * A workbook that is missing is not a change: the saved lists stay as they are until it is back.
   */
  if (!state.uploadedSource && workbook.id !== NO_WORKBOOK.id && state.sourceId !== workbook.id) {
    await backup(session, state, "workbook-changed");
    state.lists = eligibleLists(workbook.lists, state.winners, state.removed);
    state.sourceId = workbook.id;
    await save(session, state);
  }

  /* The standing rules hold for lists saved before they existed too: nobody excluded, no winner, in any draw. */
  const ruled = eligibleLists(state.lists, state.winners, state.removed);
  const ruledUpload = state.uploadedSource ? applyRulesToLists(state.uploadedSource.lists) : null;
  const upToDate = JSON.stringify(ruled) === JSON.stringify(state.lists)
    && (!state.uploadedSource || JSON.stringify(ruledUpload) === JSON.stringify(state.uploadedSource.lists))
    && state.removeWinner;
  if (!upToDate) {
    await backup(session, state, "participant-rules");
    state.lists = ruled;
    if (state.uploadedSource && ruledUpload) state.uploadedSource.lists = ruledUpload;
    state.removeWinner = true;
    await save(session, state);
  }
  return { state, workbook };
}

function publicState(state: StoredState, workbook: SourceWorkbook): PublicState {
  const source = sourceOf(state, workbook);
  const dates = sortDates(Object.keys(source.lists));
  return {
    revision: state.revision,
    dates,
    defaultDate: defaultDate(dates),
    lists: Object.fromEntries(dates.map((date) => [date, state.lists[date] ?? []])),
    registered: Object.fromEntries(dates.map((date) => [date, source.lists[date]?.length ?? 0])),
    winners: Object.fromEntries(dates.map((date) => [date, state.winners[date] ?? []])),
    removeWinner: state.removeWinner,
    hasDataWorkbook: workbook.id !== NO_WORKBOOK.id,
    source: { kind: source.kind, fileName: source.fileName, loadedAt: source.loadedAt },
    validation: source.validation,
  };
}

function requireDate(state: StoredState, workbook: SourceWorkbook, date: unknown): string {
  if (typeof date !== "string" || !sourceOf(state, workbook).lists[date]) throw new UserError("Unknown party date.");
  return date;
}

const indexOf = (guests: Guest[], name: string) => {
  const key = nameKey(name);
  return guests.findIndex((guest) => nameKey(guest.name) === key);
};

/* ---------------------------------------------------------------- operations */

export function readState(): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    return publicState(state, workbook);
  });
}

/**
 * Draws one winner for the date, fairly: every eligible guest has exactly the same chance
 * (crypto.randomInt, which is unbiased). The winner is recorded before the reel moves, and the
 * page animates to this result. Sending the same request id again returns the same winner.
 */
export function draw(dateValue: unknown, requestId: unknown): Promise<DrawResult> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const date = requireDate(state, workbook, dateValue);
    if (typeof requestId !== "string" || !/^[\w-]{8,64}$/.test(requestId)) throw new UserError("Invalid draw request.");

    const earlier = (state.winners[date] ?? []).find((winner) => winner.id === requestId);
    if (earlier) return { winner: earlier, eligibleCount: state.lists[date]?.length ?? 0, state: publicState(state, workbook) };

    const eligible = (state.lists[date] ??= []);
    /* Only people who have not won on this date and are not excluded: the list already guarantees it, this makes sure. */
    const won = wonOn(state, date);
    const rules = currentRules();
    const pool = eligible.filter((guest) => !won.has(nameKey(guest.name)) && !isExcluded(guest, rules));
    if (!pool.length) throw new UserError("Nobody is left in the draw for this date.", 409);
    const guest = pool[randomInt(pool.length)];
    const winner: Winner = { ...guest, at: Date.now(), id: requestId };

    (state.winners[date] ??= []).push(winner);
    eligible.splice(indexOf(eligible, guest.name), 1);
    await save(session, state);
    return { winner, eligibleCount: pool.length, state: publicState(state, workbook) };
  });
}

export function addGuest(dateValue: unknown, input: unknown, at?: unknown): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const date = requireDate(state, workbook, dateValue);
    const entered = parseGuest(input);
    const guest = applyRules(entered);
    if (!guest) throw new UserError(`${entered.name} is excluded from the draw and cannot be added.`, 409);
    if (wonOn(state, date).has(nameKey(guest.name))) throw new UserError(`${guest.name} has already won on this date. Clear the winners to make them eligible again.`, 409);
    const guests = (state.lists[date] ??= []);
    if (indexOf(guests, guest.name) >= 0) throw new UserError(`${guest.name} is already on this list.`, 409);
    state.removed[date] = (state.removed[date] ?? []).filter((key) => key !== nameKey(guest.name));
    const index = typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= guests.length ? at : guests.length;
    guests.splice(index, 0, guest);
    await save(session, state);
    return publicState(state, workbook);
  });
}

export function removeGuest(dateValue: unknown, name: unknown): Promise<{ index: number; guest: Guest; state: PublicState }> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const date = requireDate(state, workbook, dateValue);
    const guests = state.lists[date] ?? [];
    const index = typeof name === "string" ? indexOf(guests, name) : -1;
    if (index < 0) throw new UserError("This guest is not on the list.", 404);
    const [guest] = guests.splice(index, 1);
    const removed = (state.removed[date] ??= []);
    if (!removed.includes(nameKey(guest.name))) removed.push(nameKey(guest.name));
    await save(session, state);
    return { index, guest, state: publicState(state, workbook) };
  });
}

/**
 * Puts the date back to its workbook list: everyone removed by hand returns. Winners stay out
 * until the date's winners are cleared, and excluded people never return.
 */
export function resetList(dateValue: unknown): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const date = requireDate(state, workbook, dateValue);
    await backup(session, state, "reset-list");
    state.removed[date] = [];
    state.lists[date] = eligibleLists({ [date]: sourceOf(state, workbook).lists[date] }, state.winners, state.removed)[date];
    await save(session, state);
    return publicState(state, workbook);
  });
}

export function setRemoveWinner(enabled: unknown): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    if (enabled !== true) throw new UserError("Winners always leave the draw for their date.");
    state.removeWinner = true;
    await save(session, state);
    return publicState(state, workbook);
  });
}

export function clearWinners(dateValue: unknown): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const date = requireDate(state, workbook, dateValue);
    await backup(session, state, "clear-winners");
    /* The date's winners go back into its draw, once each: not those removed by hand or excluded for good. */
    const guests = (state.lists[date] ??= []);
    const present = new Set(guests.map((guest) => nameKey(guest.name)));
    const removed = new Set(state.removed[date] ?? []);
    for (const winner of [...(state.winners[date] ?? [])].sort((a, b) => a.at - b.at)) {
      const guest = applyRules({ name: winner.name, department: winner.department, casino: winner.casino });
      if (!guest) continue;
      const key = nameKey(guest.name);
      if (present.has(key) || removed.has(key)) continue;
      present.add(key);
      guests.push(guest);
    }
    state.winners[date] = [];
    await save(session, state);
    return publicState(state, workbook);
  });
}

/** Starts from an uploaded workbook. Winners are kept, and stay out of the draw if that setting is on. */
export function replaceWorkbook(fileName: string, lists: Lists): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    await backup(session, state, "upload");
    const ruled = applyRulesToLists(lists);
    state.uploadedSource = { fileName: clean(fileName).slice(0, 120) || "Uploaded workbook", loadedAt: Date.now(), lists: ruled, origin: "upload" };
    state.sourceId = listsId(ruled);
    state.lists = eligibleLists(ruled, state.winners, state.removed);
    await save(session, state);
    return publicState(state, workbook);
  });
}

/** Goes back to the workbook in the data folder after an upload. Winners are kept. */
export function restoreDataWorkbook(): Promise<PublicState> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    if (workbook.id === NO_WORKBOOK.id) throw new UserError("There is no workbook in the data folder. Upload one instead.", 409);
    if (!state.uploadedSource) return publicState(state, workbook);
    await backup(session, state, "data-workbook");
    state.uploadedSource = null;
    state.sourceId = workbook.id;
    state.lists = eligibleLists(workbook.lists, state.winners, state.removed);
    await save(session, state);
    return publicState(state, workbook);
  });
}

/* ---------------------------------------------------------------- import into the database (npm run db:import) */

export interface LocalImport {
  /** The organisers' workbook from the data folder, read under the rules below. */
  workbook: SourceWorkbook;
  /** data/participant-rules.json, or null. */
  rules: unknown | null;
  /** data/state.json: the results confirmed on this computer, or null. */
  localState: unknown | null;
  /** false: work everything out, report it, and save nothing. */
  apply: boolean;
}

export interface LocalImportReport {
  rules: "saved" | "unchanged" | "none";
  workbook: "imported" | "unchanged";
  /** What happened to the local results: brought in, already brought in earlier, or left out because the database already has its own. */
  results: "imported" | "already-imported" | "database-has-results" | "none";
  changed: boolean;
  applied: boolean;
  revision: number;
  dates: { date: string; registered: number; inDraw: number; winners: number; removedByHand: number }[];
}

/** Thrown to roll a dry run back after it has been worked out. */
export class DryRun extends Error {
  readonly report: LocalImportReport;

  constructor(report: LocalImportReport) {
    super("dry run");
    this.report = report;
  }
}

/** The state without bookkeeping, for "did anything change". */
const canonical = (state: StoredState) => {
  const nonEmpty = <T>(record: Record<string, T[]>) => Object.fromEntries(Object.entries(record).filter(([, items]) => items.length));
  return stableJson({
    sourceId: state.sourceId,
    source: state.uploadedSource && { ...state.uploadedSource, loadedAt: 0 },
    lists: state.lists,
    winners: nonEmpty(state.winners),
    removed: nonEmpty(Object.fromEntries(Object.entries(state.removed).map(([date, keys]) => [date, [...keys].sort()]))),
  });
};

/**
 * Brings this computer's data into the database. Safe to run again: the rules and the workbook are
 * written only when they differ, and the local results (winners, hand removals, lists) are brought
 * in once, into a database that has no draw history of its own, so nothing recorded online is
 * ever overwritten or brought back.
 */
export function importLocalData(input: LocalImport): Promise<LocalImportReport> {
  return transact(async (session) => {
    if (!session.setSetting || !session.getSetting || !session.hasHistory) throw new UserError("The import needs DATABASE_URL.", 400);

    let rules: LocalImportReport["rules"] = "none";
    if (input.rules !== null) {
      rules = (await session.setSetting("participant_rules", input.rules)) ? "saved" : "unchanged";
      installRules(input.rules);
    }
    const historyBefore = await session.hasHistory();
    const { state } = await load(session);
    const next = clone(state);

    const book = input.workbook;
    /* Stored names are whitespace-normalised (see parseStoredState): compare like with like. */
    const fileName = clean(book.fileName).slice(0, 120) || "Imported workbook";
    let workbook: LocalImportReport["workbook"] = "unchanged";
    if (!(next.uploadedSource?.origin === "import" && next.sourceId === book.id && next.uploadedSource.fileName === fileName)) {
      next.uploadedSource = { fileName, loadedAt: Date.now(), lists: clone(book.lists), origin: "import", duplicatesRemoved: book.duplicatesRemoved };
      next.sourceId = book.id;
      next.lists = eligibleLists(book.lists, next.winners, next.removed);
      workbook = "imported";
    }

    let results: LocalImportReport["results"] = "none";
    if (input.localState !== null) {
      let local: StoredState;
      try {
        local = parseStoredState(input.localState);
      } catch {
        throw new UserError("data/state.json cannot be read, so nothing was imported.", 400);
      }
      const fingerprint = createHash("sha256").update(stableJson({ sourceId: local.sourceId, lists: local.lists, winners: local.winners, removed: local.removed })).digest("hex");
      const earlier = (await session.getSetting("local_results_import")) as { fingerprint?: string } | null;
      if (earlier?.fingerprint === fingerprint) {
        results = "already-imported";
      } else if (earlier || historyBefore) {
        results = "database-has-results";
      } else {
        next.winners = mergeWinners(next.winners, local.winners);
        next.removed = Object.fromEntries(
          [...new Set([...Object.keys(next.removed), ...Object.keys(local.removed)])].map((date) => [date, [...new Set([...(next.removed[date] ?? []), ...(local.removed[date] ?? [])])]]),
        );
        /* Saved from this same workbook: keep its lists exactly (order, guests added by hand). */
        if (local.sourceId === book.id && !local.uploadedSource) next.lists = clone(local.lists);
        await session.setSetting("local_results_import", { fingerprint, importedAt: new Date().toISOString(), localRevision: local.revision });
        results = "imported";
      }
    }

    /* Whatever came in: nobody who has won, was removed or is excluded is in the draw. */
    next.lists = eligibleLists(next.lists, next.winners, next.removed);
    const changed = canonical(next) !== canonical(state);
    if (changed) {
      await backup(session, state, "db-import");
      await save(session, next);
    }
    const final = changed ? next : state;
    const report: LocalImportReport = {
      rules,
      workbook,
      results,
      changed,
      applied: input.apply,
      revision: final.revision,
      dates: sortDates(Object.keys(final.uploadedSource?.lists ?? {})).map((date) => ({
        date,
        registered: final.uploadedSource?.lists[date]?.length ?? 0,
        inDraw: final.lists[date]?.length ?? 0,
        winners: final.winners[date]?.length ?? 0,
        removedByHand: final.removed[date]?.length ?? 0,
      })),
    };
    if (!input.apply) throw new DryRun(report);
    return report;
  });
}

/* ---------------------------------------------------------------- backup and import */

export function exportBackup(): Promise<{ format: "lucky-staff-next/backup"; version: 1; exportedAt: string; state: StoredState }> {
  return transact(async (session) => {
    const { state } = await load(session);
    return { format: "lucky-staff-next/backup", version: 1, exportedAt: new Date().toISOString(), state };
  });
}

/**
 * Brings in a backup of this application, or the saved state of the previous version
 * (exported with tools/export-previous-version.html). Nothing is lost: winners are merged,
 * past winners never return to the draw, and the current state is backed up first.
 * With `apply` false it only reports what would change.
 */
export function importState(payload: unknown, apply: boolean): Promise<{ summary: ImportSummary; state: PublicState }> {
  return transact(async (session) => {
    const { state, workbook } = await load(session);
    const incoming = parseImport(payload);
    const next = clone(state);

    next.winners = mergeWinners(state.winners, incoming.winners);
    next.removeWinner = true;
    next.removed = Object.fromEntries(
      [...new Set([...Object.keys(state.removed), ...Object.keys(incoming.removed)])].map((date) => [date, [...new Set([...(state.removed[date] ?? []), ...(incoming.removed[date] ?? [])])]]),
    );
    let sameWorkbook: boolean;
    if (incoming.uploadedSource) {
      next.uploadedSource = incoming.uploadedSource;
      next.sourceId = listsId(incoming.uploadedSource.lists);
      next.lists = clone(incoming.lists);
      sameWorkbook = true;
    } else if (workbook.id === NO_WORKBOOK.id) {
      /* No data folder (database): the registered lists stay; the backup's lists apply if made from them. */
      sameWorkbook = Boolean(state.uploadedSource) && incoming.sourceId === state.sourceId;
      next.lists = sameWorkbook ? clone(incoming.lists) : eligibleLists(sourceOf(state, workbook).lists, next.winners, next.removed);
    } else if (incoming.sourceId === workbook.id) {
      next.uploadedSource = null;
      next.sourceId = workbook.id;
      next.lists = clone(incoming.lists);
      sameWorkbook = true;
    } else {
      /* Saved against another workbook: keep today's lists, and only bring the winners across. */
      next.uploadedSource = null;
      next.sourceId = workbook.id;
      next.lists = eligibleLists(workbook.lists, next.winners, next.removed);
      sameWorkbook = false;
    }
    /* Whatever the lists say, nobody who has won, was removed or is excluded comes back into the draw. */
    next.lists = eligibleLists(next.lists, next.winners, next.removed);
    if (next.uploadedSource) next.uploadedSource.lists = applyRulesToLists(next.uploadedSource.lists);

    const dates = sortDates(new Set([...Object.keys(sourceOf(next, workbook).lists), ...Object.keys(next.winners)]));
    const summary: ImportSummary = {
      kind: incoming.kind,
      sameWorkbook,
      removeWinner: next.removeWinner,
      dates: dates.map((date) => ({
        date,
        eligibleBefore: state.lists[date]?.length ?? 0,
        eligibleAfter: next.lists[date]?.length ?? 0,
        winnersBefore: state.winners[date]?.length ?? 0,
        winnersAfter: next.winners[date]?.length ?? 0,
      })),
    };
    if (!apply) return { summary, state: publicState(state, workbook) };

    await backup(session, state, "import");
    next.revision = state.revision;
    await save(session, next);
    return { summary, state: publicState(next, workbook) };
  });
}

function mergeWinners(current: WinnersByDate, incoming: WinnersByDate): WinnersByDate {
  const merged = clone(current);
  for (const [date, winners] of Object.entries(incoming)) {
    const list = (merged[date] ??= []);
    const seen = new Set(list.map((winner) => `${nameKey(winner.name)}@${winner.at}`));
    for (const winner of winners) {
      const key = `${nameKey(winner.name)}@${winner.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(winner);
    }
    list.sort((a, b) => a.at - b.at);
  }
  return merged;
}

/* ---------------------------------------------------------------- validation of outside data */

function parseGuest(input: unknown): Guest {
  if (!input || typeof input !== "object") throw new UserError("Invalid guest.");
  const record = input as Record<string, unknown>;
  const name = clean(record.name).slice(0, 120);
  if (!name) throw new UserError("A guest needs a name.");
  const text = (value: unknown) => (typeof value === "string" ? clean(value).slice(0, 120) : "");
  return { name, department: text(record.department), casino: text(record.casino) };
}

function parseLists(input: unknown): Lists {
  if (!input || typeof input !== "object") throw new UserError("The file has no guest lists.");
  const lists: Lists = {};
  for (const [date, guests] of Object.entries(input)) {
    if (!DATE.test(date) || !Array.isArray(guests) || guests.length > MAX_GUESTS_PER_DATE) throw new UserError("The guest lists in the file are not valid.");
    lists[date] = guests.map(parseGuest);
  }
  return lists;
}

function parseWinners(input: unknown): WinnersByDate {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object") throw new UserError("The winners in the file are not valid.");
  const winners: WinnersByDate = {};
  for (const [date, list] of Object.entries(input)) {
    if (!DATE.test(date) || !Array.isArray(list)) throw new UserError("The winners in the file are not valid.");
    winners[date] = list.map((item, index) => {
      const guest = parseGuest(item);
      const record = item as Record<string, unknown>;
      const at = typeof record.at === "number" && Number.isFinite(record.at) ? record.at : 0;
      const id = typeof record.id === "string" && /^[\w-]{8,64}$/.test(record.id) ? record.id : `imported-${date.replace(/\./g, "")}-${at}-${index}`;
      return { ...guest, at, id };
    });
  }
  return winners;
}

function parseStoredState(input: unknown): StoredState {
  const record = input as Record<string, unknown>;
  if (record && typeof record === "object" && "unreadable" in record) throw new Error("Unreadable state.");
  if (record?.format !== "lucky-staff-next/state" || record.version !== 1) throw new Error("Unknown state format.");
  const uploaded = record.uploadedSource as Record<string, unknown> | null;
  return {
    format: "lucky-staff-next/state",
    version: 1,
    sourceId: String(record.sourceId ?? ""),
    uploadedSource: uploaded
      ? {
          fileName: clean(uploaded.fileName) || "Uploaded workbook",
          loadedAt: Number(uploaded.loadedAt) || 0,
          lists: parseLists(uploaded.lists),
          origin: uploaded.origin === "import" ? "import" : "upload",
          duplicatesRemoved: Number(uploaded.duplicatesRemoved) || 0,
        }
      : null,
    lists: parseLists(record.lists),
    winners: parseWinners(record.winners),
    removed: parseRemoved(record.removed),
    removeWinner: true,
    revision: Number(record.revision) || 0,
    updatedAt: Number(record.updatedAt) || 0,
  };
}

function parseRemoved(input: unknown): Record<string, string[]> {
  if (!input || typeof input !== "object") return {};
  return Object.fromEntries(Object.entries(input).flatMap(([date, keys]) =>
    DATE.test(date) && Array.isArray(keys) ? [[date, [...new Set(keys.filter((key): key is string => typeof key === "string").map(nameKey))]]] : []));
}

interface Incoming {
  kind: ImportSummary["kind"];
  sourceId: string;
  uploadedSource: UploadedSource | null;
  lists: Lists;
  winners: WinnersByDate;
  removed: Record<string, string[]>;
  removeWinner: boolean;
}

function parseImport(payload: unknown): Incoming {
  const record = payload as Record<string, unknown> | null;
  if (!record || typeof record !== "object") throw new UserError("This file is not a Lucky Staff Member export.");

  if (record.format === "lucky-staff-next/backup") {
    const stored = parseStoredState(record.state);
    return { kind: "backup", sourceId: stored.sourceId, uploadedSource: stored.uploadedSource, lists: stored.lists, winners: stored.winners, removed: stored.removed, removeWinner: true };
  }

  /* The previous version's browser storage, wrapped by the export tool or pasted as it is. */
  const old = (record.format === "lucky-staff-member/browser-storage" ? record.data : record) as Record<string, unknown> | null;
  if (!old || typeof old !== "object" || !("lists" in old) || !("winners" in old)) {
    throw new UserError("This file is not a Lucky Staff Member export.");
  }
  const uploaded = old.uploadedSource as Record<string, unknown> | null;
  return {
    kind: "previous-version",
    sourceId: typeof old.embeddedId === "string" ? old.embeddedId : "",
    uploadedSource: uploaded && uploaded.lists ? { fileName: "Workbook uploaded in the previous version", loadedAt: Date.now(), lists: parseLists(uploaded.lists) } : null,
    lists: parseLists(old.lists),
    winners: parseWinners(old.winners),
    removed: {},
    removeWinner: true,
  };
}
