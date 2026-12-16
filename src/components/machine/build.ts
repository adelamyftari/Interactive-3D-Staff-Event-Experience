import * as THREE from "three";
import { extrude, extrudeProfile, frameShape, lathe, merge, roundedBox, roundedRect } from "@/lib/three/geometry";
import { canvasTexture, drawSpacedText, fontFamily, normalMapFrom } from "@/lib/three/textures";
import { seeded } from "@/lib/random";
import type { StatusMessage } from "../animations/motion";
import { REEL } from "../reel/layout";
import { props } from "../environment/props";
import { machineMaterials, type MachineMaterials } from "./materials";
import { buildMarquee, socketGeometry, type Marquee } from "./marquee";

/**
 * The slot machine, built from real geometry: bevelled lacquer sections, a polished nickel bezel,
 * a backlit glass sign under a sunburst crown, a payout tray and a side lever. Fixed parts are
 * merged by material, so the whole cabinet is about a dozen draw calls.
 *
 * Units: the cabinet is about 10.8 tall, standing on y = 0, facing +z.
 */

export const MACHINE = {
  height: 10.8,
  width: 8.6,
  /** Where the lever turns. */
  leverPivot: new THREE.Vector3(4.46, 6.45, 0.2),
  leverLength: 2.5,
  leverRest: -0.1,
  leverPulled: 1.55,
} as const;

export interface MachineParts {
  group: THREE.Group;
  drum: THREE.Mesh;
  signMaterial: THREE.MeshStandardMaterial;
  status: { material: THREE.MeshStandardMaterial; textures: Record<StatusMessage, THREE.Texture>; paintName: (name: string) => void };
  marquee: Marquee;
  lever: { pivot: THREE.Group; hitGeometry: THREE.BufferGeometry };
}

