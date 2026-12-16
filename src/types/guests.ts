/** One person on a party date's guest list. */
export interface Guest {
  name: string;
  department: string;
  casino: string;
}

/** A recorded winner. `id` is the draw's request id, so a repeated request never draws twice. */
export interface Winner extends Guest {
  at: number;
  id: string;
}

/** Guest lists by party date, written "DD.MM.YYYY". */
export type Lists = Record<string, Guest[]>;
export type WinnersByDate = Record<string, Winner[]>;

export interface DataValidation {
  ok: boolean;
  /** Registered guests per date in the workbook against the numbers the organisers expect. */
  dates: { date: string; expected: number | null; actual: number }[];
  duplicatesRemoved: number;
}

/** Everything the page needs. Only the server sends it, to signed-in visitors; it is never built into the page. */
export interface PublicState {
  revision: number;
  dates: string[];
  defaultDate: string | null;
  /** Guests still in the draw, by date. */
  lists: Lists;
  /** Guests registered in the current source list, by date. */
  registered: Record<string, number>;
  winners: WinnersByDate;
  removeWinner: boolean;
  /** Whether the server's data folder holds a workbook (it does not on a fresh deployment). */
  hasDataWorkbook: boolean;
  /** "none": no guest list yet; upload the workbook in Guest list, Data and backup. */
  source: { kind: "workbook" | "upload" | "none"; fileName: string; loadedAt: number };
  validation: DataValidation;
}

export interface DrawResult {
  winner: Winner;
  /** The eligible names at the moment of the draw, which the reel spins through. */
  eligibleCount: number;
  state: PublicState;
}

export interface ImportSummary {
  kind: "previous-version" | "backup";
  sameWorkbook: boolean;
  dates: { date: string; eligibleBefore: number; eligibleAfter: number; winnersBefore: number; winnersAfter: number }[];
  removeWinner: boolean;
}
