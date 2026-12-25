import { Archive, Folder, FolderOpen, Trash2 } from "lucide-react-native";
import Pencil from "lucide-react-native/icons/pencil";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AdaptiveRenameModal } from "@/components/rename-modal";
import { DensityIcon } from "@/components/ui/density-icon";
import { AgentStatusDot } from "@/components/agent-status-dot";
import { useAgentStatusSummaryItems } from "@/components/headers/agent-status-summary-items";
import { getModelIcon } from "@/components/model-icons";
import { SidebarAgentListSkeleton } from "@/components/sidebar-agent-list-skeleton";
import { StatusRing } from "@/components/status-ring";
import { STATUS_RING_FRAME_SIZE } from "@/components/status-ring/geometry";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MenuSubTrigger } from "@/components/ui/menu";
import { useOptionalToast } from "@/contexts/toast-context";
import { useAggregatedAgents, type AggregatedAgent } from "@/hooks/use-aggregated-agents";
import { useArchiveAgent } from "@/hooks/use-archive-agent";
import { useCompactTimeAgo } from "@/hooks/use-time-ago";
import { useDeleteAgent, type DeleteAgentInput } from "@/hooks/use-delete-agent";
import { useAppSettings } from "@/hooks/use-settings";
import { useHostProjects } from "@/projects/host-projects";
import { getHostRuntimeStore, useHosts } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import {
  favoriteAgentKey,
  useSidebarFavoriteAgentsStore,
} from "@/stores/sidebar-favorite-agent-rows-store";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import { FavoriteMenuItemContent } from "@/components/sidebar/favorite-menu-item";
import { SidebarStarBadge } from "@/components/sidebar/sidebar-star-badge";
import { SidebarGroupChevron } from "@/components/sidebar/sidebar-group-header";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { SidebarAgentUsage } from "@/components/sidebar/sidebar-agent-usage";
import { SidebarGroupToggleRow } from "@/components/sidebar/sidebar-group-toggle-row";
import { useSidebarListBottomInsets } from "@/components/sidebar/sidebar-list-scroll";
import { useLimitedSidebarGroup } from "@/components/sidebar/use-limited-sidebar-group";
import { deriveIdentityColorName, identityForeground } from "@/styles/identity-colors";
import { desaturateHexColor } from "@/utils/color";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { confirmDialog } from "@/utils/confirm-dialog";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import {
  AGENT_TOPIC_DETAILS_LABEL,
  AGENT_TOPIC_ID_LABEL,
  AGENT_TOPIC_LABEL,
  AGENT_TOPIC_MAX_LENGTH,
  type AgentTopicDetails,
  type AgentTopic,
  buildAgentTopics,
  buildRecentAgentSections,
  type RecentAgentGroup,
  getAgentTopicId,
  getRecentAgentBucket,
  selectRecentAgents,
} from "./sidebar-recent-agents-model";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";

const foregroundMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const destructiveColorMapping = (theme: Theme) => ({ color: theme.colors.destructive });
const mutedRefreshMapping = (theme: Theme) => ({
  tintColor: theme.colors.foregroundMuted,
  colors: [theme.colors.foregroundMuted],
});
const ThemedRefreshControl = withUnistyles(RefreshControl);
const ThemedArchive = withUnistyles(Archive);
const ThemedPencil = withUnistyles(Pencil);
const ThemedTrash = withUnistyles(Trash2);
const archiveLeadingIcon = <ThemedArchive size={14} uniProps={foregroundMutedColorMapping} />;
const renameLeadingIcon = <ThemedPencil size={14} uniProps={foregroundMutedColorMapping} />;
const deleteLeadingIcon = <ThemedTrash size={14} uniProps={destructiveColorMapping} />;
const TOPIC_HEADER_HEIGHT = 36;
const COMPACT_TOPIC_ROWS = 3;

/** A favorite is always resolved from the aggregated list, so its workspace is known. */
type FavoriteAgent = AggregatedAgent & { workspaceId: string };

type AgentNameEditor =
  | { kind: "topic"; target: DeleteAgentInput }
  | { kind: "rename"; target: DeleteAgentInput; currentTitle: string }
  | { kind: "renameTopic"; topicId: string; currentTitle: string };

