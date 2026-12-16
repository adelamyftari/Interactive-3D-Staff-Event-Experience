"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useRef } from "react";
import { navDate } from "@/lib/guests";
import { usePresentation } from "@/store/presentation";

/** The party dates, and nothing else: "16 DEC  17 DEC  18 DEC". A hairline slides under the chosen one. */
export function DateNav() {
  const root = useRef<HTMLElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const dates = usePresentation((state) => state.data?.dates);
  const date = usePresentation((state) => state.date);
  const phase = usePresentation((state) => state.phase);
  const selectDate = usePresentation((state) => state.selectDate);
  const locked = phase !== "idle";
  const placed = useRef(false);

  useGSAP(
    () => {
      const current = root.current?.querySelector<HTMLElement>(`[data-date="${date}"]`);
      if (!current || !marker.current) return;
      const target = { x: current.offsetLeft, width: current.offsetWidth };
      if (!placed.current) {
        gsap.set(marker.current, target);
        placed.current = true;
      } else {
        gsap.to(marker.current, { ...target, duration: 0.7, ease: "power3.inOut" });
      }
    },
    { scope: root, dependencies: [date, dates] },
  );

  useGSAP(
    () => {
      if (phase !== "intro") return;
      gsap.from("[data-date], [data-marker]", { opacity: 0, y: -6, duration: 1, ease: "power2.out", stagger: 0.08, delay: 1.5 });
    },
    { scope: root, dependencies: [phase] },
  );

  if (!dates?.length) return null;

  return (
    <nav ref={root} aria-label="Party date" className="pointer-events-auto absolute top-[5.1vh] right-[3.6vw]" style={{ visibility: phase === "loading" ? "hidden" : "visible" }}>
      <ul className="relative flex gap-[2.1vw]">
        {dates.map((value) => {
          const selected = value === date;
          return (
            <li key={value}>
              <button
                type="button"
                data-date={value}
                aria-current={selected ? "date" : undefined}
                disabled={locked && !selected}
                onClick={() => selectDate(value)}
                className={`py-[0.9vh] pl-[0.16em] text-[min(1.6vh,0.92vw)] font-semibold tracking-[0.16em] tabular-nums transition-colors duration-500 ${
                  selected ? "text-[#f3e3c3]" : "text-ink-3 hover:text-ink-2 disabled:hover:text-ink-3"
                }`}
              >
                {navDate(value)}
              </button>
            </li>
          );
        })}
        <span ref={marker} data-marker aria-hidden="true" className="absolute bottom-0 left-0 h-px bg-brass/80" style={{ width: 0 }} />
      </ul>
    </nav>
  );
}
