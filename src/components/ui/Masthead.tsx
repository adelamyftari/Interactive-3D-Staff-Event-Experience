"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useRef } from "react";
import { usePresentation } from "@/store/presentation";

/** The title: set like a magazine masthead, two weights of one face, no tracking tricks. */
export function Masthead() {
  const root = useRef<HTMLElement>(null);
  const phase = usePresentation((state) => state.phase);
  const shown = phase !== "loading";

  useGSAP(
    () => {
      if (!shown) return;
      gsap.from("[data-line]", { yPercent: 105, duration: 1.4, ease: "power4.out", stagger: 0.09, delay: 0.9 });
    },
    { scope: root, dependencies: [shown] },
  );

  return (
    <header
      ref={root}
      className="absolute top-[4.6vh] left-[3.6vw] transition-opacity duration-700"
      style={{ visibility: shown ? "visible" : "hidden" }}
    >
      <h1 className="text-[min(5vh,2.85vw)] leading-[0.96] tracking-[-0.035em] [text-shadow:0_0.05em_0.3em_rgb(20_4_6/0.5)]">
        <span className="block overflow-hidden pb-[0.06em]">
          <span data-line className="block font-[300] text-ink-2">
            Lucky
          </span>
        </span>
        <span className="block overflow-hidden pb-[0.06em]">
          <span data-line className="block font-[700]">
            Staff Member
          </span>
        </span>
      </h1>
    </header>
  );
}
