/**
 * Every animated value of the presentation, in one plain object. GSAP tweens these numbers and the
 * 3D scene reads them each frame, so motion never goes through React state.
 */
export type StatusMessage = "pull" | "luck" | "name" | "empty" | "none";

export const motion = {
  /** 0 → 1: the camera arrives and the machine lights come up. */
  intro: 0,
  /** 0 → 1: the camera's move in for the winner. */
  focus: 0,
  /** 0 → 1: the camera's move in towards the machine while the reel spins. */
  push: 0,
  /** 0 at rest → 1 fully pulled. */
  lever: 0,
  /** 0 → 1 while the pointer is over the lever knob. */
  leverHover: 0,
  /** 0 → 1: the names outside the winning row step back. */
  dim: 0,
  /** Floating objects' speed. */
  ambient: 1,
  lights: {
    /** Key light and environment reflections. */
    key: 0,
    environment: 0,
    /** The lamp inside the reel window. */
    reel: 0,
    /** The backlit sign. */
    sign: 0,
    /** The status window on the deck. */
    status: 0,
    /** The overhead spotlight that opens for the winner. */
    spot: 0,
    /** 0 → 1: rim lights warm up for the winner. */
    warmth: 0,
    /** The glow of the room behind the machine (1 at rest). */
    room: 0,
  },
  /** The bulbs around the crown: a chase that flows outwards from the centre. */
  marquee: {
    /** Overall brightness, 0 → 1. */
    level: 0,
    /** Waves per second. */
    speed: 0.32,
    /** Advanced every frame by the machine. */
    phase: 0,
    /** 0 → 1: from the chase to every bulb lit, breathing. */
    celebrate: 0,
  },
  status: "pull" as StatusMessage,
  /** The name the status window shows when `status` is "name". */
  statusName: "",
};

export type Motion = typeof motion;
