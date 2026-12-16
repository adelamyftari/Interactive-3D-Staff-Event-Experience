import type { DrawResult, Guest, ImportSummary, PublicState } from "../types/guests";

/** Calls to this application's own server (on this computer, or the signed-in deployment). */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", credentials: "same-origin", ...init });
  } catch {
    throw new Error("The server could not be reached. Check that it is running.");
  }
  /* The session ended (or never started): sign in again, then come back here. */
  if (response.status === 401) {
    const back = window.location.pathname + window.location.search;
    window.location.assign(back === "/" ? "/login" : `/login?next=${encodeURIComponent(back)}`);
    throw new Error("Please sign in.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `The server answered ${response.status}.`);
  return body as T;
}

const post = <T>(url: string, body: unknown) =>
  call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  state: () => call<PublicState>("/api/state"),
  draw: (date: string, requestId: string) => post<DrawResult>("/api/draw", { date, requestId }),
  addGuest: (date: string, guest: Guest, index?: number) => post<{ state: PublicState }>("/api/guests", { action: "add", date, guest, index }),
  removeGuest: (date: string, name: string) => post<{ index: number; guest: Guest; state: PublicState }>("/api/guests", { action: "remove", date, name }),
  resetList: (date: string) => post<{ state: PublicState }>("/api/guests", { action: "reset", date }),
  setRemoveWinner: (removeWinner: boolean) => post<{ state: PublicState }>("/api/settings", { removeWinner }),
  clearWinners: (date: string) => post<{ state: PublicState }>("/api/winners", { action: "clear", date }),
  uploadWorkbook: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return call<{ state: PublicState; duplicatesRemoved: number }>("/api/workbook", { method: "POST", body: form });
  },
  restoreDataWorkbook: () => post<{ state: PublicState }>("/api/workbook", { action: "use-data-folder" }),
  importState: (payload: unknown, apply: boolean) => post<{ summary: ImportSummary; state: PublicState }>("/api/backup", { payload, apply }),
};
