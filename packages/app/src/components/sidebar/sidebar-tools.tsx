import LayoutGrid from "lucide-react-native/icons/layout-grid";
import Pin from "lucide-react-native/icons/pin";
import PinOff from "lucide-react-native/icons/pin-off";
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { MenuRoot, MenuSurface, useMenuTrigger } from "@/components/ui/menu";
import { useAppSettings } from "@/hooks/use-settings";
import { isPpuUsageSidebarGroup } from "@/plugins/sidebar-groups";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import {
  isThemeWorkshopSidebarItem,
  isTrainingDashboardSidebarItem,
  useSidebarNavItems,
  type PluginSidebarNavItem,
  type SidebarSection,
} from "@/sidebar-nav";

const QUICK_TOOL_LIMIT = 2;

type SidebarTool = PluginSidebarNavItem & { section: SidebarSection };

function defaultPinRank(item: PluginSidebarNavItem): number {
  if (isTrainingDashboardSidebarItem(item)) return 0;
  if (isPpuUsageSidebarGroup(item.group)) return 1;
  return 2;
}

function isPinned(item: PluginSidebarNavItem, pins: Readonly<Record<string, boolean>>) {
  return pins[item.key] ?? defaultPinRank(item) < 2;
}

export function SidebarTools({
  children,
  onBeforeNavigate,
}: {
  children: ReactNode;
  onBeforeNavigate: () => void;
}) {
  const { items: headerItems } = useSidebarNavItems("header");
  const { items: footerItems } = useSidebarNavItems("footer");
  const tools = useMemo<SidebarTool[]>(
    () => [
      ...headerItems.flatMap((item) =>
        item.kind === "plugin" && item.visible ? [{ ...item, section: "header" as const }] : [],
      ),
      ...footerItems.flatMap((item) =>
        item.kind === "plugin" && item.visible && isThemeWorkshopSidebarItem(item)
          ? [{ ...item, section: "footer" as const }]
          : [],
      ),
    ],
    [headerItems, footerItems],
  );
  const [open, setOpen] = useState(false);
  if (tools.length === 0) return <View style={styles.modeRow}>{children}</View>;

  return (
    <MenuRoot compactMode="sheet" open={open} onOpenChange={setOpen}>
      <ToolsContent tools={tools} setOpen={setOpen} onBeforeNavigate={onBeforeNavigate}>
        {children}
      </ToolsContent>
    </MenuRoot>
  );
}

