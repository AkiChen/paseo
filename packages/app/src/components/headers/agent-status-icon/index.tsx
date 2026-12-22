import { View, StyleSheet } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useIndicatorMotion } from "@/components/indicator-motion";
import type { AgentStatusSummaryCounts } from "../agent-status-summary-model";
import { MotionLayer } from "./motion-layer";

const SIZE = 16;
const svgProps = {
  width: SIZE,
  height: SIZE,
  viewBox: "0 0 24 24",
  fill: "none",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const styles = StyleSheet.create({
  container: { width: SIZE, height: SIZE, flexShrink: 0, overflow: "visible" },
});

interface AgentStatusIconProps {
  status: keyof AgentStatusSummaryCounts;
  color: string;
}

export function AgentStatusIcon({ status, color }: AgentStatusIconProps) {
  const motion = useIndicatorMotion();
  return (
    <View aria-hidden style={styles.container} testID={`agent-status-icon-${status}`}>
      {status === "waiting" && (
        <>
          <MotionLayer preset="waitingHalo" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Circle cx={12} cy={12} r={9} strokeWidth={1.1} />
            </Svg>
          </MotionLayer>
          <MotionLayer preset="waitingBubble" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3 20.5l1.5-4.6a8.5 8.5 0 1 1 16-4.4Z" />
            </Svg>
            <MotionLayer preset="waitingMark" motion={motion}>
              <Svg {...svgProps} stroke={color}>
                <Path d="M12 7.5v5" />
                <Circle cx={12} cy={15.5} r={0.65} fill={color} stroke="none" />
              </Svg>
            </MotionLayer>
          </MotionLayer>
        </>
      )}
      {status === "attention" && (
        <>
          <MotionLayer preset="reviewHalo" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Circle cx={12} cy={12} r={9} strokeWidth={1.2} />
            </Svg>
          </MotionLayer>
          <Svg {...svgProps} stroke={color}>
            <Circle cx={12} cy={12} r={8.5} />
          </Svg>
          <MotionLayer preset="reviewCheck" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Path d="m8 12 2.8 2.8L16 9.6" />
            </Svg>
          </MotionLayer>
        </>
      )}
      {status === "running" && (
        <>
          <Svg {...svgProps} stroke={color}>
            <Circle cx={12} cy={12} r={8.5} opacity={0.2} />
          </Svg>
          <MotionLayer preset="runningOrbit" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" strokeWidth={2.3} />
            </Svg>
          </MotionLayer>
          <MotionLayer preset="runningDot" motion={motion}>
            <Svg {...svgProps}>
              <Circle cx={12} cy={12} r={2.1} fill={color} stroke="none" />
            </Svg>
          </MotionLayer>
        </>
      )}
      {status === "failed" && (
        <>
          <MotionLayer preset="failedHalo" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Circle cx={12} cy={12} r={9} strokeWidth={1.1} />
            </Svg>
          </MotionLayer>
          <Svg {...svgProps} stroke={color}>
            <Circle cx={12} cy={12} r={8.5} />
          </Svg>
          <MotionLayer preset="failedCross" motion={motion}>
            <Svg {...svgProps} stroke={color}>
              <Path d="m9 9 6 6m0-6-6 6" />
            </Svg>
          </MotionLayer>
        </>
      )}
    </View>
  );
}
