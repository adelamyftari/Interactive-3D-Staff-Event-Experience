/** Uniform integer in [0, limit), from the browser's cryptographic generator, without modulo bias. */
export function randomIndex(limit: number): number {
  const range = 2 ** 32;
  const ceiling = range - (range % limit);
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= ceiling);
  return buffer[0] % limit;
}

/** Fisher–Yates with the unbiased generator above. Used for the reel's display order only. */
export function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** A seeded generator, so procedural textures and layouts look the same on every load. Never used for the draw. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const modulo = (value: number, size: number) => ((value % size) + size) % size;
export const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

/** A request id for a draw, so a repeated request can never draw twice. */
export const requestId = () =>
  typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