interface SidebarRecentAgentsListProps {
  /** Whether the sidebar is on screen. Directory demand is only held while it is. */
  active: boolean;
  /** Runs before the agent opens, so compact layouts can close their overlay first. */
  onBeforeNavigate?: () => void;
}

/**
 * The sidebar's Agents mode: every root agent across hosts, grouped by status.
 *
 * Workspace membership is deliberately not a grouping here. The point of the mode is to reach an
 * agent without first finding its workspace. Each row follows that workspace's current branch.
 */
export function SidebarRecentAgentsList({
  active,
  onBeforeNavigate,
}: SidebarRecentAgentsListProps) {
  const { t } = useTranslation();
  const {
    settings: { compactAgentGroups },
  } = useAppSettings();
  const agentScroll = useRef<ScrollView>(null);
  const { list: bottomClearance } = useSidebarListBottomInsets();
  const bottomClearanceStyle = useMemo(() => ({ height: bottomClearance }), [bottomClearance]);
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const projects = useHostProjects(serverIds);
  const projectKeyByWorkspace = useMemo(
    () =>
      new Map(
        projects.flatMap((project) =>
          project.workspaceKeys.map((key) => [key, project.viewKey] as const),
        ),
      ),
    [projects],
  );
  const { deleteAgent } = useDeleteAgent();
  const { archiveAgent } = useArchiveAgent();
  const { agents, isInitialLoad, isRevalidating, refreshAll } = useAggregatedAgents({
    demand: active,
  });
  const favoriteAgentIds = useSidebarFavoriteAgentsStore((state) => state.favoriteAgentIds);
  const toggleFavoriteAgent = useSidebarFavoriteAgentsStore((state) => state.toggleFavoriteAgent);
  const favoriteAgentIdSet = useMemo(() => new Set(favoriteAgentIds), [favoriteAgentIds]);

  const favoriteAgents = useMemo<FavoriteAgent[]>(() => {
    const agentsByKey = new Map(
      selectRecentAgents(agents).map((agent) => [favoriteAgentKey(agent), agent] as const),
    );
    return favoriteAgentIds.flatMap((key) => {
      const agent = agentsByKey.get(key);
      return agent?.workspaceId && !getAgentTopicId(agent)
        ? [{ ...agent, workspaceId: agent.workspaceId }]
        : [];
    });
  }, [agents, favoriteAgentIds]);
  const favoritesCollapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedFavorites);
  const toggleFavoritesCollapsed = useSidebarCollapsedSectionsStore(
    (state) => state.toggleFavoritesCollapsed,
  );
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  // The workspace screen publishes its focused pane's agent per host, so the row of the agent
  // behind the active tab can paint the same selected state the workspace rows do.
  const activeServerId = activeWorkspaceSelection?.serverId ?? null;
  const focusedAgentId = useSessionStore((state) =>
    activeServerId ? (state.sessions[activeServerId]?.focusedAgentId ?? null) : null,
  );
  const selectedAgentKey =
    activeServerId && focusedAgentId ? `${activeServerId}:${focusedAgentId}` : null;
  const topics = useMemo(() => buildAgentTopics(agents), [agents]);
  const groups = useMemo(
    () =>
      buildRecentAgentSections(
        agents.filter((agent) => !getAgentTopicId(agent)),
        t,
      ),
    [agents, t],
  );
  const topicChoices = useMemo(() => topics.map((topic) => topic.details), [topics]);
  const expandedSections = useSidebarCollapsedSectionsStore((state) => state.expandedAgentSections);
  const setSectionExpanded = useSidebarCollapsedSectionsStore(
    (state) => state.setAgentSectionExpanded,
  );
  const [nameEditor, setNameEditor] = useState<AgentNameEditor | null>(null);
  const isRenaming = nameEditor?.kind === "rename";
  const isRenamingTopic = nameEditor?.kind === "renameTopic";
  const selectedTopicId = topics.find((topic) =>
    topic.agents.some((agent) => favoriteAgentKey(agent) === selectedAgentKey),
  )?.details.id;
  const [compactChoice, setCompactChoice] = useState<{
    agentKey: string | null;
    topicId: string | null;
  }>();
  const compactTopicId =
    compactChoice?.agentKey === selectedAgentKey ? compactChoice.topicId : selectedTopicId;
  const compactTopic = compactAgentGroups
    ? topics.find(({ details }) => details.id === compactTopicId)
    : undefined;
  const compactTopicRailStyle = useMemo(
    () => ({
      height: Math.min(topics.length, COMPACT_TOPIC_ROWS) * TOPIC_HEADER_HEIGHT,
    }),
    [topics.length],
  );
  useEffect(() => {
    if (selectedTopicId) setSectionExpanded(topicSectionKey(selectedTopicId), true);
  }, [selectedAgentKey, selectedTopicId, setSectionExpanded]);
  const toggleTopic = useCallback(
    (id: string) => {
      if (compactAgentGroups) {
        setCompactChoice({
          agentKey: selectedAgentKey,
          topicId: compactTopicId === id ? null : id,
        });
        agentScroll.current?.scrollTo({ y: 0, animated: false });
        return;
      }
      const key = topicSectionKey(id);
      setSectionExpanded(key, !expandedSections.includes(key));
    },
    [compactAgentGroups, compactTopicId, expandedSections, selectedAgentKey, setSectionExpanded],
  );
  const editTopicName = useCallback(
    (id: string, name: string) =>
      setNameEditor({ kind: "renameTopic", topicId: id, currentTitle: name }),
    [],
  );

  const saveAgentTopic = useCallback(
    async (target: DeleteAgentInput, topic: AgentTopicDetails | null) => {
      const client = getHostRuntimeStore().getClient(target.serverId);
      if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
      await client.updateAgent(target.agentId, {
        labels: {
          [AGENT_TOPIC_LABEL]: topic?.name ?? "",
          [AGENT_TOPIC_ID_LABEL]: topic?.id ?? "",
          [AGENT_TOPIC_DETAILS_LABEL]: topic ? JSON.stringify(topic) : "",
        },
      });
      if (topic) setSectionExpanded(topicSectionKey(topic.id), true);
    },
    [setSectionExpanded, t],
  );

  async function renameTopic(topicId: string, name: string) {
    const topic = topics.find(({ details }) => details.id === topicId);
    if (!topic) throw new Error(t("sidebar.agents.topicUpdateFailed"));
    const details = { ...topic.details, name, revision: topic.details.revision + 1 };
    if (topics.some(({ details: other }) => other.id !== topicId && other.name === details.name)) {
      throw new Error(t("sidebar.agents.topicNameTaken"));
    }
    const targets = topic.agents.map((agent) => ({
      agentId: agent.id,
      label: agent.serverLabel,
      client: getHostRuntimeStore().getClient(agent.serverId),
    }));
    const offlineHosts = new Set(
      targets.filter(({ client }) => !client?.isConnected).map(({ label }) => label),
    );
    if (offlineHosts.size) {
      throw new Error(t("sidebar.agents.topicSaveFailed", { hosts: [...offlineHosts].join(", ") }));
    }
    // Touch only presentation. A concurrent move keeps its membership even if it wins before
    // this write reaches that agent.
    const labels = { [AGENT_TOPIC_DETAILS_LABEL]: JSON.stringify(details) };
    const results = await Promise.allSettled(
      targets.map(async ({ agentId, client }) => {
        if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
        await client.updateAgent(agentId, { labels });
      }),
    );
    const failedHosts = new Set(
      targets.filter((_, i) => results[i].status === "rejected").map(({ label }) => label),
    );
    if (failedHosts.size) {
      throw new Error(t("sidebar.agents.topicSaveFailed", { hosts: [...failedHosts].join(", ") }));
    }
  }

  const [favoritesExpanded, setFavoritesExpanded] = useState(false);
  const toggleFavoritesExpanded = useCallback(
    () => setFavoritesExpanded((current) => !current),
    [],
  );
  const { visibleItems: visibleFavoriteAgents, canToggle: canToggleFavorites } =
    useLimitedSidebarGroup<FavoriteAgent>({
      collapsed: favoritesCollapsed,
      items: favoriteAgents,
      selection: activeWorkspaceSelection,
      expanded: favoritesExpanded,
    });

  const handleRefresh = useCallback(() => {
    refreshAll();
  }, [refreshAll]);

  const refreshControl = useMemo(
    () => (
      <ThemedRefreshControl
        refreshing={isRevalidating}
        onRefresh={handleRefresh}
        uniProps={mutedRefreshMapping}
      />
    ),
    [handleRefresh, isRevalidating],
  );

  if (isInitialLoad) {
    return <SidebarAgentListSkeleton />;
  }

  if (!groups.length && !topics.length) {
    return (
      <View style={styles.empty} testID="sidebar-recent-agents-empty">
        <Text style={styles.emptyText}>{t("sidebar.agents.empty")}</Text>
      </View>
    );
  }

  function renderAgent(agent: AggregatedAgent, section?: "favorite" | "topic") {
    const key = favoriteAgentKey(agent);
    return (
      <SidebarRecentAgentRow
        key={key}
        agent={agent}
        projectViewKey={projectKeyByWorkspace.get(`${agent.serverId}:${agent.workspaceId}`)}
        onArchive={archiveAgent}
        onDelete={deleteAgent}
        onBeforeNavigate={onBeforeNavigate}
        isFavorite={favoriteAgentIdSet.has(key)}
        isSelected={selectedAgentKey === key}
        onToggleFavorite={toggleFavoriteAgent}
        topicChoices={topicChoices}
        onSaveTopic={saveAgentTopic}
        onEditName={setNameEditor}
        showHost={section === "topic" && hosts.length > 1}
        rowIdSuffix={section ? `-${section}` : ""}
      />
    );
  }

  function renderStatusGroup(
    group: RecentAgentGroup,
    hasMultipleStatuses: boolean,
    section?: "topic",
  ) {
    return (
      <View
        key={group.bucket}
        style={styles.group}
        testID={`sidebar-agents-status-${group.bucket}`}
      >
        {group.bucket !== "done" || hasMultipleStatuses ? (
          <Text style={styles.groupTitle} testID={`sidebar-recent-agents-group-${group.bucket}`}>
            {group.label}
          </Text>
        ) : null}
        {group.agents.map((agent) => renderAgent(agent, section))}
      </View>
    );
  }

  function renderTopicHeader(topic: AgentTopic, expanded: boolean) {
    const { id, name } = topic.details;
    return (
      <AgentTopicHeader
        key={id}
        id={id}
        name={name}
        expanded={expanded}
        agents={topic.agents}
        onToggle={toggleTopic}
        onRename={editTopicName}
      />
    );
  }

  function renderTopicRows(topic: AgentTopic) {
    const statusGroups = buildRecentAgentSections(topic.agents, t);
    return (
      <View style={styles.topicRows}>
        {statusGroups.map((group) => renderStatusGroup(group, statusGroups.length > 1, "topic"))}
      </View>
    );
  }

  return (
    <>
      {compactAgentGroups && topics.length > 0 ? (
        <ScrollView
          style={[styles.compactTopics, compactTopicRailStyle]}
          contentContainerStyle={styles.compactTopicsContent}
          showsVerticalScrollIndicator={topics.length > COMPACT_TOPIC_ROWS}
          testID="sidebar-compact-agent-groups"
        >
          {topics.map((topic) => renderTopicHeader(topic, topic.details.id === compactTopicId))}
        </ScrollView>
      ) : null}
      <ScrollView
        ref={agentScroll}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        testID="sidebar-recent-agents-scroll"
        refreshControl={refreshControl}
      >
        {compactTopic ? (
          <View testID={`sidebar-agent-topic-section-${compactTopic.details.id}`}>
            <Text numberOfLines={1} style={styles.compactTopicTitle}>
              {compactTopic.details.name}
            </Text>
            {renderTopicRows(compactTopic)}
          </View>
        ) : null}
        {favoriteAgents.length > 0 ? (
          <View style={styles.favoriteSection} testID="sidebar-recent-agents-favorites">
            <SidebarSectionHeader
              title={t("sidebar.favorites.title")}
              collapsed={favoritesCollapsed}
              onToggle={toggleFavoritesCollapsed}
              testID="sidebar-recent-agents-favorites-header"
            />
            {!favoritesCollapsed
              ? visibleFavoriteAgents.map((agent) => renderAgent(agent, "favorite"))
              : null}
            {!favoritesCollapsed && canToggleFavorites ? (
              <SidebarGroupToggleRow
                expanded={favoritesExpanded}
                onPress={toggleFavoritesExpanded}
                testID="sidebar-recent-agents-favorites-show-more"
              />
            ) : null}
          </View>
        ) : null}
        {!compactAgentGroups
          ? topics.map((topic) => {
              const { id } = topic.details;
              const key = topicSectionKey(id);
              const expanded = expandedSections.includes(key);
              return (
                <View key={key} testID={`sidebar-agent-topic-section-${id}`}>
                  {renderTopicHeader(topic, expanded)}
                  {expanded ? renderTopicRows(topic) : null}
                </View>
              );
            })
          : null}
        {groups.length > 0 ? (
          <View testID="sidebar-agents-ungrouped">
            {topics.length > 0 ? (
              <View style={styles.ungroupedDivider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTitle}>{t("sidebar.agents.ungrouped")}</Text>
                <View style={styles.dividerLine} />
              </View>
            ) : null}
            {groups.map((group) => renderStatusGroup(group, groups.length > 1))}
          </View>
        ) : null}
        {bottomClearance > 0 ? (
          <View style={bottomClearanceStyle} testID="sidebar-recent-agents-bottom-clearance" />
        ) : null}
      </ScrollView>
      <AdaptiveRenameModal
        visible={nameEditor !== null}
        title={t(
          isRenaming
            ? "workspace.tabs.menu.renameAgent"
            : isRenamingTopic
              ? "sidebar.agents.renameTopic"
              : "sidebar.agents.createTopic",
        )}
        initialValue={nameEditor && nameEditor.kind !== "topic" ? nameEditor.currentTitle : ""}
        maxLength={isRenaming ? 200 : AGENT_TOPIC_MAX_LENGTH}
        submitLabel={t(
          isRenaming || isRenamingTopic
            ? "workspace.tabs.menu.rename"
            : "sidebar.agents.createTopic",
        )}
        onClose={() => setNameEditor(null)}
        onSubmit={async (name) => {
          if (!nameEditor) return;
          if (nameEditor.kind === "topic") {
            const title = name.trim().normalize("NFC");
            const existing = topicChoices.find((topic) => topic.name === title);
            const id = topicChoices.some((topic) => topic.id === title)
              ? crypto.randomUUID()
              : title;
            await saveAgentTopic(
              nameEditor.target,
              existing ?? { id, name: title, icon: "folder", revision: 0 },
            );
            return;
          }
          if (nameEditor.kind === "renameTopic") {
            await renameTopic(nameEditor.topicId, name.trim().normalize("NFC"));
            return;
          }
          const { serverId, agentId } = nameEditor.target;
          const client = getHostRuntimeStore().getClient(serverId);
          if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
          await client.updateAgent(agentId, { name: name.trim() });
        }}
        testID={
          isRenaming
            ? "sidebar-agent-rename"
            : isRenamingTopic
              ? "sidebar-agent-topic-rename"
              : "sidebar-agent-topic-create"
        }
      />
    </>
  );
}

