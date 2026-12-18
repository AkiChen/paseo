import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import { shownSidebarItems, useSidebarArrangement, type SidebarNavItem } from "@/sidebar-nav";
import { AGENT_USAGE_PLUGIN_ID } from "./overview-model";

export function isAgentUsageSidebarItem(item: SidebarNavItem) {
  return (
    item.kind === "plugin" &&
    item.group.pluginId === AGENT_USAGE_PLUGIN_ID &&
    item.group.contributionId === "usage"
  );
}

export function AgentUsagePluginEntry({ onBeforeNavigate }: { onBeforeNavigate: () => void }) {
  const { t } = useTranslation();
  const { arrangement } = useSidebarArrangement("wide");
  const anchorRef = useRef<View | null>(null);
  const entry = shownSidebarItems(arrangement.footer).find(isAgentUsageSidebarItem);
  const title = t("sidebar.usageOverview.last24h");
  const tooltip = t("sidebar.usageOverview.openDashboard");
  const presentation = useMemo(() => ({ buttonLabel: title, tooltip }), [title, tooltip]);
  if (entry?.kind !== "plugin") {
    return (
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
    );
  }
  return (
    <View ref={anchorRef} collapsable={false} style={styles.entry}>
      <PluginSidebarItem
        group={entry.group}
        section="footer"
        presentation={presentation}
        fallbackAnchorRef={anchorRef}
        onBeforeNavigate={onBeforeNavigate}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  entry: { flexShrink: 1, minWidth: 0 },
  title: {
    paddingLeft: theme.spacing[2],
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    flexShrink: 1,
  },
}));
