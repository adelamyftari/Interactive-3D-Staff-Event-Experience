"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { usePresentation } from "@/store/presentation";
import { QuietButton } from "./QuietButton";

/** One short message at a time, low in the frame, with an optional action such as Undo. */
export function Toast() {
  const toast = usePresentation((state) => state.toast);
  const dismiss = usePresentation((state) => state.dismissToast);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => dismiss(toast.id), toast.action ? 7000 : 5200);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  useGSAP(() => {
    if (toast) gsap.fromTo(root.current, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, ease: "power3.out" });
  }, [toast?.id]);

  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[10vh] z-40 flex justify-center px-6">
      <div
        ref={root}
        role="status"
        className="pointer-events-auto flex max-w-[44rem] items-baseline gap-6 border-t border-line-strong bg-room/90 px-1 pt-3 text-[14px] leading-snug font-medium text-ink"
      >
        <span>{toast.text}</span>
        {toast.action && (
          <QuietButton
            className="shrink-0 font-semibold text-ink"
            onClick={() => {
              toast.action?.run();
              dismiss(toast.id);
            }}
          >
            {toast.action.label}
          </QuietButton>
        )}
      </div>
    </div>
  );
}
