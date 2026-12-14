"use client";

import { LazyMotion, MotionConfig, m, type HTMLMotionProps } from "framer-motion";
import type { ReactNode } from "react";

const loadFeatures = () => import("./features").then((r) => r.default);

/** Wrap a page once: lazy-loads the animation features and honours the OS "reduce motion" setting. */
export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Fades content up the first time it scrolls into view. Use below the fold only (above it, content must paint immediately). */
export function Reveal({ delay = 0, y = 16, ...props }: HTMLMotionProps<"div"> & { delay?: number; y?: number }) {
  return (
    <m.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -60px 0px" }}
      transition={{ duration: 0.5, ease: EASE_OUT, delay }}
      {...props}
    />
  );
}