/** Collects geometry by material and merges it into one mesh per material. */
class Batch {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, position?: [number, number, number], matrix?: THREE.Matrix4) {
    if (matrix) geometry.applyMatrix4(matrix);
    if (position) geometry.translate(...position);
    const list = this.parts.get(material) ?? [];
    list.push(geometry);
    this.parts.set(material, list);
  }

  build(group: THREE.Group) {
    for (const [material, geometries] of this.parts) {
      const mesh = new THREE.Mesh(merge(geometries), material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
}

const rr = (width: number, height: number, radius: number, x = 0, y = 0) => {
  const shape = roundedRect(new THREE.Shape(), width, height, radius);
  if (x || y) return new THREE.Shape(shape.getPoints(24).map((point) => point.add(new THREE.Vector2(x, y))));
  return shape;
};

/** The crown's outline: vertical sides, then a shallow circular arc. Base on y = 0. */
function archShape(width: number, side: number, apex: number, inset = 0): THREE.Shape {
  const half = width / 2;
  const sagitta = apex - side;
  const radius = (half * half + sagitta * sagitta) / (2 * sagitta);
  const centerY = apex - radius;
  const shape = new THREE.Shape();
  const r = radius - inset;
  const h = half - inset;
  const startAngle = Math.acos(h / r);
  shape.moveTo(-h, inset);
  shape.lineTo(h, inset);
  shape.lineTo(h, centerY + r * Math.sin(startAngle));
  shape.absarc(0, centerY, r, startAngle, Math.PI - startAngle, false);
  shape.lineTo(-h, inset);
  return shape;
}

export function buildMachine(): MachineParts {
  const materials = machineMaterials();
  const { lacquer, blackLacquer, brass, brassPolished, nickel, satinBlack, gunmetal, cavity } = materials;
  const group = new THREE.Group();
  const batch = new Batch();

  /* ---------------------------------------------------------- plinth and lower cabinet */
  batch.add(satinBlack, extrude(rr(8.6, 0.5, 0.06), 4.9, 0.08, 3), [0, 0.25, 0]);
  batch.add(cavity, extrude(rr(7.8, 0.14, 0.02), 4.3, 0.02, 1), [0, 0.57, 0]);
  batch.add(lacquer, extrude(rr(8.0, 3.2, 0.1), 4.5, 0.3, 6), [0, 2.22, 0]);

  /* Payout tray: a dark metal cup in a dark pocket, with nickel ends and coins in it. */
  batch.add(cavity, roundedBox(4.15, 1.0, 0.12, 0.16), [0, 1.45, 2.21]);
  const cup: [number, number][] = [[0, 0.55], [0, 0], [0.62, 0], [0.8, 0.3], [0.74, 0.36], [0.62, 0.1], [0.08, 0.1], [0.08, 0.55]];
  batch.add(gunmetal, extrudeProfile(cup, 4.0, 0.02), [0, 0.98, 2.2]);
  for (const side of [-1, 1]) {
    batch.add(nickel, extrudeProfile([[0, 0], [0.62, 0], [0.8, 0.3], [0.74, 0.38], [0, 0.55]], 0.08, 0.015), [side * 2.02, 0.98, 2.2]);
  }

  /* Fluted grille in a black lacquer panel with a fine brass frame. */
  batch.add(blackLacquer, roundedBox(6.5, 1.5, 0.08, 0.08, 0.02), [0, 2.92, 2.27]);
  batch.add(brass, extrude(frameShape({ width: 6.72, height: 1.72, radius: 0.12 }, { width: 6.5, height: 1.5, radius: 0.08 }), 0.07, 0.02, 2), [0, 2.92, 2.3]);
  for (let i = 0; i < 24; i++) {
    batch.add(gunmetal, new THREE.CylinderGeometry(0.07, 0.07, 1.38, 12, 1), [-2.99 + i * 0.26, 2.92, 2.3]);
  }
  for (const side of [-1, 1]) {
    batch.add(nickel, new THREE.CylinderGeometry(0.05, 0.05, 2.9, 16, 1), [side * 3.91, 2.22, 2.16]);
  }

  /* ---------------------------------------------------------- deck */
  batch.add(blackLacquer, extrudeProfile([[-2.0, 3.82], [2.6, 3.82], [2.82, 3.96], [2.82, 4.06], [2.32, 4.56], [-2.0, 4.56]], 8.2, 0.04));
  batch.add(brass, roundedBox(8.24, 0.11, 0.08, 0.035, 0.03, 5), [0, 4.01, 2.82]);
  /* Thick enough to stay a continuous line on screen; thinner lips break into dashes. */
  batch.add(brass, roundedBox(8.2, 0.07, 0.07, 0.02, 0.015), [0, 4.565, 2.32]);

  /* Things set into the slope: the status window and the coin entry. */
  const slope = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 4.31 + 0.012 * Math.SQRT1_2, 2.57 + 0.012 * Math.SQRT1_2),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 4, 0, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const onSlope = (x: number, z = 0) => new THREE.Matrix4().makeTranslation(x, 0, z).premultiply(slope);
  batch.add(brassPolished, extrude(frameShape({ width: 5.5, height: 0.62, radius: 0.07 }, { width: 5.3, height: 0.46, radius: 0.05 }), 0.04, 0.012, 2), undefined, onSlope(0, 0.01));
  batch.add(nickel, roundedBox(0.56, 0.34, 0.05, 0.05, 0.015), undefined, onSlope(-3.48, 0.01));
  batch.add(cavity, roundedBox(0.26, 0.05, 0.03, 0.012, 0.008), undefined, onSlope(-3.48, 0.03));

  const status = statusWindow();
  const statusMesh = new THREE.Mesh(new THREE.PlaneGeometry(STATUS_SIZE.width, STATUS_SIZE.height), status.material);
  statusMesh.applyMatrix4(onSlope(0, 0.004));
  group.add(statusMesh);

  /* ---------------------------------------------------------- reel section */
  const { centerY } = REEL;
  const body = rr(7.7, 3.86, 0.12);
  /* The bevel also grows the opening, so it is drawn only a little larger than the bezel's own opening. */
  body.holes.push(roundedRect(new THREE.Path(), 5.72, 3.12, 0.18).getPoints(24).reduce((path, point, index) => {
    const shifted = point.add(new THREE.Vector2(0, centerY - 6.49));
    if (index === 0) path.moveTo(shifted.x, shifted.y);
    else path.lineTo(shifted.x, shifted.y);
    return path;
  }, new THREE.Path()));
  batch.add(lacquer, extrude(body, 4.1, 0.1, 5), [0, 6.49, 0]);
  batch.add(cavity, extrude(frameShape({ width: 6.1, height: 3.5, radius: 0.24 }, { width: 5.6, height: 3.0, radius: 0.14 }), 1.0, 0.005, 1), [0, centerY, 1.5]);
  batch.add(nickel, extrude(frameShape({ width: 6.42, height: 3.82, radius: 0.34 }, { width: 5.6, height: 3.0, radius: 0.14 }), 0.32, 0.1, 6), [0, centerY, 2.12]);
  for (const side of [-1, 1]) {
    batch.add(nickel, new THREE.CylinderGeometry(0.05, 0.05, 3.3, 16, 1), [side * 3.77, 6.49, 1.97]);
  }

  const { radius, z, halfLength } = REEL.drum;
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, halfLength * 2 + 0.16, 72, 1, true).rotateZ(Math.PI / 2), materials.paper);
  drum.position.set(0, centerY, z);
  drum.receiveShadow = true;
  group.add(drum);

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(REEL.halfWidth * 2, REEL.halfHeight * 2), materials.glass);
  glass.position.set(0, centerY, REEL.planeZ + 0.02);
  glass.renderOrder = 2;
  group.add(glass);

  /* ---------------------------------------------------------- cornice and crown */
  batch.add(brass, extrude(rr(7.95, 0.22, 0.04), 4.32, 0.06, 3), [0, 8.53, 0]);
  batch.add(blackLacquer, extrude(rr(7.5, 0.2, 0.04), 3.9, 0.06, 3), [0, 8.74, 0]);

  const crownCap = lacquer.clone();
  crownCap.normalMap = sunburstNormalMap();
  crownCap.normalScale.set(0.55, 0.55);
  const crown = new THREE.Mesh(extrude(archShape(7.1, 0.7, 1.95), 3.0, 0.22, 6, 48), [crownCap, lacquer]);
  crown.position.set(0, 8.84, 0.3);
  crown.castShadow = crown.receiveShadow = true;
  group.add(crown);

  const trim = archShape(7.1, 0.7, 1.95, 0.25);
  trim.holes.push(new THREE.Path(archShape(7.1, 0.7, 1.95, 0.33).getPoints(64)));
  batch.add(nickel, extrude(trim, 0.04, 0.01, 1, 64), [0, 8.84, 1.82]);

  /* Marquee bulbs on the arch trim and the cornice, each in a small brass socket. */
  const marquee = buildMarquee();
  const socket = socketGeometry();
  for (const position of marquee.sockets) batch.add(brass, socket.clone(), [position.x, position.y, position.z - 0.045]);
  group.add(marquee.bulbs);

  batch.add(brassPolished, extrude(frameShape({ width: 4.8, height: 1.08, radius: 0.12 }, { width: 4.6, height: 0.88, radius: 0.08 }), 0.06, 0.018, 3), [0, 9.36, 1.83]);
  const signMaterial = signGlass();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.88), signMaterial);
  sign.position.set(0, 9.36, 1.812);
  group.add(sign);

  /* ---------------------------------------------------------- lever and tray coins */
  /* The lever's moving part is placed in the scene by the component, which also makes it interactive. */
  const lever = buildLever(materials, batch);
  group.add(trayCoins());

  batch.build(group);
  return { group, drum, signMaterial, status, lever, marquee };
}

