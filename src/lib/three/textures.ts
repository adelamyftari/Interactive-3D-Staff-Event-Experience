import * as THREE from "three";
import { seeded } from "../random";

/**
 * Procedural surface textures, generated once in the browser: no image files to load, and the
 * same result on every start. Kept small (256–512 px): they only add fine variation.
 */

/** The page's text face, read from the CSS variable set by next/font. */
export function fontFamily(): string {
  if (typeof document === "undefined") return "sans-serif";
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-manrope").trim();
  return family ? `${family}, "Segoe UI", sans-serif` : '"Segoe UI", sans-serif';
}

export function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  return { canvas, ctx };
}

export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void, { color = true, repeat = false, anisotropy = 8 } = {}) {
  const { canvas, ctx } = createCanvas(width, height);
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Smooth value noise, tileable over `period` lattice cells. */
function valueNoise(period: number, random: () => number) {
  const lattice = Float32Array.from({ length: period * period }, random);
  const at = (x: number, y: number) => lattice[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
    const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
    return top + (bottom - top) * sy;
  };
}

/** Grey-scale fractal noise in 0..1, tileable. */
export function fbm(size: number, { seed, cells = 4, octaves = 4 }: { seed: number; cells?: number; octaves?: number }) {
  const random = seeded(seed);
  const layers = Array.from({ length: octaves }, (_, octave) => ({
    noise: valueNoise(cells << octave, random),
    scale: (cells << octave) / size,
    weight: 0.5 ** octave,
  }));
  const total = layers.reduce((sum, layer) => sum + layer.weight, 0);
  const values = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let value = 0;
      for (const layer of layers) value += layer.noise(x * layer.scale, y * layer.scale) * layer.weight;
      values[y * size + x] = value / total;
    }
  }
  return values;
}

function greyTexture(size: number, values: Float32Array) {
  const { canvas, ctx } = createCanvas(size, size);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(Math.min(Math.max(values[i], 0), 1) * 255);
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Roughness variation: broad smudges and a few fine hairline scratches, between 0.7 and 1. */
export function imperfectionMap() {
  const size = 512;
  const values = fbm(size, { seed: 11, cells: 3, octaves: 5 }).map((v) => 0.84 + (v - 0.5) * 0.24);
  const random = seeded(7);
  for (let i = 0; i < 60; i++) {
    let x = random() * size;
    let y = random() * size;
    const angle = random() * Math.PI * 2;
    const length = 20 + random() * 110;
    const depth = 0.06 + random() * 0.1;
    for (let s = 0; s < length; s++) {
      x += Math.cos(angle);
      y += Math.sin(angle);
      const index = (Math.floor(y) & (size - 1)) * size + (Math.floor(x) & (size - 1));
      values[index] = Math.min(1, values[index] + depth);
    }
  }
  return greyTexture(size, values.map((v) => Math.min(Math.max(v, 0.7), 1)));
}

/** Fine horizontal streaks for brushed metal, as a roughness map. */
export function brushedMap() {
  const size = 512;
  const random = seeded(23);
  const values = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = 0.82 + (random() - 0.5) * 0.16;
    for (let x = 0; x < size; x++) values[y * size + x] = row;
  }
  for (let i = 0; i < 1200; i++) {
    const y = Math.floor(random() * size);
    const start = Math.floor(random() * size);
    const length = 30 + random() * 260;
    const shift = (random() - 0.5) * 0.22;
    for (let s = 0; s < length; s++) {
      const index = y * size + ((start + s) & (size - 1));
      values[index] = Math.min(Math.max(values[index] + shift, 0.6), 1);
    }
  }
  return greyTexture(size, values);
}

/** Writes tangent-space normals (OpenGL convention, +y up) for a height field into RGBA bytes. */
function heightToNormals(heights: Float32Array, width: number, height: number, strength: number, out: Uint8ClampedArray) {
  const at = (x: number, y: number) => heights[Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const length = Math.hypot(nx, ny, 1);
      const i = (y * width + x) * 4;
      out[i] = (nx / length) * 127.5 + 127.5;
      out[i + 1] = (ny / length) * 127.5 + 127.5;
      out[i + 2] = (1 / length) * 127.5 + 127.5;
      out[i + 3] = 255;
    }
  }
}

/** The faint orange peel of sprayed lacquer, as a clearcoat normal map. */
export function lacquerPeelMap() {
  const size = 256;
  const values = fbm(size, { seed: 31, cells: 16, octaves: 2 });
  const { canvas, ctx } = createCanvas(size, size);
  const image = ctx.createImageData(size, size);
  heightToNormals(values, size, size, 1.1, image.data);
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Draws a height map with `draw` (white is high), softens it and returns the normal map. */
export function normalMapFrom(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void, { strength = 3, soften = 1.2, repeat = false } = {}) {
  const { canvas, ctx } = createCanvas(width, height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.filter = soften ? `blur(${soften}px)` : "none";
  draw(ctx, width, height);
  ctx.filter = "none";
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const heights = new Float32Array(width * height);
  for (let i = 0; i < heights.length; i++) heights[i] = pixels[i * 4] / 255;
  const image = ctx.createImageData(width, height);
  heightToNormals(heights, width, height, strength, image.data);
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Letter-spaced text, kept centred when the canvas is centre-aligned. */
export function drawSpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, { size, weight = 700, spacing = 0, family = fontFamily(), maxWidth }: { size: number; weight?: number; spacing?: number; family?: string; maxWidth?: number }) {
  let px = size;
  const set = (value: number) => {
    ctx.font = `${weight} ${value}px ${family}`;
    ctx.letterSpacing = `${spacing * value}px`;
    return ctx.measureText(text).width;
  };
  if (maxWidth) {
    const width = set(px);
    if (width > maxWidth) px = Math.floor((px * maxWidth) / width);
  }
  set(px);
  const offset = ctx.textAlign === "center" ? (spacing * px) / 2 : 0;
  ctx.fillText(text, x + offset, y);
  ctx.letterSpacing = "0px";
  return px;
}

/** Engine-turned (guilloché) rosette: the face of a coin or the inlay of a chip. */
export function guilloche(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, { petals = 18, rings = 9, line = 1.6 } = {}) {
  ctx.lineWidth = line;
  for (let ring = 0; ring < rings; ring++) {
    const base = radius * (0.25 + (0.75 * ring) / rings);
    ctx.beginPath();
    for (let step = 0; step <= 360; step++) {
      const angle = (step / 360) * Math.PI * 2;
      const r = base + Math.sin(angle * petals + ring * 0.7) * radius * 0.035;
      ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    }
    ctx.stroke();
  }
}
