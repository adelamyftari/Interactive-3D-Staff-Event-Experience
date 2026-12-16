import { create } from "zustand";
import type { PublicState, Winner } from "../types/guests";
import { partyToday } from "../lib/guests";

/**
 * The page's React state: data from the local server and what the screen shows. Nothing in
 * here changes every frame; motion lives in the animation director, outside React.
 */

export type Phase = "loading" | "intro" | "idle" | "drawing" | "celebrating";

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

interface PresentationState {
  data: PublicState | null;
  loadError: string | null;
  date: string | null;
  phase: Phase;
  winner: Winner | null;
  drawerOpen: boolean;
  soundOn: boolean;
  toast: Toast | null;

  setData: (data: PublicState) => void;
  setLoadError: (message: string | null) => void;
  selectDate: (date: string) => void;
  setPhase: (phase: Phase) => void;
  setWinner: (winner: Winner | null) => void;
  setDrawerOpen: (open: boolean) => void;
  setSoundOn: (on: boolean) => void;
  showToast: (text: string, action?: Toast["action"]) => void;
  dismissToast: (id: number) => void;
}

const DATE_KEY = "lucky-staff-next:date";

/** The chosen date is remembered for the rest of the party day only. */
function rememberedDate(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DATE_KEY) ?? "null");
    return saved?.day === partyToday() ? saved.date : null;
  } catch {
    return null;
  }
}

let toastId = 0;

export const usePresentation = create<PresentationState>()((set, get) => ({
  data: null,
  loadError: null,
  date: null,
  phase: "loading",
  winner: null,
  drawerOpen: false,
  soundOn: true,
  toast: null,

  setData: (data) => {
    const current = get().date;
    let date = current && data.dates.includes(current) ? current : null;
    if (!date) {
      const remembered = rememberedDate();
      date = remembered && data.dates.includes(remembered) ? remembered : data.defaultDate;
    }
    set({ data, date, loadError: null });
  },
  setLoadError: (loadError) => set({ loadError }),
  selectDate: (date) => {
    if (date === get().date || !get().data?.dates.includes(date)) return;
    try {
      localStorage.setItem(DATE_KEY, JSON.stringify({ date, day: partyToday() }));
    } catch {
      /* The choice is simply not remembered. */
    }
    set({ date });
  },
  setPhase: (phase) => set({ phase }),
  setWinner: (winner) => set({ winner }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setSoundOn: (soundOn) => set({ soundOn }),
  showToast: (text, action) => set({ toast: { id: ++toastId, text, action } }),
  dismissToast: (id) => {
    if (get().toast?.id === id) set({ toast: null });
  },
}));

/** Guests still in the draw for the selected date. */
export const selectGuests = (state: PresentationState) => (state.date && state.data?.lists[state.date]) || EMPTY;
const EMPTY: never[] = [];
