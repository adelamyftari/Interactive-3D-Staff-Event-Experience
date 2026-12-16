"use client";

import { gsap } from "gsap";
import { useRef, type ButtonHTMLAttributes } from "react";

/**
 * A word that acts as a button. No box, no icon: a hairline draws in on hover (CSS) and the
 * label gives a little under the finger (GSAP).
 */
export function QuietButton({ className = "", onPointerDown, onPointerUp, onPointerLeave, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const ref = useRef<HTMLButtonElement>(null);
  const release = () => gsap.to(ref.current, { y: 0, opacity: 1, duration: 0.5, ease: "power3.out", overwrite: true });
  return (
    <button
      ref={ref}
      type="button"
      className={`quiet-link pointer-events-auto ${className}`}
      onPointerDown={(event) => {
        if (!event.currentTarget.disabled) gsap.to(ref.current, { y: 1.5, opacity: 0.7, duration: 0.12, ease: "power2.out", overwrite: true });
        onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        release();
        onPointerUp?.(event);
      }}
      onPointerLeave={(event) => {
        release();
        onPointerLeave?.(event);
      }}
      {...rest}
    />
  );
}
