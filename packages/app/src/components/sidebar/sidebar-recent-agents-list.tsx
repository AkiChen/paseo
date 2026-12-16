import { Archive, CircleAlert, CircleCheck, CircleDot, CircleX, Trash2 } from "lucide-react-native";
import { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AgentStatusDot } from "@/components/agent-status-dot";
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
import { useAggregatedAgents, type AggregatedAgent } from "@/hooks/use-aggregated-agents";
import { useArchiveAgent } from "@/hooks/use-archive-agent";
import { useCompactTimeAgo } from "@/hooks/use-time-ago";
import { useDeleteAgent, type DeleteAgentInput } from "@/hooks/use-delete-agent";
import { useHosts } from "@/runtime/host-runtime";
import { useHostProjects } from "@/projects/host-projects";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import {
  favoriteAgentKey,
  useSidebarFavoriteAgentsStore,
} from "@/stores/sidebar-favorite-agent-rows-store";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import { FavoriteMenuItemContent } from "@/components/sidebar/favorite-menu-item";
import { SidebarStarBadge } from "@/components/sidebar/sidebar-star-badge";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { SidebarAgentUsage } from "@/components/sidebar/sidebar-agent-usage";
import { SidebarGroupToggleRow } from "@/components/sidebar/sidebar-group-toggle-row";
import { useLimitedSidebarGroup } from "@/components/sidebar/use-limited-sidebar-group";
import { deriveIdentityColorName, identityForeground } from "@/styles/identity-colors";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { confirmDialog } from "@/utils/confirm-dialog";
import { deriveSidebarStateBucket, type SidebarStateBucket } from "@/utils/sidebar-agent-state";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { buildRecentAgentGroups } from "./sidebar-recent-agents-model";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";

const foregroundMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const destructiveColorMapping = (theme: Theme) => ({ color: theme.colors.destructive });
const needsInputColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotWarning });
const failedColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotDanger });
const attentionColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotSuccess });
const runningColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotRunning });
const mutedRefreshMapping = (theme: Theme) => ({
  tintColor: theme.colors.foregroundMuted,
  colors: [theme.colors.foregroundMuted],
});
const ThemedRefreshControl = withUnistyles(RefreshControl);
const ThemedArchive = withUnistyles(Archive);
const ThemedTrash = withUnistyles(Trash2);
const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleCheck = withUnistyles(CircleCheck);
const ThemedCircleDot = withUnistyles(CircleDot);
const ThemedCircleX = withUnistyles(CircleX);
const archiveLeadingIcon = <ThemedArchive size={14} uniProps={foregroundMutedColorMapping} />;
const deleteLeadingIcon = <ThemedTrash size={14} uniProps={destructiveColorMapping} />;

