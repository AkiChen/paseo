import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { PluginIconProps } from "@getpaseo/plugin/client/ui";
import { Image } from "react-native";
import { DashboardPanel, DashboardScreen } from "./client/dashboard";
import { dashboardIconUri } from "./client/dashboard-icon";

function DashboardIcon({ size }: PluginIconProps) {
  return (
    <Image
      source={{ uri: dashboardIconUri }}
      style={{ width: size, height: size }}
      resizeMode="contain"
    />
  );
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
    icon: DashboardIcon,
    surface: "dashboard",
  });
  return () => {
    removeSidebarItem();
    removeScreen();
    removePanel();
  };
}
