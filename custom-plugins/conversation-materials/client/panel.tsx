import { useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useAgent,
  useComposers,
  useRpc,
  useTranslation,
  useWorkspaceLayout,
  openExternalUrl,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Markdown,
  ScrollView,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { listRpc, previewRpc, type Category, type Material } from "../shared/contracts";
import { messages } from "./messages";

type Theme = PluginWorkspacePanelProps["theme"];

function Action({
  label,
  icon,
  onPress,
  theme,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  theme: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        padding: 7,
        borderRadius: 6,
      }}
    >
      <Icon name={icon} size={14} color={theme.colors.foregroundMuted} />
      <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

function fileIcon(item: Material) {
  if (item.origin === "diagram") return "Workflow";
  if (item.targetKind === "web") return "Globe";
  if (/\.(png|jpe?g|gif|svg|webp)$/i.test(item.target)) return "Image";
  if (/\.(csv|xlsx?|tsv)$/i.test(item.target)) return "Table";
  return "FileText";
}

const MAX_TEXT_PREVIEW_CHARS = 20_000;
const MAX_TEXT_PREVIEW_LINES = 1000;

function TextFilePreview({ text, theme }: { text: string; theme: Theme }) {
  const { t } = useTranslation(messages);
  const allLines = text.slice(0, MAX_TEXT_PREVIEW_CHARS).split(/\r\n|\r|\n/);
  const lines = allLines.slice(0, MAX_TEXT_PREVIEW_LINES);
  const size = theme.fontSize?.code ?? 12;
  const font = {
    fontFamily: theme.fontFamily?.mono ?? "monospace",
    fontSize: size,
    lineHeight: Math.ceil(size * 1.5),
  };
  const gutterWidth = Math.max(3, String(lines.length).length) * size * 0.65 + 10;
  return (
    <View testID="materials-text-preview">
      {lines.map((line, index) => (
        <View key={index} style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <Text
            selectable={false}
            style={{
              ...font,
              width: gutterWidth,
              flexShrink: 0,
              paddingRight: 8,
              textAlign: "right",
              color: theme.colors.foregroundMuted,
            }}
          >
            {index + 1}
          </Text>
          <Text
            selectable
            style={{ ...font, flex: 1, minWidth: 0, color: theme.colors.foreground }}
          >
            {line || " "}
          </Text>
        </View>
      ))}
      {text.length > MAX_TEXT_PREVIEW_CHARS || allLines.length > MAX_TEXT_PREVIEW_LINES ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {t("previewTruncated")}
        </Text>
      ) : null}
    </View>
  );
}

const MATERIAL_ROW_HEIGHT = 48;
const COMPACT_ROW_LIMIT = 3;

function MaterialRows({
  category,
  items,
  selectedId,
  compact,
  onSelect,
  theme,
}: {
  category: Category;
  items: Material[];
  selectedId?: string;
  compact: boolean;
  onSelect: (item: Material) => void;
  theme: Theme;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const scroll = useRef<NativeScrollView>(null);
  const offset = useRef(0);
  const selectedIndex = items.findIndex((item) => item.id === selectedId);
  const height =
    (compact ? Math.min(items.length, COMPACT_ROW_LIMIT) : items.length) * MATERIAL_ROW_HEIGHT;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!compact) {
        scroll.current?.scrollTo({ y: 0, animated: false });
        return;
      }
      if (selectedIndex < 0) return;
      const start = selectedIndex * MATERIAL_ROW_HEIGHT;
      const end = start + MATERIAL_ROW_HEIGHT;
      const y = offset.current;
      if (start < y || end > y + height) {
        scroll.current?.scrollTo({
          y: start < y ? start : end - height,
          animated: false,
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [compact, selectedIndex, height]);

  return (
    <ScrollView
      ref={scroll}
      testID={`materials-rows-${category}`}
      style={{ height, flexGrow: 0, flexShrink: 0 }}
      scrollEnabled={compact}
      nestedScrollEnabled
      showsVerticalScrollIndicator={compact && items.length > COMPACT_ROW_LIMIT}
      scrollEventThrottle={16}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.y;
      }}
    >
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          onPress={() => onSelect(item)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 9,
            paddingHorizontal: 8,
            height: MATERIAL_ROW_HEIGHT,
            flexShrink: 0,
            borderRadius: 6,
            backgroundColor: selectedId === item.id ? c.surface2 : c.surface0,
          }}
        >
          <Icon name={fileIcon(item)} size={19} color={c.foregroundMuted} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 13, lineHeight: 17 }}>
              {item.title}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: c.foregroundMuted, fontSize: 11, lineHeight: 15 }}
            >
              {t(item.origin)} · {item.target}
            </Text>
          </View>
          <Icon name="ChevronRight" size={13} color={c.foregroundMuted} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function MaterialsPanel({ workspaceId, theme }: PluginWorkspacePanelProps) {
  const focused = useWorkspaceLayout(workspaceId, (state) => {
    const tab = state.tabs.find((t) => t.id === state.focusedTabId);
    return tab?.panelId === "paseo/agent" && typeof tab.params.agentId === "string"
      ? tab.params.agentId
      : null;
  });
  const first = useWorkspaceLayout(workspaceId, (state) => {
    const agent = state.tabs.find(
      (t) => t.panelId === "paseo/agent" && typeof t.params.agentId === "string",
    );
    return typeof agent?.params.agentId === "string" ? agent.params.agentId : null;
  });
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (focused) setLast(focused);
  }, [focused]);
  const agentId = focused ?? last ?? first;
  const { t } = useTranslation(messages);
  if (!agentId)
    return <Text style={{ padding: 12, color: theme.colors.foregroundMuted }}>{t("noAgent")}</Text>;
  return <AgentMaterials key={agentId} agentId={agentId} workspaceId={workspaceId} theme={theme} />;
}

