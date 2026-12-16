"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePresentation } from "@/store/presentation";
import * as THREE from "three";
import { Backdrop } from "../environment/Backdrop";
import { FloatingObjects } from "../environment/FloatingObjects";
import { SlotMachine } from "../machine/SlotMachine";
import { Celebration } from "../winner/Celebration";
import { CameraRig } from "./CameraRig";
import { Effects } from "./Effects";
import { Lighting } from "./Lighting";
import { ReelSync } from "./ReelSync";

/**
 * Quality steps, from best to lightest. The background gives way first (its far layer, then the
 * bloom), and only then the resolution of the whole picture: the machine keeps its quality longest.
 */
const STEPS = [
  { dpr: 1, farLayer: true, bloom: true },
  { dpr: 1, farLayer: false, bloom: true },
  { dpr: 0.9, farLayer: false, bloom: true },
  { dpr: 0.8, farLayer: false, bloom: true },
  { dpr: 0.8, farLayer: false, bloom: false },
  { dpr: 0.7, farLayer: false, bloom: false },
] as const;

/** Compiles every shader and lays the shadows once before the first visible frame, so nothing stutters. */
function Warmup({ onReady }: { onReady: () => void }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    let cancelled = false;
    (async () => {
      try {
        await gl.compileAsync(scene, camera);
      } catch {
        /* Compiling on the first frame instead is slower but still correct. */
      }
      gl.shadowMap.needsUpdate = true;
      /* Two frames: one to lay the shadows and upload textures, one to show them. */
      requestAnimationFrame(() => requestAnimationFrame(() => !cancelled && onReady()));
    })();
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera, onReady]);
  return null;
}

/** "?quality=2" starts lower on the ladder (0 best … 5 lightest), for a computer known to be slow. */
function initialStep() {
  const requested = Number(new URLSearchParams(location.search).get("quality"));
  return Number.isInteger(requested) ? Math.min(Math.max(requested, 0), STEPS.length - 1) : 0;
}

export default function Scene({ onReady }: { onReady: () => void }) {
  const [step, setStep] = useState(initialStep);
  const quality = STEPS[step];
  const pixelRatio = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const [measuring, setMeasuring] = useState(false);
  /* Quality only changes between draws: a resolution change mid-spin would cost a visible frame. */
  const decline = useCallback(() => {
    if (usePresentation.getState().phase !== "idle") return;
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }, []);
  const ready = useCallback(() => {
    onReady();
    /* Start measuring once the entrance has settled, not during shader warm-up. */
    setTimeout(() => setMeasuring(true), 1500);
  }, [onReady]);

  return (
    <Canvas
      className="!fixed inset-0"
      dpr={pixelRatio * quality.dpr}
      flat
      shadows={{ type: THREE.PCFShadowMap }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false, alpha: false }}
      camera={{ fov: 24, near: 1, far: 160, position: [6, 6, 46] }}
      onCreated={({ gl }) => {
        /* The shadows are laid once by Warmup; nothing that casts them moves afterwards. */
        gl.shadowMap.autoUpdate = false;
      }}
    >
      {/* Measures the real frame rate and steps the quality down if this computer cannot hold it. */}
      {/* Fixed bounds: the monitor would otherwise take the first, already slow frames as the screen refresh rate. */}
      {measuring && <PerformanceMonitor ms={350} iterations={6} threshold={0.7} bounds={() => [56, 1000]} onDecline={decline} />}
      <CameraRig />
      <Lighting />
      <Backdrop />
      <SlotMachine />
      <FloatingObjects farLayer={quality.farLayer} />
      <Celebration />
      <ReelSync />
      <Effects bloom={quality.bloom} />
      <Warmup onReady={ready} />
    </Canvas>
  );
}
