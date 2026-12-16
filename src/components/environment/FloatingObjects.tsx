"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { seeded } from "@/lib/random";
import { motion } from "../animations/motion";
import { props, type Prop } from "./props";

/**
 * Dice, coins and chips around the machine, in three depths. They are placed by hand-set rules,
 * not scattered: a far layer deep in the fog, a middle layer framing the machine, and a few large
 * pieces close to the camera at the edges. Everything drifts slowly and turns on its own axis.
 * Each kind of object is a single instanced draw call.
 */

type Kind = { type: "coin"; tint: number } | { type: "chip"; style: number } | { type: "die"; style: number };

interface Piece {
  kind: Kind;
  position: THREE.Vector3;
  scale: number;
  /** Depth layer: 0 far, 1 middle, 2 front. */
  layer: number;
  rotation: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  bob: number;
  sway: number;
  frequency: number;
  phase: number;
}

/** Positions are chosen around the machine (x ±4.5 at y 0…11), never in front of it. */
const ANCHORS: { layer: number; x: number; y: number; z: number; kind: Kind; scale: number }[] = [
  /* Middle layer: framing the cabinet, slightly behind its front. */
  { layer: 1, x: -6.9, y: 11.5, z: -4, kind: { type: "chip", style: 0 }, scale: 0.95 },
  { layer: 1, x: -11.4, y: 5.2, z: 0.5, kind: { type: "die", style: 0 }, scale: 1.15 },
  { layer: 1, x: -8.4, y: 2.2, z: 1.8, kind: { type: "coin", tint: 0 }, scale: 0.8 },
  { layer: 1, x: -14.6, y: 8.4, z: -4, kind: { type: "coin", tint: 2 }, scale: 0.75 },
  { layer: 1, x: 9.0, y: 9.0, z: -2.5, kind: { type: "coin", tint: 1 }, scale: 0.85 },
  { layer: 1, x: 12.2, y: 6.4, z: 0, kind: { type: "chip", style: 1 }, scale: 1.0 },
  { layer: 1, x: 9.4, y: 2.6, z: 2.2, kind: { type: "die", style: 1 }, scale: 1.05 },
  { layer: 1, x: 14.4, y: 1.4, z: -3, kind: { type: "chip", style: 2 }, scale: 0.9 },
  /* Far layer: small, deep in the fog, filling the room. */
  { layer: 0, x: -19, y: 13, z: -16, kind: { type: "coin", tint: 0 }, scale: 0.9 },
  { layer: 0, x: -24, y: 6.5, z: -20, kind: { type: "chip", style: 1 }, scale: 1.1 },
  { layer: 0, x: -15, y: 3.2, z: -12, kind: { type: "die", style: 1 }, scale: 1.0 },
  { layer: 0, x: 5.0, y: 13.2, z: -26, kind: { type: "chip", style: 0 }, scale: 1.0 },
  { layer: 0, x: 6.6, y: 12.6, z: -20, kind: { type: "coin", tint: 1 }, scale: 1.0 },
  { layer: 0, x: 17, y: 14, z: -15, kind: { type: "die", style: 0 }, scale: 1.0 },
  { layer: 0, x: 24, y: 8, z: -22, kind: { type: "coin", tint: 3 }, scale: 1.1 },
  { layer: 0, x: 19, y: 2.8, z: -13, kind: { type: "chip", style: 2 }, scale: 1.0 },
  { layer: 0, x: -27, y: 3.6, z: -24, kind: { type: "coin", tint: 2 }, scale: 1.2 },
  { layer: 0, x: -20, y: 2.5, z: -24, kind: { type: "die", style: 1 }, scale: 1.2 },
  { layer: 0, x: 30, y: 15, z: -28, kind: { type: "chip", style: 0 }, scale: 1.3 },
  { layer: 0, x: -31, y: 17, z: -28, kind: { type: "coin", tint: 0 }, scale: 1.3 },
  /* Front layer: a few large pieces at the edges of the frame, close to the camera. */
  { layer: 2, x: -12.5, y: 0.2, z: 12, kind: { type: "coin", tint: 0 }, scale: 1.25 },
  { layer: 2, x: 14.6, y: 8.6, z: 10, kind: { type: "chip", style: 0 }, scale: 1.35 },
  { layer: 2, x: 15.2, y: 1.2, z: 13, kind: { type: "die", style: 0 }, scale: 1.3 },
];

