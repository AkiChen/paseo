import { router, usePathname } from "expo-router";
import { useCallback } from "react";
import { Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { DensityIcon } from "@/components/ui/density-icon";
import { useIsCompactFormFactor } from "@/constants/layout";
import { usePanelStore } from "@/stores/panel-store";
import { rememberPluginContributionHost } from "../contribution-host";
import { pluginIconComponent } from "../icons";
import { buildPluginSurfaceRoute, hostIdFromPathname } from "../routes";
import { selectPluginSidebarTarget, type PluginSidebarGroup } from "../sidebar-groups";

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
/**
 * An `addSidebarItem({ id, title, icon, surface })` row. It opens `/sidebar/<id>`, so the screen's
 * header and host switcher belong to this item.
 */
export function LegacyPluginSidebarRow({
  group,
  onBeforeNavigate,
  shortcutLabel,
}: {
  group: Extract<PluginSidebarGroup, { kind: "legacy" }>;
  onBeforeNavigate?: () => void;
  shortcutLabel?: string;
}) {
  const compact = useIsCompactFormFactor();
  const pathname = usePathname();
  const identity = { kind: "sidebar", id: group.contributionId } as const;
  const target = selectPluginSidebarTarget(group, hostIdFromPathname(pathname));
  const route = buildPluginSurfaceRoute(target.plugin.serverId, group.pluginId, identity);
  const isActive = group.targets.some(
    (candidate) =>
      pathname === buildPluginSurfaceRoute(candidate.plugin.serverId, group.pluginId, identity),
  );
  const navigate = useCallback(() => {
    rememberPluginContributionHost(group.key, target.plugin.serverId);
    onBeforeNavigate?.();
    usePanelStore.getState().showMobileAgent();
    router.push(route);
  }, [group.key, onBeforeNavigate, route, target.plugin.serverId]);
  const icon = pluginIconComponent(group.icon);
  const testID = `plugin-sidebar-${group.pluginId}-${group.contributionId}`;
  if (shortcutLabel) {
    return (
      <ToolbarButton
        label={group.title}
        selected={isActive}
        compact={compact}
        onPress={navigate}
        testID={testID}
        style={styles.shortcut}
      >
        <DensityIcon icon={icon} size="md" color="foreground" />
        <Text numberOfLines={1} style={styles.shortcutLabel}>
          {shortcutLabel}
        </Text>
      </ToolbarButton>
    );
  }
  return (
    <SidebarHeaderRow
      icon={icon}
      label={group.title}
      onPress={navigate}
      isActive={isActive}
      testID={testID}
      variant="compact"
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  shortcut: {
    width: "auto",
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
  },
  shortcutLabel: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));
