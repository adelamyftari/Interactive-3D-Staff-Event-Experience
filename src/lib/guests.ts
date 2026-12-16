import type { Guest } from "../types/guests";

/** Text helpers shared by the server and the page. The rules match the approved previous version. */

export const clean = (value: unknown): string => String(value ?? "").replace(/\s+/g, " ").trim();

/** Two names are the same guest when they match ignoring spacing and letter case. */
export const nameKey = (name: string): string => clean(name).normalize("NFC").toLowerCase();

/** "16.12.2026" → "20261216", for sorting and comparing dates. */
export const dateValue = (date: string): string => date.split(".").reverse().join("");

export const sortDates = (dates: Iterable<string>): string[] =>
  [...dates].sort((a, b) => dateValue(a).localeCompare(dateValue(b)));

const toDate = (date: string): Date => {
  const [day, month, year] = date.split(".").map(Number);
  return new Date(year, month - 1, day);
};

/** "16 DEC" */
export const navDate = (date: string): string =>
  toDate(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).replace(".", "").toUpperCase();

/** "Wednesday 16 December" */
export const longDate = (date: string): string =>
  toDate(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** "16.12" */
export const shortDate = (date: string): string => date.slice(0, 5);

export const guestDetail = (guest: Pick<Guest, "department" | "casino">): string =>
  [guest.department, guest.casino].filter(Boolean).join(" · ");

export const clockTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** For searching: ignores accents, spacing and case. */
export const searchKey = (text: string): string =>
  clean(text).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The party runs past midnight, so a party day ends at 06:00. */
const DAY_START_HOURS = 6;

export function partyToday(now = Date.now()): string {
  const day = new Date(now - DAY_START_HOURS * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`;
}

/** Today's party date, or the next one, or the last one once the party is over. */
export function defaultDate(dates: string[], now = Date.now()): string | null {
  const today = partyToday(now);
  return dates.find((date) => dateValue(date) >= today) ?? dates.at(-1) ?? null;
}
