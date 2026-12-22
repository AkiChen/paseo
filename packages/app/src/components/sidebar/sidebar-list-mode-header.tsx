import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { useSidebarListModeStore, type SidebarListMode } from "@/stores/sidebar-list-mode-store";
import { isTrainingDashboardSidebarItem, useSidebarNavItems } from "@/sidebar-nav";
import { LegacyPluginSidebarRow } from "@/plugins/sidebar-items/legacy";

const MODE_OPTIONS: readonly { value: SidebarListMode; labelKey: string; testID: string }[] = [
  {
    value: "workspaces",
    labelKey: "sidebar.listMode.workspaces",
    testID: "sidebar-mode-workspaces",
  },
  { value: "agents", labelKey: "sidebar.listMode.agents", testID: "sidebar-mode-agents" },
];

/**
 * The switch between the workspace tree and the agent list, plus the one action that belongs to
 * the current mode: display preferences configure workspace rows, History is where the agents
 * that have been archived or aged out still live.
 */
export function SidebarListModeHeader({ onBeforeNavigate }: { onBeforeNavigate: () => void }) {
  const { t } = useTranslation();
  const mode = useSidebarListModeStore((state) => state.mode);
  const setMode = useSidebarListModeStore((state) => state.setMode);
  const { items } = useSidebarNavItems("header");
  const shortcut = items.filter((item) => item.visible).find(isTrainingDashboardSidebarItem);
  const options: SegmentedControlOption<SidebarListMode>[] = MODE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
    testID: option.testID,
  }));

  return (
    <View style={styles.container}>
      <SegmentedControl
        size="sm"
        options={options}
        value={mode}
        onValueChange={setMode}
        testID="sidebar-list-mode"
      />
      {shortcut ? (
        <LegacyPluginSidebarRow
          group={shortcut.group}
          onBeforeNavigate={onBeforeNavigate}
          shortcutLabel="训练指标"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[1],
  },
}));
