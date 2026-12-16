import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export interface Rect {
  width: number;
  height: number;
  radius: number;
}

/** Adds a centred rounded rectangle to a Shape or Path. */
export function roundedRect<T extends THREE.Path>(path: T, width: number, height: number, radius: number): T {
  const x = width / 2;
  const y = height / 2;
  const r = Math.min(radius, x, y);
  path.moveTo(-x + r, -y);
  path.lineTo(x - r, -y);
  path.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x, y - r);
  path.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  path.lineTo(-x + r, y);
  path.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-x, -y + r);
  path.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** A rounded rectangle with a rounded opening. */
export function frameShape(outer: Rect, inner: Rect): THREE.Shape {
  const shape = roundedRect(new THREE.Shape(), outer.width, outer.height, outer.radius);
  shape.holes.push(roundedRect(new THREE.Path(), inner.width, inner.height, inner.radius));
  return shape;
}

/** Extrusion centred on z = 0 whose bevel stays inside the drawn outline. */
export function extrude(shape: THREE.Shape, depth: number, bevel = 0.04, bevelSegments = 4, curveSegments = 24): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(depth - bevel * 2, 0.001),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments,
    curveSegments,
  });
  return geometry.translate(0, 0, bevel - depth / 2);
}

/** A box with rounded edges, as a bevelled extrusion: width × height in xy, depth along z. */
export function roundedBox(width: number, height: number, depth: number, radius: number, bevel = Math.min(radius, depth / 2) * 0.9, segments = 4): THREE.BufferGeometry {
  return extrude(roundedRect(new THREE.Shape(), width, height, radius), depth, bevel, segments);
}

/** A block whose plan (seen from above) is a rounded rectangle, extruded upwards from y = 0. */
export function roundedPlan(width: number, depth: number, height: number, radius: number, bevel = 0.05): THREE.BufferGeometry {
  return extrude(roundedRect(new THREE.Shape(), width, depth, radius), height, bevel, 3, 20)
    .rotateX(-Math.PI / 2)
    .translate(0, height / 2, 0);
}

/** Extrudes a side profile, given as [z, y] points, along the x axis and centred on x = 0. */
export function extrudeProfile(points: [number, number][], width: number, bevel = 0.05): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return extrude(shape, width, bevel, 3).rotateY(-Math.PI / 2);
}

/** A solid of revolution around y from [radius, y] points, listed bottom to top for outward normals. */
export function lathe(points: [number, number][], segments = 48): THREE.LatheGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** Maps the xy bounds of a flat geometry onto the whole texture. */
export function planarUV(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, (position.getX(i) - min.x) / (max.x - min.x), (position.getY(i) - min.y) / (max.y - min.y));
  }
  return geometry;
}

/** Merges geometries that share one material into a single draw call. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(geometry.attributes)) {
      if (!["position", "normal", "uv"].includes(name)) geometry.deleteAttribute(name);
    }
    geometry.clearGroups();
    return geometry;
  });
  const merged = mergeGeometries(prepared, false);
  if (!merged) throw new Error("Geometries could not be merged.");
  return merged;
}

/** Positions a geometry in place (for merging): translation, then rotation about its own origin first. */
export function placed(geometry: THREE.BufferGeometry, [x, y, z]: [number, number, number], rotation?: [number, number, number]): THREE.BufferGeometry {
  if (rotation) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
  return geometry.translate(x, y, z);
}