function pieces(): Piece[] {
  const random = seeded(41);
  return ANCHORS.map(({ layer, x, y, z, kind, scale }) => {
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2));
    const axis = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    const speed = [0.55, 0.85, 0.7][layer];
    return {
      kind,
      position: new THREE.Vector3(x, y, z),
      scale,
      layer,
      rotation,
      axis,
      spin: (0.12 + random() * 0.16) * speed * (random() < 0.5 ? -1 : 1),
      bob: (0.25 + random() * 0.3) * (layer === 2 ? 0.6 : 1),
      sway: 0.12 + random() * 0.2,
      frequency: (0.16 + random() * 0.1) * speed,
      phase: random() * Math.PI * 2,
    };
  });
}

function Layer({ prop, items, color, farLayer }: { prop: Prop; items: Piece[]; color?: (piece: Piece) => THREE.Color; farLayer: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  /* Items arrive sorted with the far layer last, so dropping it is only a smaller instance count. */
  const near = useMemo(() => items.filter((piece) => piece.layer > 0).length, [items]);
  const scratch = useMemo(() => ({ object: new THREE.Object3D(), turn: new THREE.Quaternion(), tint: new THREE.Color(), recede: -1 }), []);
  const clock = useRef(0);
  const white = useMemo(() => new THREE.Color(1, 1, 1), []);

  /* Every piece has an instance colour (white unless tinted), so it can be dimmed without touching the shared material. */
  const paint = (recede: number) => {
    const instanced = mesh.current!;
    items.forEach((piece, index) => {
      const base = color ? color(piece) : white;
      instanced.setColorAt(index, scratch.tint.copy(base).multiplyScalar(1 - recede * (0.3 + 0.12 * piece.layer)));
    });
    instanced.instanceColor!.needsUpdate = true;
  };

  useLayoutEffect(() => {
    scratch.recede = 0;
    paint(0);
  });

  useFrame((_, delta) => {
    const instanced = mesh.current!;
    clock.current += Math.min(delta, 0.05) * motion.ambient;
    const t = clock.current;
    /* 0 while waiting, 1 for the winner (the director lowers `ambient` from 1 to 0.45 then). */
    const recede = THREE.MathUtils.clamp((1 - motion.ambient) / 0.55, 0, 1);
    if (Math.abs(recede - scratch.recede) > 0.004 || (recede === 0 && scratch.recede !== 0)) {
      scratch.recede = recede;
      paint(recede);
    }
    const spread = 1 + 0.1 * recede;
    const rise = 1 - motion.intro;
    const { object, turn } = scratch;
    const count = farLayer ? items.length : near;
    instanced.count = count;
    for (let index = 0; index < count; index++) {
      const piece = items[index];
      const wave = t * piece.frequency + piece.phase;
      object.position.set(
        piece.position.x * spread + Math.sin(wave * 0.7) * piece.sway,
        piece.position.y + Math.sin(wave) * piece.bob - rise * (3 + piece.layer * 1.5),
        piece.position.z - recede * (1.5 + piece.layer * 2.5) + Math.cos(wave * 0.6) * piece.sway,
      );
      turn.setFromAxisAngle(piece.axis, t * piece.spin);
      object.quaternion.copy(piece.rotation).multiply(turn);
      object.scale.setScalar(piece.scale * (1 - 0.1 * recede));
      object.updateMatrix();
      instanced.setMatrixAt(index, object.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[prop.geometry, prop.material, items.length]} frustumCulled={false} />;
}

export function FloatingObjects({ farLayer }: { farLayer: boolean }) {
  const { coin, chips, dice } = props();
  const groups = useMemo(() => {
    const all = pieces().sort((a, b) => b.layer - a.layer);
    const of = (type: Kind["type"], style?: number) =>
      all.filter((piece) => piece.kind.type === type && (style === undefined || ("style" in piece.kind && piece.kind.style === style)));
    return { coins: of("coin"), chips: chips.map((_, style) => of("chip", style)), dice: dice.map((_, style) => of("die", style)) };
  }, [chips, dice]);
  const coinColor = useMemo(() => (piece: Piece) => coin.tints[(piece.kind as { tint: number }).tint], [coin]);

  return (
    <group>
      <Layer prop={coin} items={groups.coins} color={coinColor} farLayer={farLayer} />
      {chips.map((chip, style) => (
        <Layer key={`chip-${style}`} prop={chip} items={groups.chips[style]} farLayer={farLayer} />
      ))}
      {dice.map((die, style) => (
        <Layer key={`die-${style}`} prop={die} items={groups.dice[style]} farLayer={farLayer} />
      ))}
    </group>
  );
}