/* ---------------------------------------------------------------- parts */

function buildLever(materials: MachineMaterials, batch: Batch) {
  const { brass, brassPolished, nickel, knob } = materials;
  const { leverPivot: p, leverLength } = MACHINE;
  /* Mounting, fixed to the side: a turned brass escutcheon and a nickel hub. */
  batch.add(brass, lathe([[0, 0], [0.6, 0], [0.64, 0.03], [0.62, 0.08], [0.48, 0.11], [0.3, 0.12], [0, 0.12]], 48).rotateZ(-Math.PI / 2), [3.85, p.y, p.z]);
  batch.add(nickel, new THREE.CylinderGeometry(0.27, 0.3, 0.46, 40).rotateZ(Math.PI / 2), [4.17, p.y, p.z]);

  const pivot = new THREE.Group();
  pivot.position.copy(p);
  pivot.rotation.x = MACHINE.leverRest;
  const arm = merge([
    new THREE.CylinderGeometry(0.21, 0.21, 0.16, 36).rotateZ(Math.PI / 2),
    new THREE.CylinderGeometry(0.072, 0.095, leverLength, 28).translate(0, leverLength / 2, 0),
  ]);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    /* No shadow: the shadow map is drawn once, and a moving lever would leave its shadow behind. */
    mesh.castShadow = false;
    pivot.add(mesh);
    return mesh;
  };
  add(arm, nickel);
  add(lathe([[0.08, 0], [0.12, 0.02], [0.12, 0.16], [0.1, 0.2]], 28).translate(0, leverLength - 0.04, 0), brassPolished);
  add(new THREE.SphereGeometry(0.42, 48, 32).translate(0, leverLength + 0.5, 0), knob);
  /* A generous invisible target, so the knob is easy to take with a mouse or a finger. */
  const hitGeometry = new THREE.SphereGeometry(0.85, 12, 8).translate(0, leverLength + 0.35, 0);
  return { pivot, hitGeometry };
}

function trayCoins() {
  const { coin } = props();
  const count = 74;
  const mesh = new THREE.InstancedMesh(coin.geometry, coin.material, count);
  const random = seeded(17);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const spread = Math.sqrt(-2 * Math.log(1 - random() * 0.999)) * Math.cos(random() * Math.PI * 2);
    const x = THREE.MathUtils.clamp(spread * 0.8, -1.85, 1.85);
    const pile = 0.24 * Math.exp(-x * x * 0.8);
    dummy.position.set(x, 0.98 + 0.13 + random() * pile, 2.2 + 0.18 + random() * 0.38);
    dummy.rotation.set(-0.45 + random() * 1.1, random() * 3, -0.4 + random() * 0.8);
    dummy.scale.setScalar(0.17);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, coin.tints[i % 9 === 0 ? 3 : i % 3]);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Fine radiating ribs on the crown, Art Deco style, as a normal map on its front face. */
