"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { seeded } from "@/lib/random";
import { registerCelebration } from "../animations/director";
import { props } from "../environment/props";

/**
 * The winner's moment in 3D: paper and foil confetti drifting down from above the frame, poker
 * chips thrown up in two arcs from either side of the machine, and metal coins spilling from the
 * tray onto the floor, where they stay. The particles live in the scene,
 * behind the winner's name, which is drawn above the canvas: they can never cover it.
 * Nothing is allocated per frame; when everything has landed the meshes are hidden.
 */

const CONFETTI = 240;
const COINS = 34;
/** Chips per style; there are three styles. */
const CHIPS = 14;
const CHIP_SCALE = 0.3;

/** Things that fly, tumble, bounce once and then lie flat: coins and chips. */
interface Bodies {
  position: Float32Array;
  velocity: Float32Array;
  axis: Float32Array;
  angle: Float32Array;
  spin: Float32Array;
  delay: Float32Array;
  resting: Uint8Array;
  /** Yaw when lying flat. */
  yaw: Float32Array;
}

const bodies = (count: number): Bodies => ({
  position: new Float32Array(count * 3),
  velocity: new Float32Array(count * 3),
  axis: new Float32Array(count * 3),
  angle: new Float32Array(count),
  spin: new Float32Array(count),
  delay: new Float32Array(count),
  resting: new Uint8Array(count),
  yaw: new Float32Array(count),
});

const UP = new THREE.Vector3(0, 1, 0);

/** Advances one body and writes its matrix. Returns whether it is still moving. */
function stepBody(b: Bodies, i: number, dt: number, time: number, object: THREE.Object3D, axis: THREE.Vector3, scale: number, floor: number) {
  const k = i * 3;
  let moving = true;
  if (time < b.delay[i]) {
    object.scale.setScalar(0);
  } else if (b.resting[i]) {
    moving = false;
    object.position.set(b.position[k], floor, b.position[k + 2]);
    object.quaternion.setFromAxisAngle(UP, b.yaw[i]);
    object.scale.setScalar(scale);
  } else {
    b.velocity[k + 1] -= 13 * dt;
    b.position[k] += b.velocity[k] * dt;
    b.position[k + 1] += b.velocity[k + 1] * dt;
    b.position[k + 2] += b.velocity[k + 2] * dt;
    b.angle[i] += b.spin[i] * dt;
    if (b.position[k + 1] < floor + 0.01 && b.velocity[k + 1] < 0) {
      /* One low bounce, then it settles. */
      if (b.velocity[k + 1] < -2.5) {
        b.position[k + 1] = floor + 0.01;
        b.velocity[k + 1] *= -0.28;
        b.velocity[k] *= 0.5;
        b.velocity[k + 2] *= 0.5;
        b.spin[i] *= 0.4;
      } else {
        b.resting[i] = 1;
      }
    }
    object.position.set(b.position[k], b.position[k + 1], b.position[k + 2]);
    object.quaternion.setFromAxisAngle(axis.set(b.axis[k], b.axis[k + 1], b.axis[k + 2]), b.angle[i]);
    object.scale.setScalar(scale);
  }
  object.updateMatrix();
  return moving;
}
const PALETTE = ["#d8bd8c", "#c9a66b", "#ece4d3", "#6e1426", "#c9cbce", "#e7d3ae"];

