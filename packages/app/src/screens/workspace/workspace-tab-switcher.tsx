import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ListFilter } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EditingTextInput } from "@/components/ui/text-input";
import { ToolbarButton, paneContentToolbarIconSize } from "@/components/ui/pane-content-toolbar";
import {
  WorkspaceTabIcon,
  WorkspaceTabPresentationResolver,
  type WorkspaceTabPresentation,
} from "@/screens/workspace/workspace-tab-presentation";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";

interface WorkspaceTabSwitcherModel {
  tabs: ReadonlyMap<string, WorkspaceTabDescriptor>;
  activeTabId: string | null;
  navigateToTab: (tabId: string) => void;
}

export const WorkspaceTabSwitcherContext = createContext<WorkspaceTabSwitcherModel | null>(null);

const FilterIcon = withUnistyles(ListFilter, (theme) => ({
  color: theme.colors.foregroundExtraMuted,
}));

export function WorkspaceTabSwitcher({
  serverId,
  workspaceId,
}: {
  serverId: string;
  workspaceId: string;
}) {
  const model = useContext(WorkspaceTabSwitcherContext);
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const resetQuery = useCallback(() => setQuery(""), []);
  if (!model?.tabs.size) return null;

  const label = t("workspace.tabs.actions.searchTabs");
  const filter = query.trim().toLocaleLowerCase();
  return (
    <DropdownMenu onOpenChange={resetQuery}>
      <ToolbarButton kind="menu" label={label} testID="workspace-tab-switcher">
        <FilterIcon size={paneContentToolbarIconSize(false)} />
      </ToolbarButton>
      <DropdownMenuContent
        side="bottom"
        align="end"
        offset={4}
        width={340}
        maxHeight={360}
        scrollable
      >
        <EditingTextInput
          accessibilityLabel={label}
          placeholder={label}
          autoFocus
          initialValue={query}
          onChangeText={setQuery}
          style={styles.search}
          placeholderTextColor={styles.placeholder.color}
        />
        {Array.from(model.tabs.values(), (tab) => (
          <WorkspaceTabPresentationResolver
            key={tab.tabId}
            tab={tab}
            serverId={serverId}
            workspaceId={workspaceId}
          >
            {(presentation) =>
              `${presentation.label} ${presentation.tooltip}`
                .toLocaleLowerCase()
                .includes(filter) ? (
                <TabSwitcherItem
                  tabId={tab.tabId}
                  model={model}
                  presentation={presentation}
                  fallbackTitle={t("common.states.loading")}
                />
              ) : null
            }
          </WorkspaceTabPresentationResolver>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TabSwitcherItem({
  tabId,
  model,
  presentation,
  fallbackTitle,
}: {
  tabId: string;
  model: WorkspaceTabSwitcherModel;
  presentation: WorkspaceTabPresentation;
  fallbackTitle: string;
}) {
  const { navigateToTab, activeTabId } = model;
  const select = useCallback(() => navigateToTab(tabId), [navigateToTab, tabId]);
  const icon = useMemo(
    () => <WorkspaceTabIcon presentation={presentation} backdrop="surface1" />,
    [presentation],
  );
  return (
    <DropdownMenuItem
      selected={tabId === activeTabId}
      showSelectedCheck
      leading={icon}
      tooltip={presentation.tooltip}
      onSelect={select}
    >
      {presentation.label || presentation.tooltip || fallbackTitle}
    </DropdownMenuItem>
  );
}

const styles = StyleSheet.create((theme) => ({
  placeholder: { color: theme.colors.foregroundMuted },
  search: {
    margin: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    height: 32,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));
