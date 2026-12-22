import { StyleSheet, View } from "react-native";
import { useIndicatorLoop, type IndicatorLoop } from "@/components/indicator-motion/loop.web";
import { getStatusMotion, statusMotions, type MotionLayerProps, type StatusMotion } from "./motion";

function createLoop(preset: StatusMotion): IndicatorLoop {
  const definition = getStatusMotion(preset);
  return {
    durationMs: definition.durationMs,
    phase: "shared",
    keyframes: definition.offsets.map((offset, index) => ({
      offset,
      opacity: definition.opacity?.[index] ?? 1,
      transform: `scale(${definition.scale?.[index] ?? 1}) translateX(${definition.translateX?.[index] ?? 0}px) rotate(${definition.rotate?.[index] ?? 0}deg)`,
      easing: definition.rotate ? "linear" : "ease-in-out",
    })),
  };
}

const loops = Object.fromEntries(
  (Object.keys(statusMotions) as StatusMotion[]).map((preset) => [preset, createLoop(preset)]),
) as Record<StatusMotion, IndicatorLoop>;

const resting = Object.fromEntries(
  (Object.keys(statusMotions) as StatusMotion[]).map((preset) => [
    preset,
    { opacity: getStatusMotion(preset).opacity?.[0] ?? 1 },
  ]),
) as Record<StatusMotion, { opacity: number }>;

export function MotionLayer({ preset, motion, children }: MotionLayerProps) {
  const ref = useIndicatorLoop(motion === "moving" ? loops[preset] : null);
  return (
    <View ref={ref} style={[StyleSheet.absoluteFill, resting[preset]]}>
      {children}
    </View>
  );
}