/** A favorite is always resolved from the aggregated list, so its workspace is known. */
type FavoriteAgent = AggregatedAgent & { workspaceId: string };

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
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const projects = useHostProjects(serverIds);
  const projectKeysByWorkspace = useMemo(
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

  // Starred agents get their own block above the status groups, the way Pinned sits above the
  // workspace list. The star is the membership test, so nothing has to be pruned when an agent
  // is archived out of the list; a starred agent that is no longer recent simply stops
  // resolving. A starred agent appears here and nowhere else — `groups` is built with these same
  // keys — so unstarring it puts it back in its status group.
  const favoriteAgents = useMemo<FavoriteAgent[]>(() => {
    const agentsByKey = new Map(agents.map((agent) => [favoriteAgentKey(agent), agent] as const));
    return favoriteAgentIds.flatMap((key) => {
      const agent = agentsByKey.get(key);
      return agent && agent.workspaceId ? [{ ...agent, workspaceId: agent.workspaceId }] : [];
    });
  }, [agents, favoriteAgentIds]);
  // The keys the Favorites section actually draws, not every stored star: a star whose agent no
  // longer resolves has no row up there to move to, so its row must stay in its status group.
  const renderedFavoriteKeys = useMemo(
    () => favoriteAgents.map((agent) => favoriteAgentKey(agent)),
    [favoriteAgents],
  );
  const groups = useMemo(
    () => buildRecentAgentGroups(agents, t, renderedFavoriteKeys),
    [agents, t, renderedFavoriteKeys],
  );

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

  if (groups.length === 0) {
    return (
      <View style={styles.empty} testID="sidebar-recent-agents-empty">
        <Text style={styles.emptyText}>{t("sidebar.agents.empty")}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.list}
      contentContainerStyle={styles.listContent}
      showsVerticalScrollIndicator={false}
      testID="sidebar-recent-agents-scroll"
      refreshControl={refreshControl}
    >
      {favoriteAgents.length > 0 ? (
        <View style={styles.favoriteSection} testID="sidebar-recent-agents-favorites">
          <SidebarSectionHeader
            title={t("sidebar.favorites.title")}
            collapsed={favoritesCollapsed}
            onToggle={toggleFavoritesCollapsed}
            testID="sidebar-recent-agents-favorites-header"
          />
          {favoritesCollapsed
            ? null
            : visibleFavoriteAgents.map((agent) => (
                <SidebarRecentAgentRow
                  key={`${agent.serverId}:${agent.id}`}
                  agent={agent}
                  projectViewKey={projectKeysByWorkspace.get(
                    `${agent.serverId}:${agent.workspaceId}`,
                  )}
                  onArchive={archiveAgent}
                  onDelete={deleteAgent}
                  onBeforeNavigate={onBeforeNavigate}
                  isFavorite
                  isSelected={selectedAgentKey === `${agent.serverId}:${agent.id}`}
                  onToggleFavorite={toggleFavoriteAgent}
                />
              ))}
          {!favoritesCollapsed && canToggleFavorites ? (
            <SidebarGroupToggleRow
              expanded={favoritesExpanded}
              onPress={toggleFavoritesExpanded}
              testID="sidebar-recent-agents-favorites-show-more"
            />
          ) : null}
        </View>
      ) : null}
      {groups.map((group) => (
        <View key={group.bucket} style={styles.group}>
          <RecentAgentGroupHeader bucket={group.bucket} label={group.label} />
          {group.agents.map((agent) => (
            <SidebarRecentAgentRow
              key={`${agent.serverId}:${agent.id}`}
              agent={agent}
              projectViewKey={projectKeysByWorkspace.get(`${agent.serverId}:${agent.workspaceId}`)}
              onArchive={archiveAgent}
              onDelete={deleteAgent}
              onBeforeNavigate={onBeforeNavigate}
              isFavorite={favoriteAgentIdSet.has(favoriteAgentKey(agent))}
              isSelected={selectedAgentKey === `${agent.serverId}:${agent.id}`}
              onToggleFavorite={toggleFavoriteAgent}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

function RecentAgentGroupHeader({ bucket, label }: { bucket: SidebarStateBucket; label: string }) {
  return (
    <View style={styles.groupHeader} testID={`sidebar-recent-agents-group-${bucket}`}>
      <View style={styles.groupIconSlot}>
        <RecentAgentGroupIcon bucket={bucket} />
      </View>
      <Text numberOfLines={1} style={styles.groupTitle}>
        {label}
      </Text>
    </View>
  );
}

function RecentAgentGroupIcon({ bucket }: { bucket: SidebarStateBucket }) {
  switch (bucket) {
    case "needs_input":
      return <ThemedCircleAlert size={14} uniProps={needsInputColorMapping} />;
    case "failed":
      return <ThemedCircleX size={14} uniProps={failedColorMapping} />;
    case "attention":
      return <ThemedCircleCheck size={14} uniProps={attentionColorMapping} />;
    case "running":
      return <ThemedCircleDot size={14} uniProps={runningColorMapping} />;
    case "done":
      return <ThemedCircleCheck size={14} uniProps={foregroundMutedColorMapping} />;
  }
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
}) {
  const { t } = useTranslation();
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
  const subtitle = currentBranch === "HEAD" ? null : currentBranch;
  const target = useMemo(
    () => ({ serverId: agent.serverId, agentId: agent.id }),
    [agent.serverId, agent.id],
  );
  const statusBucket = deriveSidebarStateBucket({
    status: agent.status,
    requiresAttention: Boolean(agent.requiresAttention),
    attentionReason: agent.attentionReason ?? null,
    pendingPermissionCount: agent.pendingPermissionCount ?? 0,
  });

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
      <ContextMenuTrigger
        accessibilityRole="button"
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
        accessibilityState={accessibilityState}
        aria-selected={isSelected}
        onPress={handlePress}
        style={rowStyle}
        testID={`sidebar-recent-agent-${agent.serverId}-${agent.id}`}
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
            <Text
              numberOfLines={1}
              style={styles.subtitle(projectViewKey)}
              testID={`sidebar-recent-agent-branch-${agent.serverId}-${agent.id}`}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.trailing}>
          <Text style={styles.time}>{timeAgo}</Text>
          <SidebarAgentUsage
            usage={agent.usage}
            model={agent.model}
            testID={`sidebar-recent-agent-usage-${agent.serverId}-${agent.id}`}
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
      <ContextMenuContent
        align="start"
        width={220}
        testID={`sidebar-recent-agent-menu-${agent.serverId}-${agent.id}`}
      >
        <ContextMenuItem leading={archiveLeadingIcon} onSelect={handleArchive} disabled={isBusy}>
          {t("agentList.archiveSheet.archive")}
        </ContextMenuItem>
        {onToggleFavorite ? (
          <ContextMenuItem
            leading={favorite.leading}
            onSelect={handleToggleFavorite}
            disabled={isBusy}
            testID={`sidebar-recent-agent-favorite-${agent.serverId}-${agent.id}`}
          >
            {favorite.label}
          </ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem
          leading={deleteLeadingIcon}
          destructive
          onSelect={handleDelete}
          disabled={isBusy}
          testID={`sidebar-recent-agent-delete-${agent.serverId}-${agent.id}`}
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
  groupHeader: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    paddingTop: theme.spacing[3],
    paddingBottom: theme.spacing[1],
    userSelect: "none",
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
    fontSize: theme.fontSize.base,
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
  subtitle: (projectViewKey?: string) => ({
    marginTop: 1,
    color: projectViewKey
      ? identityForeground(deriveIdentityColorName(projectViewKey), theme.colorScheme)
      : theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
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