function sunburstNormalMap() {
  /* The extruded cap's UVs are its shape coordinates: x in −3.55…3.55, y in 0…1.95. */
  const width = 1024;
  const height = Math.round((width * 1.95) / 7.1);
  const texture = normalMapFrom(width, height, (ctx) => {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    const cx = width / 2;
    const cy = height * 1.18;
    for (let i = 0; i <= 44; i++) {
      const angle = Math.PI + (i / 44) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * height * 0.62, cy + Math.sin(angle) * height * 0.62);
      ctx.lineTo(cx + Math.cos(angle) * width, cy + Math.sin(angle) * width);
      ctx.stroke();
    }
  }, { strength: 1.6, soften: 1.6 });
  texture.repeat.set(1 / 7.1, 1 / 1.95);
  texture.offset.set(0.5, 0);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** Smoked glass with the sign's letters lit from behind: a steady, even light. */
function signGlass() {
  const width = 2048;
  const height = Math.round((width * 0.88) / 4.6);
  const family = fontFamily();
  const lettering = (ctx: CanvasRenderingContext2D, blur: number) => {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.filter = blur ? `blur(${blur}px)` : "none";
    ctx.fillStyle = "#fff";
    drawSpacedText(ctx, "WHO’S THE WINNER?", width / 2, height / 2 + 6, { size: 168, weight: 700, spacing: 0.1, family, maxWidth: width * 0.86 });
    ctx.filter = "none";
  };
  const emissiveMap = canvasTexture(width, height, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    /* Light spreading a little in the glass around each letter, then the letter itself. */
    ctx.globalAlpha = 0.22;
    lettering(ctx, 22);
    ctx.globalAlpha = 1;
    lettering(ctx, 0);
  });
  return new THREE.MeshStandardMaterial({
    color: "#0a0809",
    roughness: 0.1,
    metalness: 0,
    emissive: "#ffd9a6",
    emissiveMap,
    emissiveIntensity: 0,
    envMapIntensity: 1.3,
  });
}

const STATUS_TEXT: Record<StatusMessage, string | null> = {
  pull: "PULL THE HANDLE",
  luck: "GOOD LUCK",
  name: null,
  empty: "NO NAMES LEFT",
  none: null,
};

const STATUS_SIZE = { width: 5.3, height: 0.46 };

function statusWindow() {
  const width = 2048;
  const height = Math.round((width * STATUS_SIZE.height) / STATUS_SIZE.width);
  /* Every message, the blank one included, is a texture: swapping them never recompiles a shader. */
  const textures = Object.fromEntries(Object.entries(STATUS_TEXT).map(([key, text]) => [key, canvasTexture(width, height, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    if (!text) return;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    drawSpacedText(ctx, text, width / 2, height / 2 + 3, { size: 84, weight: 700, spacing: 0.3, family: fontFamily() });
  })])) as unknown as Record<StatusMessage, THREE.Texture>;

  /* The winner's name is painted into its own texture when the draw starts, before the reel lands. */
  const nameTexture = textures.name as THREE.CanvasTexture;
  const paintName = (name: string) => {
    const canvas = nameTexture.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    const family = fontFamily();
    const text = name.toLocaleUpperCase();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    const options = { size: 112, weight: 700, spacing: 0.08, family, maxWidth: width * 0.84 };
    /* A soft halo in the glass first, then the sharp letters. */
    ctx.globalAlpha = 0.3;
    ctx.filter = "blur(18px)";
    const px = drawSpacedText(ctx, text, width / 2, height / 2 + 5, options);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    drawSpacedText(ctx, text, width / 2, height / 2 + 5, options);
    /* Two small diamonds framing the name. */
    ctx.font = `700 ${px}px ${family}`;
    ctx.letterSpacing = `${options.spacing * px}px`;
    const half = Math.min(ctx.measureText(text).width / 2, width * 0.42) + 46;
    ctx.letterSpacing = "0px";
    ctx.globalAlpha = 0.75;
    for (const side of [-1, 1]) {
      const x = width / 2 + side * half;
      const y = height / 2 + 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 13);
      ctx.lineTo(x + 13, y);
      ctx.lineTo(x, y + 13);
      ctx.lineTo(x - 13, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    nameTexture.needsUpdate = true;
  };

  const material = new THREE.MeshStandardMaterial({
    color: "#080607", roughness: 0.14, metalness: 0, emissive: "#ffcf96", emissiveMap: textures.pull, emissiveIntensity: 0, envMapIntensity: 1.2,
  });
  return { material, textures, paintName };
}
