import { useMemo } from "react";
import { Animated, StyleSheet } from "react-native";
import { sharedIndicatorClock, useRunningClock } from "@/components/indicator-motion/clock";
import { getStatusMotion, type MotionLayerProps, type StatusMotion } from "./motion";

function createMotionStyle(preset: StatusMotion) {
  const definition = getStatusMotion(preset);
  const cycle = sharedIndicatorClock.cycle(definition.durationMs);
  const inputRange = definition.offsets.map((offset) => offset * definition.durationMs);
  return {
    opacity: definition.opacity
      ? cycle.interpolate({ inputRange, outputRange: definition.opacity })
      : 1,
    transform: [
      {
        scale: definition.scale
          ? cycle.interpolate({ inputRange, outputRange: definition.scale })
          : 1,
      },
      {
        translateX: definition.translateX
          ? cycle.interpolate({ inputRange, outputRange: definition.translateX })
          : 0,
      },
      {
        rotate: definition.rotate
          ? cycle.interpolate({
              inputRange,
              outputRange: definition.rotate.map((angle) => `${angle}deg`),
            })
          : "0deg",
      },
    ],
  };
}

export function MotionLayer({ preset, motion, children }: MotionLayerProps) {
  const animated = useMemo(() => createMotionStyle(preset), [preset]);
  const resting = useMemo(() => ({ opacity: getStatusMotion(preset).opacity?.[0] ?? 1 }), [preset]);
  useRunningClock(sharedIndicatorClock, motion === "moving");
  return (
    <Animated.View style={[StyleSheet.absoluteFill, motion === "resting" ? resting : animated]}>
      {children}
    </Animated.View>
  );
}
