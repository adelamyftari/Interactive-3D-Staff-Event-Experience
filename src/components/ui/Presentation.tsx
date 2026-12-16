"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";
import { api } from "@/lib/api";
import { fontFamily } from "@/lib/three/textures";
import { sound } from "@/lib/sound";
import { usePresentation } from "@/store/presentation";
import { closeWinner, playIntro, pull } from "../animations/director";
import { WinnerReveal } from "../winner/WinnerReveal";
import { Controls } from "./Controls";
import { DateNav } from "./DateNav";
import { GuestPanel } from "./GuestPanel";
import { Masthead } from "./Masthead";
import { ReelOverlay } from "./ReelOverlay";
import { Toast } from "./Toast";

gsap.registerPlugin(useGSAP);

/* WebGL only runs in the browser: the scene is never rendered on the server. */
const Scene = dynamic(() => import("../scene/Scene"), { ssr: false });

const SOUND_KEY = "lucky-staff-next:sound";

/** Waits for the bundled typeface, which the machine's painted signs and the reel both measure. */
async function loadFonts() {
  const family = fontFamily();
  await Promise.all([400, 500, 600, 700, 800].map((weight) => document.fonts.load(`${weight} 64px ${family}`).catch(() => [])));
}

export function Presentation() {
  const [fontsReady, setFontsReady] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [reelReady, setReelReady] = useState(false);
  const data = usePresentation((state) => state.data);
  const loadError = usePresentation((state) => state.loadError);
  const curtain = useRef<HTMLDivElement>(null);
  const introStarted = useRef(false);

  /* Data from this computer's own server, and the typeface, before anything is drawn. */
  useEffect(() => {
    let cancelled = false;
    loadFonts().then(() => !cancelled && setFontsReady(true));
    api.state().then(
      (state) => !cancelled && usePresentation.getState().setData(state),
      (error: unknown) => !cancelled && usePresentation.getState().setLoadError(error instanceof Error ? error.message : String(error)),
    );
    try {
      const soundOn = localStorage.getItem(SOUND_KEY) !== "off";
      usePresentation.getState().setSoundOn(soundOn);
      sound.setEnabled(soundOn);
    } catch {
      /* Sound stays on. */
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const onSceneReady = useCallback(() => setSceneReady(true), []);

  /* Everything is compiled and in place: lift the curtain and bring the machine in. */
  useEffect(() => {
    if (!sceneReady || !reelReady || !data || introStarted.current) return;
    introStarted.current = true;
    playIntro();
    gsap.to(curtain.current, { autoAlpha: 0, duration: 1.4, ease: "power2.inOut", delay: 0.1 });
  }, [sceneReady, reelReady, data]);

  /* Keyboard: Space or Enter pulls, M mutes, Escape steps back. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const state = usePresentation.getState();
      if (event.key === "Escape") {
        if (state.drawerOpen) state.setDrawerOpen(false);
        else if (state.phase === "celebrating") closeWinner();
        return;
      }
      if (state.drawerOpen || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === " " || event.key === "Enter") {
        if (target?.closest("button, a")) return;
        event.preventDefault();
        if (state.phase === "celebrating") closeWinner();
        else pull();
      } else if (event.key.toLowerCase() === "m") {
        const on = !state.soundOn;
        state.setSoundOn(on);
        sound.setEnabled(on);
        try {
          localStorage.setItem(SOUND_KEY, on ? "on" : "off");
        } catch {
          /* Not remembered. */
        }
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="fixed inset-0 overflow-hidden bg-room font-sans text-ink">
      {fontsReady && <Scene onReady={onSceneReady} />}
      {fontsReady && <ReelOverlay onReady={() => setReelReady(true)} />}

      <div className="pointer-events-none fixed inset-0 z-10">
        <Masthead />
        <DateNav />
        <Controls />
      </div>

      <WinnerReveal />
      <GuestPanel />
      <Toast />

      <div ref={curtain} className="fixed inset-0 z-50 flex items-center justify-center bg-room" aria-hidden={!loadError}>
        {loadError ? (
          <div className="max-w-[34rem] px-8 text-center">
            <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-ink-3">The draw cannot start</p>
            <p className="mt-4 text-[22px] leading-snug font-medium">{loadError}</p>
            <button className="quiet-link mt-8 text-[14px] font-semibold" onClick={() => location.reload()}>
              Try again
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}
