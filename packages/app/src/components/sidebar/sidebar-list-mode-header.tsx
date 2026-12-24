import { useTranslation } from "react-i18next";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { useSidebarListModeStore, type SidebarListMode } from "@/stores/sidebar-list-mode-store";
import { SidebarTools } from "./sidebar-tools";

const MODE_OPTIONS: readonly { value: SidebarListMode; labelKey: string; testID: string }[] = [
  {
    value: "workspaces",
    labelKey: "sidebar.listMode.workspaces",
    testID: "sidebar-mode-workspaces",
  },
  { value: "agents", labelKey: "sidebar.listMode.agents", testID: "sidebar-mode-agents" },
];

export function SidebarListModeHeader({ onBeforeNavigate }: { onBeforeNavigate: () => void }) {
  const { t } = useTranslation();
  const mode = useSidebarListModeStore((state) => state.mode);
  const setMode = useSidebarListModeStore((state) => state.setMode);
  const options: SegmentedControlOption<SidebarListMode>[] = MODE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
    testID: option.testID,
  }));

  return (
    <SidebarTools onBeforeNavigate={onBeforeNavigate}>
      <SegmentedControl
        size="sm"
        options={options}
        value={mode}
        onValueChange={setMode}
        testID="sidebar-list-mode"
      />
    </SidebarTools>
  );
}