function confettiGeometry() {
  /* A small curled rectangle: it catches the light as it turns. */
  const geometry = new THREE.PlaneGeometry(0.15, 0.24, 1, 4);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    position.setZ(i, Math.sin((y / 0.24) * Math.PI) * 0.03);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function Celebration() {
  const confetti = useRef<THREE.InstancedMesh>(null);
  const coins = useRef<THREE.InstancedMesh>(null);
  const chipMeshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const { coin, chips } = props();
  const geometry = useMemo(() => confettiGeometry(), []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0.55, roughness: 0.38 }), []);

  const state = useMemo(() => ({
    active: false,
    confetti: {
      position: new Float32Array(CONFETTI * 3),
      velocity: new Float32Array(CONFETTI * 3),
      axis: new Float32Array(CONFETTI * 3),
      angle: new Float32Array(CONFETTI),
      spin: new Float32Array(CONFETTI),
      flutter: new Float32Array(CONFETTI),
      delay: new Float32Array(CONFETTI),
    },
    coins: bodies(COINS),
    chips: [bodies(CHIPS), bodies(CHIPS), bodies(CHIPS)],
    time: 0,
    object: new THREE.Object3D(),
    vector: new THREE.Vector3(),
  }), []);

  useEffect(() => {
    const random = seeded(99);
    const paper = confetti.current!;
    for (let i = 0; i < CONFETTI; i++) paper.setColorAt(i, new THREE.Color(PALETTE[i % PALETTE.length]));
    paper.instanceColor!.needsUpdate = true;
    const metal = coins.current!;
    for (let i = 0; i < COINS; i++) metal.setColorAt(i, coin.tints[i % 5 === 0 ? 3 : i % 3]);
    metal.instanceColor!.needsUpdate = true;
    /* Hidden by drawing no instances, not by visibility: the shaders are still compiled up front. */
    const clay = chipMeshes.current as THREE.InstancedMesh[];
    const hide = () => {
      paper.count = 0;
      metal.count = 0;
      for (const mesh of clay) mesh.count = 0;
    };
    hide();

    const fire = () => {
      const c = state.confetti;
      for (let i = 0; i < CONFETTI; i++) {
        /* Released across the whole width, above the top of the frame. */
        c.position.set([(random() - 0.5) * 20, 12.5 + random() * 5, -2 + random() * 6], i * 3);
        c.velocity.set([(random() - 0.5) * 1.2, -0.4 - random() * 1.2, (random() - 0.5) * 0.8], i * 3);
        const axis = state.vector.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
        c.axis.set([axis.x, axis.y, axis.z], i * 3);
        c.angle[i] = random() * Math.PI * 2;
        c.spin[i] = 4 + random() * 9;
        c.flutter[i] = random() * Math.PI * 2;
        c.delay[i] = random() * 1.8;
      }
      const m = state.coins;
      for (let i = 0; i < COINS; i++) {
        /* A low spill over the tray lip, forward onto the floor. */
        m.position.set([(random() - 0.5) * 2.6, 1.45, 2.75], i * 3);
        m.velocity.set([(random() - 0.5) * 3.6, 3.2 + random() * 2.6, 1.6 + random() * 2.4], i * 3);
        const axis = state.vector.set(random() - 0.5, random() * 0.4, random() - 0.5).normalize();
        m.axis.set([axis.x, axis.y, axis.z], i * 3);
        m.angle[i] = random() * Math.PI * 2;
        m.spin[i] = 6 + random() * 8;
        m.delay[i] = 0.2 + random() * 1.1;
        m.resting[i] = 0;
        m.yaw[i] = random() * Math.PI * 2;
      }
      /* Two fountains of chips, one from each side of the machine, arcing outwards in turn. */
      state.chips.forEach((b, style) => {
        for (let i = 0; i < CHIPS; i++) {
          const side = (i + style) % 2 ? 1 : -1;
          b.position.set([side * (4.3 + random() * 0.4), 0.9 + random() * 0.4, 1.4 + random() * 1.0], i * 3);
          b.velocity.set([side * (1.4 + random() * 2.2), 8.8 + random() * 3.0, 0.6 + random() * 2.2], i * 3);
          const axis = state.vector.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
          b.axis.set([axis.x, axis.y, axis.z], i * 3);
          b.angle[i] = random() * Math.PI * 2;
          b.spin[i] = 5 + random() * 7;
          b.delay[i] = 0.1 + (i / CHIPS) * 1.3 + random() * 0.15;
          b.resting[i] = 0;
          b.yaw[i] = random() * Math.PI * 2;
        }
      });
      state.time = 0;
      state.active = true;
      paper.count = CONFETTI;
      metal.count = COINS;
      for (const mesh of clay) mesh.count = CHIPS;
    };
    const stop = () => {
      state.active = false;
      hide();
    };
    registerCelebration({ fire, stop });
    return () => registerCelebration(null);
  }, [coin, state]);

  useFrame((_, delta) => {
    if (!state.active) return;
    const dt = Math.min(delta, 1 / 30);
    state.time += dt;
    const { object } = state;
    let alive = 0;

    const paper = confetti.current!;
    const c = state.confetti;
    for (let i = 0; i < CONFETTI; i++) {
      const k = i * 3;
      if (state.time < c.delay[i]) {
        object.scale.setScalar(0);
      } else if (c.position[k + 1] > 0.02) {
        alive++;
        /* Heavy air drag: paper falls slowly and sways. */
        const drag = Math.exp(-4.2 * dt);
        c.velocity[k] = c.velocity[k] * drag + Math.sin(state.time * 2.3 + c.flutter[i]) * 1.6 * dt;
        c.velocity[k + 1] = c.velocity[k + 1] * drag - 9.8 * dt;
        c.velocity[k + 2] = c.velocity[k + 2] * drag;
        c.position[k] += c.velocity[k] * dt;
        c.position[k + 1] += c.velocity[k + 1] * dt;
        c.position[k + 2] += c.velocity[k + 2] * dt;
        c.angle[i] += c.spin[i] * dt;
        object.position.set(c.position[k], c.position[k + 1], c.position[k + 2]);
        object.quaternion.setFromAxisAngle(state.vector.set(c.axis[k], c.axis[k + 1], c.axis[k + 2]), c.angle[i]);
        object.scale.setScalar(1);
      } else {
        /* Landed: lies flat on the floor. */
        object.position.set(c.position[k], 0.02, c.position[k + 2]);
        object.quaternion.setFromAxisAngle(state.vector.set(1, 0, 0), -Math.PI / 2);
        object.scale.setScalar(1);
      }
      object.updateMatrix();
      paper.setMatrixAt(i, object.matrix);
    }
    paper.instanceMatrix.needsUpdate = true;

    const metal = coins.current!;
    for (let i = 0; i < COINS; i++) {
      /* Coins rest at slightly different heights, so overlapping ones never flicker. */
      if (stepBody(state.coins, i, dt, state.time, object, state.vector, 0.24, 0.032 + (i % 4) * 0.003)) alive++;
      metal.setMatrixAt(i, object.matrix);
    }
    metal.instanceMatrix.needsUpdate = true;

    chipMeshes.current.forEach((mesh, style) => {
      for (let i = 0; i < CHIPS; i++) {
        if (stepBody(state.chips[style], i, dt, state.time, object, state.vector, CHIP_SCALE, 0.034 + ((i + style * 5) % 7) * 0.004)) alive++;
        mesh!.setMatrixAt(i, object.matrix);
      }
      mesh!.instanceMatrix.needsUpdate = true;
    });

    /* Once everything has landed nothing moves: the pieces stay where they fell until the next draw. */
    if (!alive) state.active = false;
  });

  return (
    <>
      <instancedMesh ref={confetti} args={[geometry, material, CONFETTI]} frustumCulled={false} />
      <instancedMesh ref={coins} args={[coin.geometry, coin.material, COINS]} frustumCulled={false} castShadow={false} />
      {chips.map((chip, style) => (
        <instancedMesh
          key={style}
          ref={(mesh) => {
            chipMeshes.current[style] = mesh;
          }}
          args={[chip.geometry, chip.material, CHIPS]}
          frustumCulled={false}
          castShadow={false}
        />
      ))}
    </>
  );
}
