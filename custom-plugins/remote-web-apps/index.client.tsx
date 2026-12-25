import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Icon, type PluginIconProps } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Image } from "react-native";
import { DashboardPanel, DashboardScreen } from "./client/dashboard";
import { dashboardIconUri } from "./client/dashboard-icon";

const dashboardIconSource = { uri: dashboardIconUri };

function DashboardIcon({ size }: PluginIconProps) {
  const style = useMemo(() => ({ width: size, height: size }), [size]);
  return <Image source={dashboardIconSource} style={style} resizeMode="contain" />;
}

function DashboardSidebarIcon({ size, color }: PluginIconProps) {
  const icon = useMemo(
    () => ({
      svg: `<svg viewBox="0 0 24 24" fill="none">
    <path d="M3.5 5v15h17M7.5 15l4-4 3 2.5 4.2-5.2" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="19.3" cy="7.5" r="1.7" fill="${color}" />
  </svg>`,
    }),
    [color],
  );
  return <Icon icon={icon} size={size} color={color} />;
}

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addWorkspacePanel({
    id: "dashboard",
    title: "训练指标对比",
    icon: DashboardIcon,
    Component: DashboardPanel,
  });
  const removeScreen = client.addScreen({
    id: "dashboard",
    title: "训练指标对比",
    Component: DashboardScreen,
  });
  // Paseo 0.21.4's sidebar-linked screens use the registered icon in their title bar.
  const removeSidebarItem = client.addSidebarItem({
    id: "dashboard",
    title: "训练指标对比",
    icon: DashboardSidebarIcon,
    surface: "dashboard",
  });
  return () => {
    removeSidebarItem();
    removeScreen();
    removePanel();
  };
}