function AgentMaterials({
  agentId,
  workspaceId,
  theme,
}: {
  agentId: string;
  workspaceId: string;
  theme: Theme;
}) {
  const { t, locale } = useTranslation(messages);
  const c = theme.colors;
  const toast = useToast();
  const layout = useWorkspaceLayout(workspaceId);
  const agent = useAgent(agentId, (record) => ({ title: record.title }));
  const composers = useComposers({ agentId });
  const list = useRpc(listRpc);
  const preview = useRpc(previewRpc);
  const queryClient = useQueryClient();
  const key = ["conversation-materials", agentId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => list({ agentId }),
    refetchInterval: 15_000,
    retry: false,
  });
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Material | null>(null);
  const compact = selected !== null;
  const listScroll = useRef<NativeScrollView>(null);
  const listOffset = useRef(0);
  const savedListOffset = useRef(0);
  const selectedCategory = selected?.category;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (selectedCategory === "source") {
        listScroll.current?.scrollToEnd({ animated: false });
      } else {
        listScroll.current?.scrollTo({
          y: selectedCategory ? 0 : savedListOffset.current,
          animated: false,
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedCategory]);
  const selectMaterial = (material: Material) => {
    if (!compact) savedListOffset.current = listOffset.current;
    setSelected(material);
  };
  const [collapsed, setCollapsed] = useState<Record<Category, boolean>>({
    output: false,
    source: false,
  });
  const details = useQuery({
    queryKey: [
      "conversation-material-preview",
      agentId,
      selected?.id,
      selected?.snapshot,
      selected?.timestamp,
    ],
    queryFn: () => preview({ agentId, id: selected!.id }),
    enabled: Boolean(selected && selected.targetKind === "file"),
    retry: false,
  });
  const items = (query.data?.items ?? []).filter((item) =>
    (item.title + " " + item.target)
      .toLocaleLowerCase()
      .includes(filter.trim().toLocaleLowerCase()),
  );
  const guarded = (fn: () => void | Promise<void>) => {
    void Promise.resolve()
      .then(fn)
      .catch((error) => toast.error(String(error)));
  };
  const open = (item: Material) =>
    guarded(async () => {
      if (item.targetKind === "web") await openExternalUrl(item.target);
      else
        layout.open({
          panelId: "paseo/file",
          params: { path: item.snapshot ?? item.target },
        });
    });
  const refresh = () =>
    guarded(async () => {
      queryClient.setQueryData(key, await list({ agentId, refresh: true }));
    });
  const attach = (item: Material) =>
    guarded(async () => {
      const composer = composers[0];
      if (!composer) return;
      composer.insertText(item.target + "\n");
      await composer.focus();
    });
  return (
    <View
      style={{
        flex: 1,
        minHeight: 0,
        backgroundColor: c.surface0,
        padding: 14,
        gap: 10,
      }}
      testID="conversation-materials-panel"
    >
      <ScrollView
        ref={listScroll}
        testID="materials-list"
        style={{
          flexGrow: compact ? 0 : 1,
          flexShrink: 1,
          minHeight: 0,
          maxHeight: compact ? "60%" : undefined,
        }}
        contentContainerStyle={{ gap: 12 }}
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={(event) => {
          listOffset.current = event.nativeEvent.contentOffset.y;
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text
            style={{
              color: c.foreground,
              fontWeight: "600",
              fontSize: 14,
              flex: 1,
            }}
            numberOfLines={1}
          >
            {agent?.title || t("title")}
          </Text>
          <Action theme={theme} label={t("refresh")} icon="RefreshCw" onPress={refresh} />
        </View>
        <TextInput
          value={filter}
          onChangeText={setFilter}
          placeholder={t("filter")}
          placeholderTextColor={c.foregroundMuted}
          style={{
            // The web focus outline extends beyond the input's border; the scroll view clips it
            // unless there is room on both sides.
            marginHorizontal: 4,
            minWidth: 0,
            borderColor: c.border,
            borderWidth: 1,
            borderRadius: 7,
            padding: 9,
            color: c.foreground,
          }}
        />
        {query.isPending ? <Text style={{ color: c.foregroundMuted }}>{t("loading")}</Text> : null}
        {query.error ? (
          <Text style={{ color: c.foregroundMuted }}>{query.error.message}</Text>
        ) : null}
        {(["output", "source"] as const).map((category) => {
          const matching = items.filter((item) => item.category === category);
          const isCollapsed = collapsed[category];
          return (
            <View
              key={category}
              testID={`materials-section-${category}`}
              style={{
                gap: 6,
                paddingBottom: 12,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(category)}
                accessibilityState={{ expanded: !isCollapsed }}
                onPress={() => {
                  setCollapsed((current) => ({
                    ...current,
                    [category]: !current[category],
                  }));
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingVertical: 7,
                }}
              >
                <Text style={{ color: c.foregroundMuted, fontWeight: "600" }}>
                  {t(category)} ({matching.length})
                </Text>
                <Icon
                  name={isCollapsed ? "ChevronRight" : "ChevronDown"}
                  size={16}
                  color={c.foregroundMuted}
                />
              </Pressable>
              {!isCollapsed && matching.length === 0 ? (
                <Text style={{ color: c.foregroundMuted, paddingVertical: 5 }}>{t("none")}</Text>
              ) : null}
              {!isCollapsed && matching.length > 0 ? (
                <MaterialRows
                  category={category}
                  items={matching}
                  selectedId={selected?.id}
                  compact={compact}
                  onSelect={selectMaterial}
                  theme={theme}
                />
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      {selected ? (
        <View
          testID="materials-preview"
          style={{
            flex: 1,
            minHeight: 0,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: c.border,
            padding: 10,
            gap: 7,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text numberOfLines={2} style={{ flex: 1, fontWeight: "600", color: c.foreground }}>
              {selected.title}
            </Text>
            <Action
              theme={theme}
              label={t("closePreview")}
              icon="X"
              onPress={() => setSelected(null)}
            />
          </View>
          <ScrollView
            key={selected.id}
            testID="materials-preview-scroll"
            style={{ flex: 1, minHeight: 0 }}
            contentContainerStyle={{ gap: 7 }}
          >
            {details.data?.dataUri ? (
              <Image
                source={{ uri: details.data.dataUri }}
                resizeMode="contain"
                style={{ width: "100%", height: 200 }}
              />
            ) : null}
            {details.data?.markdown !== undefined ? (
              <Markdown>{details.data.markdown}</Markdown>
            ) : details.data?.text !== undefined ? (
              /\.(md|markdown|mdown|mkd)$/i.test(selected.target) ? (
                <Markdown>{details.data.text}</Markdown>
              ) : (
                <TextFilePreview text={details.data.text} theme={theme} />
              )
            ) : null}
            {details.data?.message || details.error ? (
              <Text style={{ color: c.foregroundMuted }}>
                {details.data?.message ?? t("unavailable")}
              </Text>
            ) : null}
            <Text selectable style={{ color: c.foregroundMuted, fontSize: 12 }}>
              {selected.target}
            </Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
              {t(selected.origin)} · {new Date(selected.timestamp).toLocaleString(locale)}{" "}
              {selected.seq !== null ? `· ${t("recorded")} ${selected.seq}` : ""}{" "}
              {selected.snapshot ? `· ${t("snapshot")}` : ""}
            </Text>
          </ScrollView>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            <Action
              theme={theme}
              label={t(selected.targetKind === "web" ? "openWeb" : "open")}
              icon="ExternalLink"
              onPress={() => open(selected)}
            />
            <Action
              theme={theme}
              label={t("copy")}
              icon="Copy"
              onPress={() => guarded(() => copyText(selected.target))}
            />
            {composers.length > 0 ? (
              <Action
                theme={theme}
                label={t("attach")}
                icon="MessageSquarePlus"
                onPress={() => attach(selected)}
              />
            ) : null}
            <Action
              theme={theme}
              label={t("back")}
              icon="MessageSquare"
              onPress={() =>
                guarded(() => {
                  layout.open({
                    panelId: "paseo/agent",
                    params: { agentId },
                  });
                })
              }
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}
