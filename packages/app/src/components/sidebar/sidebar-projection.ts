import type { TFunction } from "i18next";
import { buildStatusGroups } from "@/hooks/sidebar-status-view-model";
import {
  splitPinnedSidebarGroups,
  type PinnedSidebarGroups,
  type PinnedSidebarKeys,
} from "@/hooks/use-sidebar-pins";
import type {
  SidebarProjectEntry,
  SidebarWorkspaceEntry,
} from "@/hooks/use-sidebar-workspaces-list";
import type { SidebarGroupMode } from "@/stores/sidebar-view-store";
import {
  resolveSidebarProjectIconTargets,
  type SidebarProjectIconTarget,
} from "@/utils/sidebar-project-row-model";
import {
  buildSidebarShortcutSections,
  type SidebarShortcutModel,
  type SidebarShortcutSection,
} from "@/utils/sidebar-shortcuts";
import { statusWorkspaceGroups, type SidebarWorkspaceGroup } from "./sidebar-labels";

export interface SidebarProjection {
  pinnedGroups: PinnedSidebarGroups;
  workspaceGroups: SidebarWorkspaceGroup[];
  /**
   * The rows the Favorites section draws, in Favorites order. Empty in project mode, which draws
   * no Favorites section and keeps its starred rows where they are.
   */
  favoriteWorkspaces: SidebarWorkspaceEntry[];
  /**
   * The project icons this projection needs fetched, keyed by `projectViewKey` — one per project,
   * whatever the mode groups by. It sits here rather than beside `useProjectIcons` in the list
   * because it is the same `projects` the rows above are projected from: a mode that renders a
   * row can only ever ask for an icon this list already covers. It used to be derived in the
   * list, under a `groupMode === "status"` gate written when status was the only mode that put
   * icons on rows.
   */
  projectIconTargets: SidebarProjectIconTarget[];
  shortcutModel: SidebarShortcutModel;
}

export interface SidebarProjectionInput {
  projects: SidebarProjectEntry[];
  pinnedKeys: PinnedSidebarKeys;
  pinnedWorkspaceOrder: string[];
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  /**
   * The starred workspace keys, in Favorites order. In status mode a starred row lives in the
   * Favorites section and nowhere else; project mode has no Favorites section, so it keeps its
   * rows there.
   */
  favoriteWorkspaceKeys: readonly string[];
  projectNamesByViewKey: Map<string, string>;
  groupMode: SidebarGroupMode;
  pinnedCollapsed: boolean;
  favoritesCollapsed: boolean;
  collapsedProjectKeys: ReadonlySet<string>;
  collapsedWorkspaceGroupKeys: ReadonlySet<string>;
  t: TFunction;
}

/** Drops starred rows from a list of entries; entries are identified by workspaceKey. */
function withoutFavoriteWorkspaces(
  workspaces: readonly SidebarWorkspaceEntry[],
  favoriteWorkspaceKeys: ReadonlySet<string>,
): SidebarWorkspaceEntry[] {
  return favoriteWorkspaceKeys.size === 0
    ? [...workspaces]
    : workspaces.filter((workspace) => !favoriteWorkspaceKeys.has(workspace.workspaceKey));
}

/**
 * The rows the Favorites section draws, in Favorites order. Every consumer of the star reads this
 * one derivation: the projection uses it for shortcut order, and the list renders it.
 */
export function favoriteSidebarWorkspaces(
  favoriteWorkspaceKeys: readonly string[],
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>,
): SidebarWorkspaceEntry[] {
  return favoriteWorkspaceKeys.flatMap((workspaceKey) => {
    const entry = workspaceEntriesByKey.get(workspaceKey);
    return entry ? [entry] : [];
  });
}

export function buildSidebarProjection(input: SidebarProjectionInput): SidebarProjection {
  const favoriteWorkspaceKeys = new Set(input.favoriteWorkspaceKeys);
  const pinnedGroups = splitPinnedSidebarGroups({
    projects: input.projects,
    keys: input.pinnedKeys,
    pinnedWorkspaceOrder: input.pinnedWorkspaceOrder,
  });
  const pinnedWorkspaceKeys = new Set(input.pinnedKeys.pinnedWorkspaceKeys);
  const unpinnedWorkspaces = Array.from(input.workspaceEntriesByKey.values()).filter(
    (workspace) => !pinnedWorkspaceKeys.has(workspace.workspaceKey),
  );
  // One switch decides both what the list groups by and what the keyboard shortcuts walk, so the
  // two cannot disagree and a new grouping mode is a compile error here rather than a silent
  // fall-through to the project rows.
  const workspaceGroups = buildWorkspaceGroups(input, unpinnedWorkspaces, favoriteWorkspaceKeys);
  // Only status mode draws a Favorites section, so only status mode has favorites rows to walk.
  const favoriteWorkspaces =
    input.groupMode === "project"
      ? []
      : favoriteSidebarWorkspaces(input.favoriteWorkspaceKeys, input.workspaceEntriesByKey);
  const favoriteWorkspaceKeySet = new Set(favoriteWorkspaces.map((entry) => entry.workspaceKey));

  const sections: SidebarShortcutSection[] = [];
  // Shortcut order follows what the list draws, top to bottom: Favorites, then Pinned, then the
  // groups. A starred row left the groups below, so without this section it would have no
  // shortcut number at all. A row that is both starred and pinned is numbered here, once; the
  // Pinned section skips it so a row never owns two numbers.
  if (!input.favoritesCollapsed) {
    sections.push({ workspaces: favoriteWorkspaces });
  }
  if (!input.pinnedCollapsed) {
    sections.push({
      workspaces: pinnedGroups.pinnedChats.filter(
        (workspace) => !favoriteWorkspaceKeySet.has(workspace.workspaceKey),
      ),
    });
  }
  if (input.groupMode === "project") {
    sections.push(
      ...pinnedGroups.unpinnedProjects.map((project) => ({
        workspaces: project.workspaces,
        collapsed: input.collapsedProjectKeys.has(project.viewKey),
      })),
    );
  } else {
    sections.push(
      ...workspaceGroups.map((group) => ({
        workspaces: group.rows,
        collapsed: input.collapsedWorkspaceGroupKeys.has(group.key),
      })),
    );
  }

  return {
    pinnedGroups,
    workspaceGroups,
    favoriteWorkspaces,
    projectIconTargets: resolveSidebarProjectIconTargets(input.projects),
    shortcutModel: buildSidebarShortcutSections({ sections }),
  };
}

/**
 * Project mode keeps its project headers and groups nothing; status mode groups the rows.
 *
 * A starred row is hoisted into the Favorites section, which only status mode renders, so only
 * status mode drops it from its groups. Dropping it in project mode too would hide the row
 * everywhere: project mode has no Favorites section to move it to.
 */
function buildWorkspaceGroups(
  input: SidebarProjectionInput,
  unpinnedWorkspaces: SidebarWorkspaceEntry[],
  favoriteWorkspaceKeys: ReadonlySet<string>,
): SidebarWorkspaceGroup[] {
  switch (input.groupMode) {
    case "project":
      return [];
    case "status":
      return statusWorkspaceGroups(
        buildStatusGroups(
          withoutFavoriteWorkspaces(unpinnedWorkspaces, favoriteWorkspaceKeys),
          input.projectNamesByViewKey,
          input.t,
        ),
      );
  }
}
