import { gsap } from "gsap";
import { api } from "@/lib/api";
import { requestId } from "@/lib/random";
import { sound } from "@/lib/sound";
import { selectGuests, usePresentation } from "@/store/presentation";
import type { Winner } from "@/types/guests";
import { getReel } from "../reel/registry";
import { motion } from "./motion";

/**
 * Directs the presentation: the entrance, the lever, the spin, the landing and the winner.
 * One draw at a time: a pull is only accepted when the machine is idle.
 */

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How far down the lever the pawl clicks; past it, the pull always completes. */
const DETENT = 0.62;

const IDLE_LIGHTS = { key: 1, environment: 1, reel: 1, sign: 1, spot: 0, warmth: 0, room: 1 };

/** The marquee's resting chase: slow and calm. */
const IDLE_CHASE = 0.32;

let celebration: { fire: () => void; stop: () => void } | null = null;

export function registerCelebration(effects: typeof celebration) {
  celebration = effects;
}

/* ---------------------------------------------------------------- entrance */

/** The machine comes out of the dark: camera arrival, then the practical lights warm up, steadily. */
export function playIntro() {
  const store = usePresentation.getState();
  store.setPhase("intro");
  const fast = reducedMotion();
  const timeline = gsap.timeline({ onComplete: () => usePresentation.getState().setPhase("idle") });
  motion.marquee.speed = fast ? 0.06 : IDLE_CHASE;
  timeline
    .to(motion, { intro: 1, duration: fast ? 0.01 : 3.6, ease: "power3.inOut" }, 0)
    .to(motion.lights, { key: 1, environment: 1, room: 1, duration: fast ? 0.01 : 2.6, ease: "power2.inOut" }, 0)
    .to(motion.marquee, { level: 1, duration: fast ? 0.01 : 1.4, ease: "power2.out" }, fast ? 0 : 2.0)
    .to(motion.lights, { reel: 1, duration: fast ? 0.01 : 1.6, ease: "power2.out" }, fast ? 0 : 1.3)
    .to(motion.lights, { sign: 1, status: 1, duration: fast ? 0.01 : 1.8, ease: "power2.out" }, fast ? 0 : 1.7);
  updateStatus();
}

/* ---------------------------------------------------------------- the draw */

let drag: { startY: number; startProgress: number; travel: number; at: number; moved: boolean } | null = null;
let pending: Promise<{ winner: Winner } | null> | null = null;
let leverTween: gsap.core.Animation | null = null;

function canPull(): string | null {
  const state = usePresentation.getState();
  if (state.phase !== "idle" || state.winner || state.drawerOpen) return "busy";
  if (!state.date || !getReel()) return "busy";
  if (!selectGuests(state).length) return "empty";
  return null;
}

/** Explains why the lever does nothing, without counting anyone on the main screen. */
function refuse(reason: string) {
  if (reason !== "empty") return;
  usePresentation.getState().showToast("Everyone on this date's list has already won. Choose another date or edit the guest list.");
  gentleRefusal();
}

function gentleRefusal() {
  leverTween?.kill();
  leverTween = gsap.timeline()
    .to(motion, { lever: 0.12, duration: 0.16, ease: "power2.out" })
    .to(motion, { lever: 0, duration: 0.5, ease: "back.out(2)" });
}

/** Pulls the handle all the way (keyboard, click, or "Next draw"). */
export function pull() {
  const reason = canPull();
  if (reason) return refuse(reason);
  begin();
  animatePull();
}

function animatePull() {
  const fast = reducedMotion();
  leverTween?.kill();
  leverTween = gsap.timeline()
    /* The spring resists: slow to start, then the pawl gives way at the detent. */
    .to(motion, { lever: DETENT, duration: fast ? 0.15 : 0.42, ease: "power2.in" })
    .call(passDetent)
    .to(motion, { lever: 1, duration: fast ? 0.08 : 0.17, ease: "power1.in" })
    .call(bottomOut);
}

