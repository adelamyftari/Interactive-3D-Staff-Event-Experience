"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { motion } from "../animations/motion";
import { getReel } from "../reel/registry";
import { REEL } from "../reel/layout";

/** Each frame, after the camera has moved, lays the HTML names exactly over the machine's window. */
export function ReelSync() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const scratch = useMemo(() => ({
    corners: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    points: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
  }), []);

  useFrame((_, delta) => {
    const reel = getReel();
    if (!reel) return;
    reel.update(Math.min(delta, 0.05));
    reel.setDim(motion.dim);
    const { halfWidth, halfHeight, centerY, planeZ } = REEL;
    const [topLeft, topRight, bottomRight, bottomLeft] = scratch.corners;
    topLeft.set(-halfWidth, centerY + halfHeight, planeZ);
    topRight.set(halfWidth, centerY + halfHeight, planeZ);
    bottomRight.set(halfWidth, centerY - halfHeight, planeZ);
    bottomLeft.set(-halfWidth, centerY - halfHeight, planeZ);
    scratch.corners.forEach((corner, index) => {
      corner.project(camera);
      scratch.points[index].x = (corner.x * 0.5 + 0.5) * size.width;
      scratch.points[index].y = (0.5 - corner.y * 0.5) * size.height;
    });
    reel.sync(scratch.points);
  }, -1);

  return null;
}
