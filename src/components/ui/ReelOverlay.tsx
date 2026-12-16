"use client";

import { useEffect, useRef, useState } from "react";
import { fontFamily } from "@/lib/three/textures";
import { selectGuests, usePresentation } from "@/store/presentation";
import { updateStatus } from "../animations/director";
import { ReelView } from "../reel/reel-view";
import { registerReel } from "../reel/registry";

/** The names on the drum, as HTML over the machine's window (ReelSync keeps them in place each frame). */
export function ReelOverlay({ onReady }: { onReady: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const drum = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ReelView | null>(null);
  const guests = usePresentation(selectGuests);
  const date = usePresentation((state) => state.date);
  const shownDate = useRef<string | null>(null);
  const ready = useRef(onReady);

  useEffect(() => {
    ready.current = onReady;
  });

  useEffect(() => {
    const reel = new ReelView(element.current!, drum.current!, fontFamily());
    registerReel(reel);
    setView(reel);
    return () => {
      registerReel(null);
      reel.dispose();
    };
  }, []);

  /*
   * A new date turns the drum to its list; a change to the same list (a draw, an edit) keeps
   * the visible names where they are, so the reel never jumps.
   */
  const loaded = usePresentation((state) => state.data !== null);
  useEffect(() => {
    if (!view || !loaded) return;
    if (!date) {
      /* A workbook without any dates: the machine still opens, with nothing to draw. */
      view.setNames([], "now");
      updateStatus();
      ready.current();
      return;
    }
    const names = guests.map((guest) => guest.name);
    const first = shownDate.current === null;
    const refresh = first ? "now" : shownDate.current !== date ? "roll" : "keep";
    shownDate.current = date;
    view.setNames(names, refresh);
    updateStatus();
    if (first) ready.current();
  }, [view, loaded, guests, date]);

  return (
    <div ref={element} className="reel" aria-hidden="true">
      <div ref={drum} className="reel-drum" />
      <div className="reel-shade" />
      <div className="reel-payline" />
    </div>
  );
}