/** The pointer took the knob. */
export function grabLever(clientY: number, travelPixels: number) {
  const reason = canPull();
  if (reason) return refuse(reason);
  begin();
  leverTween?.kill();
  drag = { startY: clientY, startProgress: motion.lever, travel: Math.max(travelPixels, 60), at: performance.now(), moved: false };
}

export function dragLever(clientY: number) {
  if (!drag) return;
  if (Math.abs(clientY - drag.startY) > 4) drag.moved = true;
  const raw = drag.startProgress + (clientY - drag.startY) / drag.travel;
  /* Past the detent the spring is stiffer. */
  const progress = raw <= DETENT ? Math.max(raw, 0) : DETENT + (raw - DETENT) * 0.72;
  const before = motion.lever;
  motion.lever = Math.min(progress, 1);
  if (before < DETENT && motion.lever >= DETENT) passDetent();
  if (motion.lever >= 1) {
    drag = null;
    bottomOut();
  }
}

export function releaseLever() {
  if (!drag) return;
  const tapped = !drag.moved && performance.now() - drag.at < 450;
  drag = null;
  if (tapped) {
    /* A click on the knob pulls the whole way. */
    animatePull();
    return;
  }
  if (motion.lever >= DETENT) {
    /* Past the pawl: the pull completes by itself. */
    leverTween = gsap.timeline()
      .to(motion, { lever: 1, duration: 0.14, ease: "power1.in" })
      .call(bottomOut);
    return;
  }
  /* Let go early: the handle springs back and nothing is drawn. */
  leverTween = gsap.to(motion, { lever: 0, duration: 0.6, ease: "back.out(1.6)", onComplete: () => usePresentation.getState().setPhase("idle") });
}

export function hoverLever(over: boolean) {
  gsap.to(motion, { leverHover: over ? 1 : 0, duration: 0.35, ease: "power2.out", overwrite: true });
}

function begin() {
  sound.start();
  usePresentation.getState().setPhase("drawing");
  pending = null;
}

/** The winner is drawn on the server as the pawl clicks: before the reel moves. */
function passDetent() {
  sound.detent();
  const { date } = usePresentation.getState();
  if (!date || pending) return;
  pending = api.draw(date, requestId()).then(
    (result) => {
      usePresentation.getState().setData(result.state);
      return { winner: result.winner };
    },
    (error: unknown) => {
      usePresentation.getState().showToast(error instanceof Error ? error.message : "The draw could not be made.");
      return null;
    },
  );
}

async function bottomOut() {
  sound.clunk();
  const result = await pending;
  pending = null;
  springBack();
  if (!result || !getReel()) {
    usePresentation.getState().setPhase("idle");
    return;
  }
  spin(result.winner);
}

function springBack() {
  leverTween?.kill();
  leverTween = gsap.to(motion, { lever: 0, duration: reducedMotion() ? 0.3 : 1.05, ease: "back.out(1.15)", delay: 0.08 });
}

function spin(winner: Winner) {
  const fast = reducedMotion();
  motion.status = "luck";
  /* The name is painted now, out of sight, so the plate can change the moment the reel lands. */
  motion.statusName = winner.name;
  gsap.to(motion.lights, { reel: 1.18, sign: 0.9, key: 0.95, status: 1, duration: 0.8, ease: "power2.out", overwrite: true });
  if (!fast) {
    /* The camera moves in on the machine while the reel runs, and stays close for the landing. */
    gsap.to(motion, { push: 1, duration: 1.8, ease: "power2.inOut", overwrite: "auto" });
    gsap.to(motion.marquee, { speed: 1.35, duration: 0.7, ease: "power2.in", overwrite: "auto" });
  }
  getReel()!.spinTo(winner.name, {
    reducedMotion: fast,
    onTick: () => sound.tick(),
    onLand: () => land(winner),
  });
}

