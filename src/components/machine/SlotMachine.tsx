"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { motion, type StatusMessage } from "../animations/motion";
import { dragLever, grabLever, hoverLever, releaseLever } from "../animations/director";
import { getReel } from "../reel/registry";
import { REEL } from "../reel/layout";
import { buildMachine, MACHINE } from "./build";
import { machineMaterials } from "./materials";
import { updateMarquee } from "./marquee";

/** The machine in the scene: fixed parts, plus the lever, drum and lights that the director moves. */
export function SlotMachine() {
  const parts = useMemo(() => buildMachine(), []);
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);

  /* Upload every status texture now, so switching messages later never stalls a frame. */
  useEffect(() => {
    for (const texture of Object.values(parts.status.textures)) gl.initTexture(texture);
  }, [gl, parts]);

  useEffect(() => {
    const move = (event: PointerEvent) => dragLever(event.clientY);
    const up = () => releaseLever();
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
    };
  }, []);

  const shown = useMemo(() => ({ status: null as StatusMessage | null, name: "" }), []);

  useFrame((_, delta) => {
    const { lever, drum, signMaterial, status, marquee } = parts;
    const { lights } = motion;
    lever.pivot.rotation.x = THREE.MathUtils.lerp(MACHINE.leverRest, MACHINE.leverPulled, motion.lever);

    const reel = getReel();
    if (reel) drum.rotation.x = reel.position * REEL.STEP;

    const paper = machineMaterials().paper;
    paper.emissiveIntensity = 0.06 + 0.14 * lights.reel;
    signMaterial.emissiveIntensity = 2.1 * lights.sign;
    machineMaterials().knob.emissiveIntensity = 0.5 * motion.leverHover;

    /* The marquee chase: a steady phase, so the speed can change without the lights jumping. */
    const { marquee: chase } = motion;
    chase.phase = (chase.phase + Math.min(delta, 0.1) * chase.speed) % 1000;
    updateMarquee(marquee, chase.phase, chase.level, chase.celebrate);

    if (shown.name !== motion.statusName) {
      shown.name = motion.statusName;
      status.paintName(motion.statusName);
      gl.initTexture(status.textures.name);
    }
    if (shown.status !== motion.status) {
      shown.status = motion.status;
      status.material.emissiveMap = status.textures[motion.status];
    }
    status.material.emissiveIntensity = motion.status === "none" ? 0 : 1.9 * lights.status;
  });

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    /* A full pull moves the knob about a fifth of the screen height. */
    grabLever(event.clientY, size.height * 0.2);
  };

  return (
    <group>
      <primitive object={parts.group} />
      <primitive object={parts.lever.pivot}>
        <mesh
          geometry={parts.lever.hitGeometry}
          onPointerDown={onPointerDown}
          onPointerOver={() => {
            gl.domElement.style.cursor = "grab";
            hoverLever(true);
          }}
          onPointerOut={() => {
            gl.domElement.style.cursor = "";
            hoverLever(false);
          }}
        >
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </primitive>
    </group>
  );
}
