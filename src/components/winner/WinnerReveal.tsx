"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useMemo, useRef, useState } from "react";
import { guestDetail } from "@/lib/guests";
import { fontFamily } from "@/lib/three/textures";
import { usePresentation } from "@/store/presentation";
import type { Winner } from "@/types/guests";
import { closeWinner } from "../animations/director";
import { QuietButton } from "../ui/QuietButton";

/** Largest size for the name: on one line if it reads well, else on two balanced lines. */
function fitName(name: string, viewport: { width: number; height: number }) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `760 100px ${fontFamily()}`;
  ctx.letterSpacing = "-3.5px";
  const widthOf = (text: string) => ctx.measureText(text).width / 100;
  const maxWidth = viewport.width * 0.72;
  const single = Math.min(viewport.height * 0.108, maxWidth / widthOf(name));
  const words = name.split(" ");
  if (single >= viewport.height * 0.08 || words.length < 2) return { lines: [name], size: single };
  let best = { lines: [name], width: widthOf(name) };
  for (let split = 1; split < words.length; split++) {
    const lines = [words.slice(0, split).join(" "), words.slice(split).join(" ")];
    const width = Math.max(...lines.map(widthOf));
    if (width < best.width) best = { lines, width };
  }
  const double = Math.min(viewport.height * 0.092, maxWidth / best.width);
  return double > single ? { lines: best.lines, size: double } : { lines: [name], size: single };
}

function useViewport() {
  const [viewport, setViewport] = useState({ width: 1920, height: 1080 });
  useEffect(() => {
    const update = () => setViewport({ width: innerWidth, height: innerHeight });
    update();
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, []);
  return viewport;
}

/**
 * The winner, set large across the lower part of the frame once the camera has settled. The name
 * rises letter by letter in a warm glow, then one slow gold sheen crosses it; nothing flashes.
 */
export function WinnerReveal() {
  const winner = usePresentation((state) => state.winner);
  const date = usePresentation((state) => state.date);
  const [shown, setShown] = useState<{ winner: Winner; date: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const viewport = useViewport();

  /* A new winner is shown at once; the last one stays on screen while it leaves. */
  if (winner && date && shown?.winner.id !== winner.id) setShown({ winner, date });

  useEffect(() => {
    if (winner || !root.current) return;
    const leaving = gsap.to(root.current, { autoAlpha: 0, duration: 0.6, ease: "power2.inOut", onComplete: () => setShown(null) });
    return () => {
      leaving.kill();
    };
  }, [winner, date]);

  const fit = useMemo(() => (shown ? fitName(shown.winner.name, viewport) : null), [shown, viewport]);

  useGSAP(
    () => {
      if (!winner || !shown) return;
      gsap.set(root.current, { autoAlpha: 1 });
      gsap
        .timeline({ delay: 0.5 })
        .from("[data-scrim]", { opacity: 0, duration: 1.6, ease: "power2.inOut" }, 0)
        .from("[data-kicker]", { opacity: 0, y: 10, duration: 1, ease: "power3.out" }, 0.5)
        .from("[data-char]", { yPercent: 115, duration: 1.1, ease: "power4.out", stagger: { each: 0.035, from: "start" } }, 0.62)
        .fromTo("[data-sheen]", { backgroundPosition: "130% 0" }, { backgroundPosition: "-30% 0", duration: 1.8, ease: "power2.inOut" }, 1.5)
        .from("[data-detail]", { opacity: 0, y: 8, duration: 1, ease: "power3.out" }, 1.25)
        .from("[data-action]", { opacity: 0, duration: 0.9, ease: "power2.out", stagger: 0.08 }, 1.6);
    },
    { scope: root, dependencies: [winner?.id, shown?.winner.id] },
  );

  if (!shown || !fit) return null;
  const detail = guestDetail(shown.winner);

  return (
    <div ref={root} className="fixed inset-0 z-20" role="dialog" aria-modal="false" aria-label={`Winner: ${shown.winner.name}`}>
      {/* Scrim and warm glow share one layer, and only over the lower half: the screen above is left untouched. */}
      <div
        data-scrim
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[48vh]"
        style={{
          background:
            "radial-gradient(ellipse 46% 56% at 50% 59%, rgb(190 52 48 / 0.3), rgb(150 30 36 / 0.12) 48%, rgb(120 20 30 / 0) 100%), linear-gradient(to top, rgb(22 5 8 / 0.94) 0%, rgb(22 5 8 / 0.8) 44%, rgb(22 5 8 / 0.3) 75%, rgb(22 5 8 / 0) 100%)",
        }}
      />
      <div className="absolute inset-x-0 bottom-[7.5vh] flex flex-col items-center px-[6vw] text-center">
        <p data-kicker className="flex items-center gap-[1.1vw] text-[min(1.5vh,0.85vw)] font-semibold tracking-[0.22em] text-brass uppercase">
          <span aria-hidden className="h-px w-[3.2vw] bg-gradient-to-r from-transparent to-brass/70" />
          Winner
          <span aria-hidden className="h-px w-[3.2vw] bg-gradient-to-l from-transparent to-brass/70" />
        </p>
        <h2
          aria-label={shown.winner.name}
          className="mt-[2.6vh] font-[740] tracking-[-0.03em] text-[#f7ebd3]"
          /* Kerning off: the letters are set one by one, and the sheen copy must match them exactly. */
          style={{ fontSize: `${fit.size.toFixed(1)}px`, lineHeight: 1.02, fontKerning: "none", textShadow: "0 0 0.4em rgb(255 170 110 / 0.22), 0 0.04em 0.12em rgb(20 4 6 / 0.6)" }}
        >
          {fit.lines.map((line) => (
            <span key={line} className="relative block overflow-hidden pb-[0.08em]">
              <span data-name aria-hidden className="block whitespace-nowrap">
                {[...line].map((char, index) => (
                  <span key={index} data-char className="inline-block whitespace-pre">
                    {char}
                  </span>
                ))}
              </span>
              {/* One slow pass of light across the letters, drawn by a copy of the line clipped to its text. */}
              <span
                data-sheen
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 block whitespace-nowrap text-transparent"
                style={{
                  backgroundImage: "linear-gradient(100deg, rgb(255 236 190 / 0) 38%, rgb(255 224 160 / 0.95) 48%, rgb(255 250 235 / 1) 50%, rgb(232 180 100 / 0.9) 53%, rgb(255 236 190 / 0) 62%)",
                  backgroundSize: "260% 100%",
                  backgroundPosition: "130% 0",
                  backgroundRepeat: "no-repeat",
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  textShadow: "none",
                }}
              >
                {line}
              </span>
            </span>
          ))}
        </h2>
        {detail && (
          <p data-detail className="mt-[2vh] text-[min(2vh,1.12vw)] font-medium tracking-[0.01em] text-ink-2">
            {detail}
          </p>
        )}
        <div className="mt-[4.6vh] flex items-center gap-[1.6vw] text-[min(1.3vh,0.74vw)] font-semibold tracking-[0.18em] uppercase">
          <QuietButton data-action className="winner-action is-primary" onClick={() => closeWinner(true)}>
            Next draw
          </QuietButton>
          <QuietButton data-action className="winner-action" onClick={() => closeWinner()}>
            Close
          </QuietButton>
        </div>
      </div>
    </div>
  );
}
