import { useCallback } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useAggregatedAgents } from "@/hooks/use-aggregated-agents";
import { usePanelStore } from "@/stores/panel-store";
import { useSidebarListModeStore } from "@/stores/sidebar-list-mode-store";
import { useAgentStatusSummaryItems } from "./agent-status-summary-items";

/**
 * The top bar's live agent pulse. It reads one global aggregate, not the
 * focused workspace, because a failure in another workspace is still the
 * user's failure to deal with.
 */
export function AgentStatusSummary() {
  const { agents } = useAggregatedAgents();
  const desktopAgentListOpen = usePanelStore((state) => state.desktop.agentListOpen);
  const toggleDesktopAgentList = usePanelStore((state) => state.toggleDesktopAgentList);
  const setSidebarListMode = useSidebarListModeStore((state) => state.setMode);

  const handleOpenAgents = useCallback(() => {
    setSidebarListMode("agents");
    if (!desktopAgentListOpen) {
      toggleDesktopAgentList();
    }
  }, [desktopAgentListOpen, setSidebarListMode, toggleDesktopAgentList]);

  const items = useAgentStatusSummaryItems(agents);

  if (items.length === 0) {
    return null;
  }

  return (
    <View style={styles.row} testID="agent-status-summary">
      {items.map((item) => (
        <ToolbarButton
          key={item.key}
          testID={`agent-status-summary-${item.key}`}
          label={item.label}
          onPress={handleOpenAgents}
          style={styles.item}
        >
          {item.icon}
          <Text style={styles.count}>{item.count}</Text>
        </ToolbarButton>
      ))}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    width: "auto",
    paddingHorizontal: theme.spacing[1],
  },
  count: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
    fontVariant: ["tabular-nums"],
  },
}));