function topicSectionKey(id: string): string {
  return `topic:${id}`;
}

function AgentTopicHeader({
  id,
  name,
  expanded,
  agents,
  onToggle,
  onRename,
}: {
  id: string;
  name: string;
  expanded: boolean;
  agents: readonly AggregatedAgent[];
  onToggle: (id: string) => void;
  onRename: (id: string, name: string) => void;
}) {
  const { t } = useTranslation();
  const statuses = useAgentStatusSummaryItems(agents);
  const summary = statuses.map(({ label }) => label).join(", ");
  const toggle = useCallback(() => onToggle(id), [id, onToggle]);
  const rename = useCallback(() => onRename(id, name), [id, name, onRename]);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        accessibilityRole="button"
        accessibilityLabel={expanded || !summary ? name : `${name}, ${summary}`}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        onPress={toggle}
        style={({ hovered }) => [styles.topicHeader, hovered && styles.rowHovered]}
        testID={`sidebar-agent-topic-${id}`}
      >
        <View aria-hidden style={styles.groupIconSlot}>
          <DensityIcon icon={expanded ? FolderOpen : Folder} size="sm" color="foregroundMuted" />
        </View>
        <Text numberOfLines={1} style={styles.topicName}>
          {name}
        </Text>
        {!expanded && statuses.length > 0 ? (
          <View aria-hidden style={styles.topicCounts}>
            {statuses.map(({ key: status, count, icon }) => (
              <View
                key={status}
                style={styles.topicCount}
                testID={`sidebar-agent-topic-count-${status}`}
              >
                {icon}
                <Text style={styles.topicCountText}>{count}</Text>
              </View>
            ))}
          </View>
        ) : null}
        <SidebarGroupChevron collapsed={!expanded} color="foregroundMuted" />
      </ContextMenuTrigger>
      <ContextMenuContent align="start" width={200}>
        <ContextMenuItem leading={renameLeadingIcon} onSelect={rename}>
          {t("sidebar.agents.renameTopic")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

const SidebarRecentAgentRow = memo(function SidebarRecentAgentRow({
  agent,
  projectViewKey,
  onArchive,
  onDelete,
  onBeforeNavigate,
  isFavorite = false,
  isSelected = false,
  onToggleFavorite,
  topicChoices,
  onSaveTopic,
  onEditName,
  showHost,
  rowIdSuffix,
}: {
  agent: AggregatedAgent;
  projectViewKey?: string;
  onArchive: (input: DeleteAgentInput) => Promise<void>;
  onDelete: (input: DeleteAgentInput) => Promise<void>;
  onBeforeNavigate?: () => void;
  isFavorite?: boolean;
  /** This agent is the one behind the active workspace tab, so the row paints the selected state. */
  isSelected?: boolean;
  onToggleFavorite?: (agentKey: string) => void;
  topicChoices: readonly AgentTopicDetails[];
  onSaveTopic: (target: DeleteAgentInput, topic: AgentTopicDetails | null) => Promise<void>;
  onEditName: (editor: AgentNameEditor) => void;
  showHost: boolean;
  rowIdSuffix: string;
}) {
  const { t } = useTranslation();
  const toast = useOptionalToast();
  const favorite = FavoriteMenuItemContent({ isFavorite });
  const timeAgo = useCompactTimeAgo(agent.lastActivityAt);
  const [isBusy, setIsBusy] = useState(false);
  const handleToggleFavorite = useCallback(() => {
    onToggleFavorite?.(favoriteAgentKey(agent));
  }, [agent, onToggleFavorite]);
  const ProviderIcon = getModelIcon({
    provider: agent.provider,
    modelId: agent.model,
    serverId: agent.serverId,
  });
  const ThemedProviderIcon = useMemo(() => withUnistyles(ProviderIcon), [ProviderIcon]);
  const title = agent.title?.trim() || t("agentList.fallbackTitle");
  const currentBranch = useWorkspaceFields(
    agent.serverId,
    agent.workspaceId ?? null,
    (workspace) => workspace.gitRuntime?.currentBranch?.trim() || null,
  );
  const branch = currentBranch === "HEAD" ? null : currentBranch;
  const hostLabel = showHost ? agent.serverLabel : null;
  const subtitle = [branch, hostLabel].filter(Boolean).join(" · ");
  const target = useMemo(
    () => ({ serverId: agent.serverId, agentId: agent.id }),
    [agent.serverId, agent.id],
  );
  const statusBucket = getRecentAgentBucket(agent);
  const topicId = getAgentTopicId(agent);
  const currentTopic = topicChoices.find((topic) => topic.id === topicId);
  const rowId = `${agent.serverId}-${agent.id}${rowIdSuffix}`;

  const handleTopic = useCallback(
    async (topic: AgentTopicDetails | null) => {
      setIsBusy(true);
      try {
        await onSaveTopic(target, topic);
      } catch (error) {
        const message = t("sidebar.agents.topicUpdateFailed");
        toast?.error(error instanceof Error ? `${message} · ${error.message}` : message);
      } finally {
        setIsBusy(false);
      }
    },
    [onSaveTopic, t, target, toast],
  );

  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    navigateToAgent({
      serverId: agent.serverId,
      agentId: agent.id,
      workspaceId: agent.workspaceId,
      pin: true,
    });
  }, [agent.id, agent.serverId, agent.workspaceId, onBeforeNavigate]);

  const handleArchive = useCallback(async () => {
    if (agent.status === "running") {
      const confirmed = await confirmDialog({
        title: t("workspace.tabs.confirmations.archiveRunningAgentTitle"),
        message: t("workspace.tabs.confirmations.archiveRunningAgentMessage"),
        confirmLabel: t("workspace.tabs.confirmations.archive"),
        cancelLabel: t("workspace.tabs.confirmations.cancel"),
        destructive: true,
      });
      if (!confirmed) return;
    }
    setIsBusy(true);
    try {
      await onArchive(target);
    } finally {
      setIsBusy(false);
    }
  }, [agent.status, onArchive, t, target]);

  const handleDelete = useCallback(async () => {
    const confirmed = await confirmDialog({
      title: t("agentDelete.title"),
      message: t("agentDelete.message", { title }),
      confirmLabel: t("agentDelete.confirm"),
      cancelLabel: t("agentDelete.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    setIsBusy(true);
    try {
      await onDelete(target);
    } finally {
      setIsBusy(false);
    }
  }, [onDelete, t, target, title]);

  const accessibilityState = useMemo(() => ({ selected: isSelected }), [isSelected]);
  const rowStyle = useCallback(
    ({ hovered, pressed }: { hovered: boolean; pressed: boolean }) => [
      styles.row,
      hovered && styles.rowHovered,
      isSelected && styles.rowSelected,
      pressed && styles.rowPressed,
    ],
    [isSelected],
  );

  return (
    <ContextMenu>
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <View>
            <ContextMenuTrigger
              accessibilityRole="button"
              accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
              accessibilityState={accessibilityState}
              aria-selected={isSelected}
              accessibilityHint={timeAgo}
              onPress={handlePress}
              style={rowStyle}
              testID={`sidebar-recent-agent-${rowId}`}
            >
              <View style={styles.iconSlot}>
                <ThemedProviderIcon size={ICON_SIZE.sm} uniProps={foregroundMutedColorMapping} />
                {isFavorite ? <SidebarStarBadge /> : null}
              </View>
              <View style={styles.content}>
                <Text numberOfLines={1} style={styles.title}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text numberOfLines={1} style={styles.subtitle}>
                    {branch ? (
                      <Text
                        style={styles.branch(projectViewKey)}
                        testID={`sidebar-recent-agent-branch-${rowId}`}
                      >
                        {branch}
                      </Text>
                    ) : null}
                    {branch && hostLabel ? " · " : null}
                    {hostLabel}
                  </Text>
                ) : null}
              </View>
              <View style={styles.trailing}>
                <SidebarAgentUsage
                  usage={agent.usage}
                  model={agent.model}
                  testID={`sidebar-recent-agent-usage-${rowId}`}
                />
                <View style={styles.statusSlot}>
                  {statusBucket === "running" ? (
                    <StatusRing />
                  ) : (
                    <AgentStatusDot
                      status={agent.status}
                      requiresAttention={agent.requiresAttention}
                      attentionReason={agent.attentionReason}
                      pendingPermissionCount={agent.pendingPermissionCount}
                    />
                  )}
                </View>
              </View>
            </ContextMenuTrigger>
          </View>
        </TooltipTrigger>
        <TooltipContent side="right" align="center">
          <Text style={styles.time}>{timeAgo}</Text>
        </TooltipContent>
      </Tooltip>
      <ContextMenuContent
        align="start"
        width={220}
        pages={[
          {
            id: "agent-topics",
            title: t("sidebar.agents.moveToTopic"),
            scrollable: true,
            content: (
              <>
                <ContextMenuItem onSelect={() => onEditName({ kind: "topic", target })}>
                  {t("sidebar.agents.newTopic")}
                </ContextMenuItem>
                {currentTopic ? (
                  <ContextMenuItem onSelect={() => handleTopic(null)}>
                    {t("sidebar.agents.removeFromTopic")}
                  </ContextMenuItem>
                ) : null}
                {topicChoices.map((topic) => (
                  <ContextMenuItem
                    key={topic.id}
                    disabled={topic.id === topicId}
                    onSelect={() => handleTopic(topic)}
                  >
                    {topic.name}
                  </ContextMenuItem>
                ))}
              </>
            ),
          },
        ]}
        testID={`sidebar-recent-agent-menu-${rowId}`}
      >
        <ContextMenuItem leading={archiveLeadingIcon} onSelect={handleArchive} disabled={isBusy}>
          {t("workspace.tabs.confirmations.archive")}
        </ContextMenuItem>
        <ContextMenuItem
          leading={renameLeadingIcon}
          onSelect={() => onEditName({ kind: "rename", target, currentTitle: agent.title ?? "" })}
          disabled={isBusy}
          testID={`sidebar-recent-agent-rename-${rowId}`}
        >
          {t("workspace.tabs.menu.renameAgent")}
        </ContextMenuItem>
        {onToggleFavorite ? (
          <ContextMenuItem
            leading={favorite.leading}
            onSelect={handleToggleFavorite}
            disabled={isBusy}
            testID={`sidebar-recent-agent-favorite-${rowId}`}
          >
            {favorite.label}
          </ContextMenuItem>
        ) : null}
        <MenuSubTrigger id="agent-topics" value={currentTopic?.name} disabled={isBusy}>
          {t("sidebar.agents.moveToTopic")}
        </MenuSubTrigger>
        <ContextMenuSeparator />
        <ContextMenuItem
          leading={deleteLeadingIcon}
          destructive
          onSelect={handleDelete}
          disabled={isBusy}
          testID={`sidebar-recent-agent-delete-${rowId}`}
        >
          {isBusy ? t("agentDelete.deleting") : t("agentDelete.action")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

const styles = StyleSheet.create((theme) => ({
  list: {
    flex: 1,
  },
  compactTopics: {
    flexGrow: 0,
    flexShrink: 0,
  },
  compactTopicsContent: {
    paddingHorizontal: theme.spacing[2],
  },
  compactTopicTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1.5],
  },
  listContent: {
    paddingHorizontal: theme.spacing[2],
    // Optical inset shared with the workspace list: the first row sits where that list's header
    // would, so switching modes does not move the content rail.
    paddingTop: 2,
    paddingBottom: theme.spacing[4],
    gap: theme.spacing[0.5],
  },
  // The same shape as a workspace status group: a 16pt leading glyph and a muted label, so the
  // two lists read as one sidebar rather than two different ones.
  favoriteSection: {
    marginBottom: theme.spacing[1],
  },
  group: {
    gap: theme.spacing[0.5],
  },
  topicHeader: {
    minHeight: TOPIC_HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    userSelect: "none",
  },
  topicName: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  topicCounts: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
  },
  topicCount: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[0.5],
  },
  topicCountText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  topicRows: {
    paddingLeft: theme.spacing[2],
  },
  ungroupedDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    marginHorizontal: theme.spacing[2],
    marginTop: theme.spacing[3],
    marginBottom: theme.spacing[1],
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.colors.border,
  },
  dividerTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  groupIconSlot: {
    width: theme.iconSize.md,
    height: theme.iconSize.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  groupTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[2],
    paddingTop: theme.spacing[1.5],
    paddingBottom: theme.spacing[0.5],
  },
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[1.5],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    userSelect: "none",
  },
  rowSelected: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
  rowHovered: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  iconSlot: {
    position: "relative",
    width: theme.iconSize.md,
    height: theme.iconSize.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  content: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  subtitle: {
    marginTop: 1,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  branch: (projectViewKey?: string) => ({
    color: projectViewKey
      ? desaturateHexColor(
          identityForeground(deriveIdentityColorName(projectViewKey), theme.colorScheme),
          0.8,
        )
      : theme.colors.foregroundMuted,
  }),
  trailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    flexShrink: 0,
  },
  // The same mark the tab strip and workspace rows use for a busy agent. Reserving the ring's
  // frame keeps the timestamp on one rail whether the row is running or resting.
  statusSlot: {
    width: STATUS_RING_FRAME_SIZE,
    height: STATUS_RING_FRAME_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  time: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing[6],
  },
  emptyText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
}));
