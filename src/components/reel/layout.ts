/**
 * The reel's place on the machine, shared by the 3D model and the HTML names.
 * Units are the scene's: the machine is about 10.5 tall.
 */
export const REEL = {
  /** Centre of the window opening. */
  centerY: 6.45,
  /** The plane of the window opening (the glass). The names are laid on this plane. */
  planeZ: 2.0,
  halfWidth: 2.8,
  halfHeight: 1.5,
  drum: { radius: 2.0, z: -0.42, halfLength: 2.78 },
  /** Angle between two names on the drum, in radians. Three names fit the window. */
  STEP: 0.5,
} as const;