function land(winner: Winner) {
  sound.thunk();
  getReel()?.highlight();
  const fast = reducedMotion();
  /* One soft swell of the reel lamp as the drum locks: no flashing. */
  gsap.timeline()
    .to(motion.lights, { reel: 1.42, duration: 0.25, ease: "power2.out" })
    .to(motion.lights, { reel: 1.25, duration: 0.9, ease: "power2.inOut" });
  /* "Good luck" fades out of the plate and the winner's name fades in, a little brighter. */
  gsap.timeline()
    .to(motion.lights, { status: 0, duration: fast ? 0.05 : 0.22, ease: "power2.in" })
    .call(() => { motion.status = "name"; })
    .to(motion.lights, { status: 1.3, duration: fast ? 0.1 : 0.8, ease: "power2.out" });
  gsap.to(motion.marquee, { speed: 0.7, duration: 0.9, ease: "power2.out", overwrite: "auto" });
  gsap.delayedCall(reducedMotion() ? 0.3 : 1.0, () => celebrate(winner));
}

let celebrationTimeline: gsap.core.Timeline | null = null;

/** One cinematic change of light: the room falls away, a spotlight opens over the machine. */
function celebrate(winner: Winner) {
  const store = usePresentation.getState();
  store.setPhase("celebrating");
  store.setWinner(winner);
  sound.fanfare();
  const fast = reducedMotion();
  celebrationTimeline?.kill();
  celebrationTimeline = gsap.timeline()
    /* Warmer, not darker: the room glows red and the marquee lights all come on together. */
    .to(motion.lights, { key: 0.78, environment: 0.75, sign: 1.55, warmth: 1, room: 1.4, duration: fast ? 0.3 : 1.6, ease: "power2.inOut" }, 0)
    .to(motion.marquee, { celebrate: 1, speed: 0.45, duration: fast ? 0.3 : 0.9, ease: "power2.out" }, 0)
    .to(motion.lights, { spot: 1, duration: fast ? 0.3 : 1.4, ease: "power2.out" }, fast ? 0 : 0.2)
    .to(motion, { dim: 0.3, duration: fast ? 0.3 : 1.3, ease: "power2.inOut" }, fast ? 0 : 0.7);
  if (!fast) {
    celebrationTimeline
      .to(motion, { focus: 1, push: 0, duration: 2.6, ease: "power2.inOut" }, 0)
      .to(motion, { ambient: 0.45, duration: 2, ease: "power2.out" }, 0)
      .call(() => celebration?.fire(), undefined, 0.45);
  }
}

/** Back to the machine, ready for the next draw. */
export function closeWinner(next = false) {
  const store = usePresentation.getState();
  if (store.phase !== "celebrating") return;
  celebrationTimeline?.kill();
  store.setWinner(null);
  getReel()?.clearHighlight();
  gsap.to(motion.lights, { ...IDLE_LIGHTS, duration: 1.2, ease: "power2.inOut", overwrite: true });
  gsap.to(motion.marquee, { celebrate: 0, speed: reducedMotion() ? 0.06 : IDLE_CHASE, duration: 1.2, ease: "power2.inOut", overwrite: true });
  /* The plate fades from the winner's name back to its waiting message. */
  gsap.timeline()
    .to(motion.lights, { status: 0, duration: 0.25, ease: "power2.in" })
    .call(updateStatus)
    .to(motion.lights, { status: 1, duration: 0.6, ease: "power2.out" });
  gsap.to(motion, { focus: 0, push: 0, dim: 0, ambient: 1, duration: reducedMotion() ? 0.2 : 1.4, ease: "power3.inOut", overwrite: "auto" });
  gsap.delayedCall(0.25, () => celebration?.stop());
  store.setPhase("idle");
  if (next) gsap.delayedCall(reducedMotion() ? 0.3 : 1.1, pull);
}

/** What the status window on the deck says when the machine is waiting. */
export function updateStatus() {
  const state = usePresentation.getState();
  if (state.phase === "drawing" || state.phase === "celebrating") return;
  motion.status = !state.data ? "none" : selectGuests(state).length ? "pull" : "empty";
}
