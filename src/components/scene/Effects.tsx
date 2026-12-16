"use client";

import { Bloom, EffectComposer, FXAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { HalfFloatType } from "three";

/**
 * One merged post-processing pass, anti-aliased with FXAA (one pass; SMAA's three cost about five
 * frames a second on integrated graphics, and the names are HTML, so they never go through it). Bloom only picks up what is brighter than white, which in this
 * scene means the lit letters of the sign and the status window: the cabinet itself never glows.
 */
export function Effects({ bloom }: { bloom: boolean }) {
  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} enableNormalPass={false}>
      {/* Left out entirely on the lighter quality steps, rather than run at zero. */}
      {bloom ? <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.2} intensity={0.42} radius={0.55} /> : <></>}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.3} darkness={0.6} />
      <FXAA />
    </EffectComposer>
  );
}
