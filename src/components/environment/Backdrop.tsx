"use client";

import { ContactShadows } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { motion } from "../animations/motion";

/** The far room: a deep burgundy, dark enough at the edges for the machine to stand out. */
const ROOM = "#1a0609";

/**
 * A casino after hours: a satin floor that catches broad reflections, a deep red backdrop with a
 * glowing pool behind the machine, the soft folds of a velvet drape, and a few out-of-focus lights
 * drifting slowly in the distance. Fog melts the floor into it. Shadows under the machine are
 * rendered once and kept.
 */
export function Backdrop() {
  const scene = useThree((state) => state.scene);

  useLayoutEffect(() => {
    scene.fog = new THREE.Fog(ROOM, 30, 72);
    scene.background = new THREE.Color(ROOM);
    return () => {
      scene.fog = null;
      scene.background = null;
    };
  }, [scene]);

  /* The floor only catches light in a pool around the machine, and falls to black towards the edges. */
  const floorPool = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(0.08, "#c8c8c8");
    gradient.addColorStop(0.2, "#444444");
    gradient.addColorStop(0.34, "#0c0c0c");
    gradient.addColorStop(1, "#000000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);

  const backdrop = useMemo(() => new THREE.ShaderMaterial({
    depthWrite: false,
    fog: false,
    uniforms: { room: { value: new THREE.Color(ROOM) }, time: { value: 0 }, level: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `
      uniform vec3 room;
      uniform float time;
      uniform float level;
      varying vec2 vUv;
      void main() {
        /* Linear values: the frame is converted to sRGB at the end. */
        vec2 p = (vUv - vec2(.5, .41)) * vec2(1.35, 1.);
        float pool = 1. - smoothstep(0., .34, length(p));
        float wide = 1. - smoothstep(0., .62, length(p * vec2(.8, 1.)));
        /* Velvet drape: soft, uneven vertical folds, strongest where the light falls. */
        float x = vUv.x * 210.;
        float folds = .5 + .5 * sin(x + 1.7 * sin(x * .37) + .6 * sin(x * .13));
        vec3 color = room;
        color += vec3(.05, .0062, .0085) * wide * (.72 + .28 * folds);
        color += vec3(.12, .02, .021) * pool * pool * (.82 + .18 * folds);
        /* Distant lights, far out of focus, drifting very slowly. */
        vec2 q = vUv * vec2(150. / 70., 1.);
        float bokeh = 0.;
        for (int i = 0; i < 7; i++) {
          float f = float(i);
          vec2 c = vec2(.3 + .4 * fract(.17 + f * .618 + time * (.0016 + .0005 * f)), .34 + .15 * fract(.29 + f * .371) + .012 * sin(time * .21 + f * 2.1));
          float r = .011 + .007 * fract(f * .53);
          float d = length(q - c * vec2(150. / 70., 1.));
          bokeh += (1. - smoothstep(r * .55, r, d)) * (.55 + .45 * fract(f * .77));
        }
        color += vec3(.16, .07, .025) * bokeh * .32;
        /* Down where the floor meets the wall, the light gives way to the room's own colour: no hard horizon. */
        color = mix(room, color, smoothstep(.29, .43, vUv.y));
        color *= level;
        /* A little noise so the gradient never bands. */
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(color + (n - .5) / 255., 1.);
      }`,
  }), []);

  useFrame((_, delta) => {
    backdrop.uniforms.time.value += Math.min(delta, 0.1);
    backdrop.uniforms.level.value = 0.35 + 0.65 * motion.lights.room;
  });

  return (
    <>
      <mesh position={[0, 14, -34]} material={backdrop} renderOrder={-1}>
        <planeGeometry args={[150, 70]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow>
        <circleGeometry args={[60, 64]} />
        {/* Specular kept low: at this grazing angle the floor would otherwise mirror the rim lights behind the machine. */}
        <meshPhysicalMaterial color="#2a0b0f" map={floorPool} roughness={0.6} metalness={0} specularIntensity={0.16} envMapIntensity={0.35} />
      </mesh>
      <ContactShadows frames={1} position={[0, 0.004, 0]} scale={[22, 14]} resolution={1024} blur={2.6} far={6} opacity={0.82} color="#000000" />
    </>
  );
}