function ToolsContent({
  tools,
  setOpen,
  onBeforeNavigate,
  children,
}: {
  tools: readonly SidebarTool[];
  setOpen: (open: boolean) => void;
  onBeforeNavigate: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const {
    settings: { sidebarToolPins },
    updateSettings,
  } = useAppSettings();
  const trigger = useMenuTrigger();
  const triggerState = useMemo(() => ({ expanded: trigger.open }), [trigger.open]);
  const menuRows = useRef<View | null>(null);
  const pinned = tools
    .filter((item) => isPinned(item, sidebarToolPins))
    .sort((a, b) => defaultPinRank(a) - defaultPinRank(b));
  const ordered = [...pinned, ...tools.filter((item) => !isPinned(item, sidebarToolPins))];
  const overflow = pinned.length - QUICK_TOOL_LIMIT;
  const navigate = useCallback(() => {
    setOpen(false);
    onBeforeNavigate();
  }, [onBeforeNavigate, setOpen]);
  const togglePin = useCallback(
    (item: PluginSidebarNavItem) => {
      void updateSettings((current) => ({
        sidebarToolPins: {
          ...current.sidebarToolPins,
          [item.key]: !isPinned(item, current.sidebarToolPins),
        },
      }));
    },
    [updateSettings],
  );

  return (
    <>
      <View style={styles.modeRow}>
        {children}
        <Button
          {...trigger.webProps}
          ref={trigger.ref}
          collapsable={false}
          variant="ghost"
          size="sm"
          onPress={trigger.onPress}
          leftIcon={LayoutGrid}
          accessibilityState={triggerState}
          testID="sidebar-tools-trigger"
        >
          {t("sidebar.tools.title")}
        </Button>
      </View>
      {pinned.length > 0 ? (
        <View
          style={styles.quickRow}
          testID="sidebar-quick-tools"
          accessibilityLabel={t("sidebar.tools.quick")}
        >
          {pinned.slice(0, QUICK_TOOL_LIMIT).map((item) => (
            <QuickTool key={item.key} item={item} onBeforeNavigate={navigate} />
          ))}
          {overflow > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              style={styles.overflow}
              onPress={trigger.onPress}
              accessibilityLabel={t("sidebar.tools.title")}
              testID="sidebar-tools-overflow"
            >
              {`+${overflow}`}
            </Button>
          ) : null}
        </View>
      ) : null}
      <MenuSurface
        side="bottom"
        align="end"
        offset={6}
        minWidth={250}
        maxWidth={340}
        maxHeight={420}
        scrollable
        sheetTitle={t("sidebar.tools.title")}
        testID="sidebar-tools-menu"
      >
        <View ref={menuRows} collapsable={false} testID="sidebar-tools-list">
          {ordered.map((item) => (
            <ToolMenuRow
              key={item.key}
              item={item}
              pinned={isPinned(item, sidebarToolPins)}
              anchor={menuRows}
              onBeforeNavigate={navigate}
              togglePin={togglePin}
            />
          ))}
        </View>
      </MenuSurface>
    </>
  );
}

function QuickTool({
  item,
  onBeforeNavigate,
}: {
  item: SidebarTool;
  onBeforeNavigate: () => void;
}) {
  const { t } = useTranslation();
  const anchor = useRef<View | null>(null);
  const title = isTrainingDashboardSidebarItem(item)
    ? t("sidebar.tools.training")
    : item.group.title;
  const presentation = useMemo(
    () => ({ buttonLabel: title, tooltip: item.group.title, pill: true }),
    [item.group.title, title],
  );
  return (
    <View ref={anchor} collapsable={false} style={styles.quickItem}>
      <PluginSidebarItem
        group={item.group}
        section={item.section}
        fallbackAnchorRef={anchor}
        onBeforeNavigate={onBeforeNavigate}
        presentation={presentation}
      />
    </View>
  );
}

function ToolMenuRow({
  item,
  pinned,
  anchor,
  onBeforeNavigate,
  togglePin,
}: {
  item: SidebarTool;
  pinned: boolean;
  anchor: RefObject<View | null>;
  onBeforeNavigate: () => void;
  togglePin: (item: PluginSidebarNavItem) => void;
}) {
  const { t } = useTranslation();
  const toggle = useCallback(() => togglePin(item), [item, togglePin]);
  const label = t(pinned ? "sidebar.tools.unpin" : "sidebar.tools.pin", {
    label: item.group.title,
  });
  return (
    <View style={styles.menuRow}>
      <View style={styles.menuItem}>
        <PluginSidebarItem
          group={item.group}
          section={item.section}
          presentation="row"
          fallbackAnchorRef={anchor}
          onBeforeNavigate={onBeforeNavigate}
        />
      </View>
      <Button
        variant="ghost"
        size="sm"
        leftIcon={pinned ? PinOff : Pin}
        onPress={toggle}
        accessibilityLabel={label}
        testID={`sidebar-tool-pin-${item.section === "footer" ? "footer-" : ""}${item.group.pluginId}-${item.group.contributionId}`}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  modeRow: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[1],
  },
  quickRow: {
    paddingHorizontal: theme.spacing[2],
    paddingBottom: theme.spacing[1],
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  quickItem: { minWidth: 0, flexShrink: 1 },
  overflow: { borderRadius: 999 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  menuItem: { flex: 1, minWidth: 0 },
}));
