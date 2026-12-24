import type { PluginIconProps } from "@getpaseo/plugin";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import {
  isPpuUsageSidebarGroup,
  isTrainingDashboardGroup,
  type PluginSidebarGroup,
} from "../sidebar-groups";

function TrainingMetricsIcon({ size, color }: PluginIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M3.5 5v15h17"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="m7.5 15 4-4 3 2.5 4.2-5.2"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={19.3} cy={7.5} r={1.7} fill={color} />
    </Svg>
  );
}

function PpuUsageIcon({ size, color }: PluginIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Rect x={5.4} y={5.4} width={13.2} height={13.2} rx={2.5} stroke={color} strokeWidth={1.8} />
      <Path
        d="M9 3v2.4m6-2.4v2.4M9 18.6V21m6-2.4V21M3 9h2.4M3 15h2.4M18.6 9H21m-2.4 6H21M9 14v-2m3 2v-4m3 4v-5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function sidebarToolIcon(group: PluginSidebarGroup) {
  if (isTrainingDashboardGroup(group)) return TrainingMetricsIcon;
  if (isPpuUsageSidebarGroup(group)) return PpuUsageIcon;
  return undefined;
}
