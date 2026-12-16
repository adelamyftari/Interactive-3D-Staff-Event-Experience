import * as THREE from "three";

/**
 * The marquee bulbs around the crown: one row along the arch, on the nickel trim, and one along the
 * brass cornice. Every bulb is one instance of a single mesh, so all of them are one draw call.
 * Their brightness is written each frame into the instance colours (values above 1 feed the bloom).
 *
 * The chase is a smooth wave flowing out from the centre, mirrored left and right: symmetric and
 * calm, never random.
 */

export interface Marquee {
  bulbs: THREE.InstancedMesh;
  /** Socket positions, for the fixed brass parts merged with the cabinet. */
  sockets: THREE.Vector3[];
  /** Per bulb: distance from the centre along its row (0 → 1), and its row. */
  along: Float32Array;
  row: Uint8Array;
}

const BULB_RADIUS = 0.078;

/** Points along the crown's arch at `inset` from its outline, from the left base to the right base. */
function archPath(width: number, side: number, apex: number, inset: number, baseY: number) {
  const half = width / 2;
  const sagitta = apex - side;
  const radius = (half * half + sagitta * sagitta) / (2 * sagitta);
  const centerY = apex - radius;
  const r = radius - inset;
  const h = half - inset;
  const start = Math.acos(h / r);
  const arcStartY = centerY + r * Math.sin(start);
  const bottom = inset + 0.1;
  const sideLength = Math.max(arcStartY - bottom, 0);
  const arcLength = r * (Math.PI - 2 * start);
  const total = sideLength * 2 + arcLength;
  const at = (distance: number) => {
    if (distance <= sideLength) return new THREE.Vector2(-h, bottom + distance);
    if (distance <= sideLength + arcLength) {
      const angle = Math.PI - start - (distance - sideLength) / r;
      return new THREE.Vector2(r * Math.cos(angle), centerY + r * Math.sin(angle));
    }
    return new THREE.Vector2(h, arcStartY - (distance - sideLength - arcLength));
  };
  return { total, at: (distance: number) => at(distance).add(new THREE.Vector2(0, baseY)) };
}

export function buildMarquee(): Marquee {
  const positions: THREE.Vector3[] = [];
  const along: number[] = [];
  const row: number[] = [];

  /* Row 1: along the arch, on the nickel trim of the crown (crown base y 8.84, front face z 1.8). */
  const arch = archPath(7.1, 0.7, 1.95, 0.28, 8.84);
  const archCount = 23;
  for (let i = 0; i < archCount; i++) {
    const t = i / (archCount - 1);
    const point = arch.at(t * arch.total);
    positions.push(new THREE.Vector3(point.x, point.y, 1.93));
    along.push(Math.abs(t - 0.5) * 2);
    row.push(0);
  }

  /* Row 2: across the brass cornice (y 8.53, front face z 2.16). */
  const corniceCount = 21;
  for (let i = 0; i < corniceCount; i++) {
    const t = i / (corniceCount - 1);
    positions.push(new THREE.Vector3(-3.72 + t * 7.44, 8.53, 2.27));
    along.push(Math.abs(t - 0.5) * 2);
    row.push(1);
  }

  /* The glass of each bulb is drawn unlit; its colour is its light. */
  const material = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: true });
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(BULB_RADIUS, 16, 12), material, positions.length);
  const matrix = new THREE.Matrix4();
  const off = new THREE.Color(0.1, 0.045, 0.02);
  positions.forEach((position, index) => {
    bulbs.setMatrixAt(index, matrix.makeTranslation(position.x, position.y, position.z));
    bulbs.setColorAt(index, off);
  });
  bulbs.instanceMatrix.needsUpdate = true;
  bulbs.frustumCulled = false;
  bulbs.castShadow = false;
  bulbs.receiveShadow = false;

  return { bulbs, sockets: positions, along: Float32Array.from(along), row: Uint8Array.from(row) };
}

/** A small turned brass socket behind each bulb, facing the viewer. */
export function socketGeometry(): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [[0, -0.045], [0.07, -0.045], [0.085, -0.03], [0.085, 0.0], [0.06, 0.02], [0, 0.02]].map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  ).rotateX(Math.PI / 2);
}

const OFF = [0.16, 0.06, 0.022];
const ON = [4.4, 2.05, 0.62];

/**
 * Writes this frame's brightness into the bulbs. `phase` advances by the chase speed; `celebrate`
 * blends the chase into every bulb lit and breathing together.
 */
export function updateMarquee(marquee: Marquee, phase: number, level: number, celebrate: number) {
  const colors = marquee.bulbs.instanceColor!.array as Float32Array;
  const { along, row } = marquee;
  const waves = 3.2;
  for (let i = 0; i < along.length; i++) {
    /* A wave that leaves the centre and runs to both ends; the cornice row trails half a wave behind. */
    const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * (along[i] * waves - phase + row[i] * 0.5));
    /* Every bulb keeps a low glow; the wave brings each one up to full in turn. */
    const chase = 0.26 + 0.74 * wave * wave * wave;
    const lit = 0.82 + 0.18 * Math.cos(2 * Math.PI * (along[i] * 0.8 - phase * 0.45));
    const b = level * (chase + (lit - chase) * celebrate);
    const k = i * 3;
    colors[k] = OFF[0] + (ON[0] - OFF[0]) * b;
    colors[k + 1] = OFF[1] + (ON[1] - OFF[1]) * b;
    colors[k + 2] = OFF[2] + (ON[2] - OFF[2]) * b;
  }
  marquee.bulbs.instanceColor!.needsUpdate = true;
}
