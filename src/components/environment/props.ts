import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { lathe } from "@/lib/three/geometry";
import { canvasTexture, guilloche, normalMapFrom } from "@/lib/three/textures";
import { machineMaterials } from "../machine/materials";

/**
 * Coins, poker chips and dice: real geometry with engraved, inset and inlaid detail from normal
 * maps. Each kind is one geometry and one material, so a whole layer is one instanced draw call.
 */

export interface Prop {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

export interface Props {
  coin: Prop & { tints: THREE.Color[] };
  chips: Prop[];
  dice: Prop[];
}

let cached: Props | null = null;

export function props(): Props {
  if (cached) return cached;
  cached = { coin: coin(), chips: chipStyles(), dice: diceStyles() };
  return cached;
}

/** A coin of radius 1 lying in the xz plane: raised rim, engraved rosette on both faces. */
function coin(): Props["coin"] {
  const geometry = lathe([
    [0, -0.075], [0.8, -0.075], [0.84, -0.095], [0.95, -0.095], [1, -0.065],
    [1, 0.065], [0.95, 0.095], [0.84, 0.095], [0.8, 0.075], [0, 0.075],
  ], 56);
  /* Faces take the texture straight from above, so the rosette is round. */
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) * 0.5 + 0.5, position.getZ(i) * 0.5 + 0.5);
  geometry.computeVertexNormals();

  const normalMap = normalMapFrom(512, 512, (ctx, size) => {
    const c = size / 2;
    ctx.strokeStyle = "#fff";
    guilloche(ctx, c, c, size * 0.36, { petals: 22, rings: 10, line: 2.4 });
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.405, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(c + Math.cos(angle) * size * 0.442, c + Math.sin(angle) * size * 0.442, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { strength: 2.4, soften: 1 });
  const { maps } = machineMaterials();
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 1, roughness: 0.27, roughnessMap: maps.imperfections, normalMap });
  const tints = ["#d4b47e", "#c29a5e", "#e0c79a", "#c9cbce"].map((hex) => new THREE.Color(hex));
  return { geometry, material, tints };
}

/** Clay chips: an edge with inlaid stripes and a face with a printed inlay ring. */
function chipStyles(): Prop[] {
  const styles = [
    { base: "#5b0f1e", stripe: "#ece4d3", inlay: "#ece4d3", ink: "#5b0f1e" },
    { base: "#141215", stripe: "#c4a36f", inlay: "#c4a36f", ink: "#141215" },
    { base: "#ebe3d2", stripe: "#5b0f1e", inlay: "#5b0f1e", ink: "#ebe3d2" },
  ];
  const geometry = new THREE.CylinderGeometry(1, 1, 0.2, 64, 1);
  return styles.map(({ base, stripe, inlay, ink }) => {
    const edge = canvasTexture(512, 32, (ctx, width, height) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = stripe;
      for (let i = 0; i < 8; i++) ctx.fillRect((i / 8) * width, 0, width / 22, height);
    });
    const face = canvasTexture(512, 512, (ctx, size) => {
      const c = size / 2;
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = stripe;
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate((i / 8) * Math.PI * 2);
        ctx.fillRect(-size * 0.04, -size * 0.5, size * 0.08, size * 0.12);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(c, c, size * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = inlay;
      ctx.fill();
      ctx.strokeStyle = ink;
      guilloche(ctx, c, c, size * 0.24, { petals: 12, rings: 5, line: 2 });
    });
    const side = new THREE.MeshStandardMaterial({ map: edge, roughness: 0.55, metalness: 0 });
    const top = new THREE.MeshStandardMaterial({ map: face, roughness: 0.5, metalness: 0 });
    return { geometry, material: [side, top, top] };
  });
}

/** Precision dice with inset pips: one material per style, faces from a 3 × 2 atlas. */
function diceStyles(): Prop[] {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 5, 0.13);
  /* RoundedBoxGeometry keeps BoxGeometry's six face groups: each face samples its own atlas cell. */
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  const faceOrder = [3, 4, 1, 6, 2, 5];
  for (const [face, group] of geometry.groups.entries()) {
    const cell = faceOrder[face] - 1;
    const column = cell % 3;
    const row = Math.floor(cell / 3);
    for (let i = group.start; i < group.start + group.count; i++) {
      const index = geometry.index ? geometry.index.getX(i) : i;
      const u = THREE.MathUtils.clamp(uv.getX(index), 0, 1);
      const v = THREE.MathUtils.clamp(uv.getY(index), 0, 1);
      uv.setXY(index, (column + u) / 3, (row + v) / 2);
    }
  }
  geometry.clearGroups();

  const pips = (cellSize: number, draw: (x: number, y: number, r: number) => void) => {
    const layout: Record<number, [number, number][]> = {
      1: [[0.5, 0.5]],
      2: [[0.28, 0.28], [0.72, 0.72]],
      3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
      5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
      6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
    };
    for (let value = 1; value <= 6; value++) {
      const column = (value - 1) % 3;
      /* Canvas rows run downwards; texture rows upwards. */
      const row = 1 - Math.floor((value - 1) / 3);
      for (const [x, y] of layout[value]) draw((column + x) * cellSize, (row + y) * cellSize, cellSize * (value === 1 ? 0.11 : 0.085));
    }
  };
  const cell = 256;
  const normalMap = normalMapFrom(cell * 3, cell * 2, (ctx) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cell * 3, cell * 2);
    ctx.fillStyle = "#000";
    pips(cell, (x, y, r) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }, { strength: 2.6, soften: 2.5 });

  return [
    { body: "#ebe3d2", pip: "#5b0f1e" },
    { body: "#4a0c18", pip: "#ece4d3" },
  ].map(({ body, pip }) => {
    const map = canvasTexture(cell * 3, cell * 2, (ctx, width, height) => {
      ctx.fillStyle = body;
      ctx.fillRect(0, 0, width, height);
      pips(cell, (x, y, r) => {
        const gradient = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        gradient.addColorStop(0, pip);
        gradient.addColorStop(1, new THREE.Color(pip).multiplyScalar(0.55).getStyle());
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    const material = new THREE.MeshPhysicalMaterial({ map, normalMap, roughness: 0.32, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    return { geometry, material };
  });
}
