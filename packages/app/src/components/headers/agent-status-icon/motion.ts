import type { ReactNode } from "react";
import type { IndicatorMotion } from "@/components/indicator-motion";

interface MotionDefinition {
  durationMs: number;
  offsets: number[];
  scale?: number[];
  opacity?: number[];
  translateX?: number[];
  rotate?: number[];
}

// The same timing and resting frames on desktop and native clients.
export const statusMotions = {
  waitingBubble: {
    durationMs: 3000,
    offsets: [0, 0.08, 0.15, 0.23, 0.32, 1],
    scale: [1, 1.08, 1, 1.06, 1, 1],
  },
  waitingMark: {
    durationMs: 3000,
    offsets: [0, 0.12, 0.18, 0.26, 0.35, 1],
    opacity: [1, 0.48, 1, 0.48, 1, 1],
  },
  waitingHalo: {
    durationMs: 3000,
    offsets: [0, 0.08, 0.4, 1],
    scale: [0.85, 0.92, 1.19, 1.19],
    opacity: [0, 0.4, 0, 0],
  },
  reviewCheck: {
    durationMs: 3000,
    offsets: [0, 0.09, 0.18, 0.28, 1],
    scale: [1, 0.85, 1.13, 1, 1],
  },
  reviewHalo: {
    durationMs: 3000,
    offsets: [0, 0.12, 0.44, 1],
    scale: [0.9, 0.98, 1.22, 1.22],
    opacity: [0, 0.42, 0, 0],
  },
  runningOrbit: {
    durationMs: 1200,
    offsets: [0, 1],
    rotate: [0, 360],
  },
  runningDot: {
    durationMs: 1200,
    offsets: [0, 0.5, 1],
    opacity: [0.85, 0.45, 0.85],
  },
  failedCross: {
    durationMs: 3000,
    offsets: [0, 0.06, 0.12, 0.18, 0.24, 0.3, 1],
    translateX: [0, -0.8, 0.8, -0.47, 0.47, 0, 0],
  },
  failedHalo: {
    durationMs: 3000,
    offsets: [0, 0.07, 0.3, 1],
    scale: [0.9, 0.98, 1.18, 1.18],
    opacity: [0, 0.35, 0, 0],
  },
} satisfies Record<string, MotionDefinition>;

export type StatusMotion = keyof typeof statusMotions;

export function getStatusMotion(preset: StatusMotion): MotionDefinition {
  return statusMotions[preset];
}

export interface MotionLayerProps {
  preset: StatusMotion;
  motion: IndicatorMotion;
  children: ReactNode;
}
