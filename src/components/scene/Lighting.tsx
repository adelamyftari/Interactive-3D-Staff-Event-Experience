"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { motion } from "../animations/motion";

/**
 * Studio lighting. A large warm softbox as key, controlled fill from the environment, a warm rim
 * on the left and a cool silver rim on the right to lift the silhouette from the dark. The
 * reflections come from light panels rendered once into a local environment map: no HDRI file.
 * The room adds a low red fill. For the winner the room glows warmer and a spotlight opens above.
 */
export function Lighting() {
  const key = useRef<THREE.DirectionalLight>(null);
  const warmRim = useRef<THREE.DirectionalLight>(null);
  const coolRim = useRef<THREE.DirectionalLight>(null);
  const spot = useRef<THREE.SpotLight>(null);
  const fill = useRef<THREE.HemisphereLight>(null);
  const scene = useThree((state) => state.scene);

  useLayoutEffect(() => {
    const light = key.current!;
    light.target.position.set(0.3, 4.6, 0);
    light.target.updateMatrixWorld();
    const shadow = light.shadow;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, { left: -7, right: 7, top: 8, bottom: -6, near: 4, far: 46 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.0006;
    shadow.normalBias = 0.045;
    shadow.radius = 5;
    const target = spot.current!.target;
    target.position.set(0, 6.2, 1.2);
    target.updateMatrixWorld();
  }, []);

  useFrame(() => {
    const { key: keyLevel, environment, spot: spotLevel, warmth, room } = motion.lights;
    fill.current!.intensity = 0.55 * room;
    key.current!.intensity = 2.2 * keyLevel;
    warmRim.current!.intensity = 2.1 * (0.35 + 0.65 * environment) * (1 + 0.7 * warmth);
    coolRim.current!.intensity = 1.6 * (0.35 + 0.65 * environment) * (1 - 0.45 * warmth);
    spot.current!.intensity = 820 * spotLevel;
    scene.environmentIntensity = 0.95 * environment;
  });

  return (
    <>
      {/* A low red fill from the room, so the shadows are wine, not black. */}
      <hemisphereLight ref={fill} color="#3a0d12" groundColor="#5a1018" intensity={0} />
      <directionalLight ref={key} position={[-8.5, 15, 14]} color="#fff0de" castShadow />
      <directionalLight ref={warmRim} position={[-11, 8, -11]} color="#ffb47c" />
      <directionalLight ref={coolRim} position={[12, 9, -9]} color="#d9e0ff" />
      <spotLight ref={spot} position={[0.5, 23, 9]} angle={0.3} penumbra={0.85} decay={2} distance={60} color="#ffe2bd" intensity={0} />
      <Environment frames={1} resolution={256} background={false}>
        {/* Key softbox, high on the left in front. */}
        <Lightformer form="rect" intensity={2.3} color="#fff2e3" position={[-7, 9, 9]} scale={[9, 6]} target={[0, 5, 0]} />
        {/* A long overhead strip for the line of light along the top edges. */}
        <Lightformer form="rect" intensity={1.3} color="#fff6ee" position={[0, 15, 3]} scale={[14, 2.2]} target={[0, 0, 0]} />
        {/* A narrow silver strip on the right: the highlight on nickel and glass. */}
        <Lightformer form="rect" intensity={2.4} color="#eef1ff" position={[11, 6, 5]} scale={[1.3, 12]} target={[0, 5, 0]} />
        {/* Warm practical glow low behind, and a faint front fill. */}
        <Lightformer form="rect" intensity={0.7} color="#ffa96b" position={[-9, 3, -9]} scale={[6, 4]} target={[0, 4, 0]} />
        {/* The red room around the machine, caught in the brass and nickel. */}
        <Lightformer form="rect" intensity={0.9} color="#c0202c" position={[-14, 4, 2]} scale={[5, 10]} target={[0, 5, 0]} />
        <Lightformer form="rect" intensity={0.6} color="#a81826" position={[14, 3, -2]} scale={[5, 8]} target={[0, 5, 0]} />
        <Lightformer form="rect" intensity={0.5} color="#8c1420" position={[0, -2, 8]} scale={[18, 3]} target={[0, 5, 0]} />
        <Lightformer form="rect" intensity={0.35} color="#ffe9d4" position={[2, 4, 16]} scale={[10, 5]} target={[0, 5, 0]} />
      </Environment>
    </>
  );
}
