"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";
import { toggleFullscreen } from "@/lib/fullscreen";
import { sound } from "@/lib/sound";
import { usePresentation } from "@/store/presentation";
import { QuietButton } from "./QuietButton";

/** Small words in the corners: a hint for the presenter, and the few controls the evening needs. */
export function Controls() {
  const root = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  const phase = usePresentation((state) => state.phase);
  const soundOn = usePresentation((state) => state.soundOn);
  const setSoundOn = usePresentation((state) => state.setSoundOn);
  const setDrawerOpen = usePresentation((state) => state.setDrawerOpen);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  useGSAP(
    () => {
      if (phase !== "intro") return;
      gsap.from("[data-control]", { opacity: 0, duration: 1.2, ease: "power2.out", stagger: 0.07, delay: 2.2 });
    },
    { scope: root, dependencies: [phase] },
  );

  /* The hint steps aside while the machine is busy. */
  useGSAP(() => {
    gsap.to(hint.current, { opacity: phase === "idle" ? 1 : 0, duration: phase === "idle" ? 1.2 : 0.4, ease: "power2.out", delay: phase === "idle" ? 0.4 : 0 });
  }, [phase]);

  const toggleSound = () => {
    const on = !soundOn;
    setSoundOn(on);
    sound.setEnabled(on);
    try {
      localStorage.setItem("lucky-staff-next:sound", on ? "on" : "off");
    } catch {
      /* Not remembered. */
    }
  };

  const label = "text-[min(1.4vh,0.8vw)] font-semibold tracking-[0.03em]";

  return (
    <div ref={root} style={{ visibility: phase === "loading" ? "hidden" : "visible" }}>
      <p ref={hint} data-control className={`absolute bottom-[4.8vh] left-[3.6vw] ${label} text-ink-3`} style={{ opacity: 0 }}>
        Pull the lever <span className="text-ink-3/60">or press Space</span>
      </p>
      <div className="absolute right-[3.6vw] bottom-[4.8vh] flex items-center gap-[2.2vw]">
        <QuietButton data-control className={label} aria-pressed={!soundOn} onClick={toggleSound}>
          {soundOn ? "Sound on" : "Sound off"}
        </QuietButton>
        <QuietButton data-control className={label} onClick={() => void toggleFullscreen()}>
          {fullscreen ? "Exit full screen" : "Full screen"}
        </QuietButton>
        <QuietButton data-control className={label} disabled={phase !== "idle"} onClick={() => setDrawerOpen(true)}>
          Guest list
        </QuietButton>
      </div>
    </div>
  );
}
