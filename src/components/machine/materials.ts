import * as THREE from "three";
import { brushedMap, imperfectionMap, lacquerPeelMap } from "@/lib/three/textures";

/** A restrained palette: burgundy lacquer, black, champagne brass and nickel. */
export const PALETTE = {
  burgundy: "#480b17",
  burgundyDeep: "#33070f",
  black: "#0d0c0e",
  charcoal: "#1b191c",
  brass: "#c4a36f",
  brassPolished: "#d6b886",
  nickel: "#cfd1d4",
  ivory: "#ece4d3",
  ink: "#1c1215",
} as const;

export interface MachineMaterials {
  lacquer: THREE.MeshPhysicalMaterial;
  blackLacquer: THREE.MeshPhysicalMaterial;
  brass: THREE.MeshStandardMaterial;
  brassPolished: THREE.MeshStandardMaterial;
  nickel: THREE.MeshStandardMaterial;
  satinBlack: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  cavity: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  knob: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  maps: { imperfections: THREE.Texture; brushed: THREE.Texture; peel: THREE.Texture };
}

let cached: MachineMaterials | null = null;

/** Created once in the browser and shared by every part of the machine. */
export function machineMaterials(): MachineMaterials {
  if (cached) return cached;
  const imperfections = imperfectionMap();
  const brushed = brushedMap();
  const peel = lacquerPeelMap();
  const repeat = (texture: THREE.Texture, x: number, y = x) => {
    const copy = texture.clone();
    copy.repeat.set(x, y);
    copy.needsUpdate = true;
    return copy;
  };

  /* Lacquer: a deep base coat under a clear coat with the faint orange peel of a sprayed finish. */
  const lacquer = new THREE.MeshPhysicalMaterial({
    color: PALETTE.burgundy,
    roughness: 0.34,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    clearcoatRoughnessMap: repeat(imperfections, 1.6),
    clearcoatNormalMap: repeat(peel, 3),
    clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
    envMapIntensity: 0.9,
  });
  const blackLacquer = lacquer.clone();
  blackLacquer.color.set(PALETTE.black);
  blackLacquer.roughness = 0.34;

  const brass = new THREE.MeshStandardMaterial({
    color: PALETTE.brass, metalness: 1, roughness: 0.34, roughnessMap: repeat(brushed, 2, 1),
  });
  const brassPolished = new THREE.MeshStandardMaterial({
    color: PALETTE.brassPolished, metalness: 1, roughness: 0.2, roughnessMap: repeat(imperfections, 2),
  });
  const nickel = new THREE.MeshStandardMaterial({
    color: PALETTE.nickel, metalness: 1, roughness: 0.14, roughnessMap: repeat(imperfections, 1.4),
  });
  const satinBlack = new THREE.MeshStandardMaterial({ color: "#121113", metalness: 0.25, roughness: 0.5, roughnessMap: repeat(imperfections, 2) });
  const gunmetal = new THREE.MeshStandardMaterial({ color: "#3d3a38", metalness: 0.9, roughness: 0.36, roughnessMap: repeat(brushed, 1, 3) });
  const cavity = new THREE.MeshStandardMaterial({ color: "#060506", roughness: 0.85, metalness: 0 });
  /* The drum's paper carries a little of the reel lamp's light: its emissive follows that lamp. */
  const paper = new THREE.MeshStandardMaterial({
    color: PALETTE.ivory, roughness: 0.9, metalness: 0, emissive: PALETTE.ivory, emissiveIntensity: 0.16,
  });
  const knob = new THREE.MeshPhysicalMaterial({
    color: "#470a16", roughness: 0.24, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: "#5a1420", emissiveIntensity: 0,
  });
  /* The glass shows only its reflections; the names are drawn over it, crisp, in HTML. */
  const glass = new THREE.MeshPhysicalMaterial({
    color: "#ffffff", roughness: 0.04, metalness: 0, transparent: true, opacity: 0.09, depthWrite: false, envMapIntensity: 1.6,
  });

  cached = { lacquer, blackLacquer, brass, brassPolished, nickel, satinBlack, gunmetal, cavity, paper, knob, glass, maps: { imperfections, brushed, peel } };
  return cached;
}
