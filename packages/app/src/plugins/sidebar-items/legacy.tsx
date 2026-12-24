import { router, usePathname } from "expo-router";
import { useCallback, useMemo } from "react";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { DensityIcon } from "@/components/ui/density-icon";
import { usePanelStore } from "@/stores/panel-store";
import { rememberPluginContributionHost } from "../contribution-host";
import { pluginIconComponent } from "../icons";
import { buildPluginSurfaceRoute, hostIdFromPathname } from "../routes";
import { selectPluginSidebarTarget, type PluginSidebarGroup } from "../sidebar-groups";
import type { SidebarItemPresentation } from "./frame";
import { SidebarShortcutButton } from "./shortcut-button";
import { sidebarToolIcon } from "./tool-icons";

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
/**
 * An `addSidebarItem({ id, title, icon, surface })` row. It opens `/sidebar/<id>`, so the screen's
 * header and host switcher belong to this item.
 */
export function LegacyPluginSidebarRow({
  group,
  onBeforeNavigate,
  shortcut,
}: {
  group: Extract<PluginSidebarGroup, { kind: "legacy" }>;
  onBeforeNavigate?: () => void;
  shortcut?: Exclude<SidebarItemPresentation, string>;
}) {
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
  const icon = sidebarToolIcon(group) ?? pluginIconComponent(group.icon);
  const shortcutIcon = useMemo(
    () => (shortcut ? <DensityIcon icon={icon} size="md" color="foreground" /> : null),
    [icon, shortcut],
  );
  const testID = `plugin-sidebar-${group.pluginId}-${group.contributionId}`;
  if (shortcut) {
    return (
      <SidebarShortcutButton
        presentation={shortcut}
        icon={shortcutIcon}
        active={isActive}
        onPress={navigate}
        testID={testID}
      />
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
