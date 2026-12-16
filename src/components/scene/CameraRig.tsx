"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { motion } from "../animations/motion";

/**
 * A stable, physically placed camera: a slight three-quarter view so the cabinet shows its depth,
 * framed so the whole machine fits the screen with room for the title and the dates. It only
 * moves when the director moves it: the entrance, a slow push in while the reel spins, and the
 * settle into the winner's framing. Never any shake.
 */

const FOV = 24;
const MACHINE_HEIGHT = 10.8;
/** Share of the screen height the machine may take. */
const HEIGHT_SHARE = 0.82;
const TARGET = new THREE.Vector3(0.3, 5.3, 0.6);
/* While the reel spins the camera moves in: crown, window, plate and lever stay in frame; only the plinth may leave it. */
const PUSH_TARGET = new THREE.Vector3(0.2, 6.15, 0.9);
const PUSH_HEIGHT = 11.1;
/* For the winner the machine rises in the frame: the window stays in view above the name. */
const WINNER_TARGET = new THREE.Vector3(0.1, 4.75, 1.0);

const { degToRad, lerp } = THREE.MathUtils;

export function CameraRig() {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const size = useThree((state) => state.size);
  const scratch = useMemo(() => ({ target: new THREE.Vector3(), offset: new THREE.Vector3() }), []);

  /* The distance at which the machine fills its share of the screen, whatever the aspect ratio. */
  const { distance, pushed, winner } = useMemo(() => {
    const aspect = size.width / size.height;
    const tan = Math.tan(degToRad(FOV / 2));
    const byHeight = MACHINE_HEIGHT / HEIGHT_SHARE / 2 / tan;
    const byWidth = 11.5 / 0.62 / 2 / (tan * aspect);
    const distance = Math.max(byHeight, byWidth);
    /* Close in, but never so close that the lever leaves a narrow screen. */
    const pushedDistance = Math.max(PUSH_HEIGHT / 2 / tan, 10.6 / 0.9 / 2 / (tan * aspect));
    return { distance, pushed: Math.min(pushedDistance / distance, 1), winner: 0.975 };
  }, [size.width, size.height]);

  useLayoutEffect(() => {
    camera.fov = FOV;
    camera.near = 1;
    camera.far = 160;
    camera.updateProjectionMatrix();
  }, [camera]);

  useFrame(() => {
    const arrive = 1 - motion.intro;
    const { focus, push } = motion;
    const eased = focus * focus * (3 - 2 * focus);
    const yaw = degToRad(lerp(lerp(11 + 16 * arrive, 7.5, push), 5, eased));
    const pitch = degToRad(lerp(lerp(3.2 - 4 * arrive, 2.4, push), 1.2, eased));
    const reach = distance * (1 + 0.42 * arrive) * lerp(1, pushed, push) * lerp(1, winner, eased);
    scratch.target.copy(TARGET).lerp(PUSH_TARGET, push).lerp(WINNER_TARGET, eased);
    scratch.target.y -= 0.9 * arrive;
    scratch.offset.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(reach);
    camera.position.copy(scratch.target).add(scratch.offset);
    camera.lookAt(scratch.target);
    camera.updateMatrixWorld();
  }, -2);

  return null;
}
