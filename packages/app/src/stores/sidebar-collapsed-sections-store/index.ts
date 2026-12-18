import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import {
  type CollapsedProjectsState,
  type PersistedCollapsedProjects,
  mergePersistedCollapsedProjects,
  PersistedCollapsedProjectsSchema,
  serializeCollapsedProjects,
  setProjectCollapsed,
  toggleFavoritesCollapsed,
  toggleArchivedExpanded,
  togglePinnedCollapsed,
  togglePluginsCollapsed,
  toggleWorkspacesCollapsed,
  toggleProjectCollapsed,
  toggleWorkspaceGroupCollapsed,
} from "./state";

interface SidebarCollapsedSectionsState extends CollapsedProjectsState {
  toggleProjectCollapsed: (projectKey: string) => void;
  setProjectCollapsed: (projectKey: string, collapsed: boolean) => void;
  toggleWorkspaceGroupCollapsed: (workspaceGroupKey: string) => void;
  togglePinnedCollapsed: () => void;
  toggleFavoritesCollapsed: () => void;
  toggleWorkspacesCollapsed: () => void;
  togglePluginsCollapsed: () => void;
  toggleArchivedExpanded: () => void;
  setAgentSectionExpanded: (key: string, expanded: boolean) => void;
}

export const useSidebarCollapsedSectionsStore = create<SidebarCollapsedSectionsState>()(
  persist<SidebarCollapsedSectionsState, [], [], PersistedCollapsedProjects>(
    (set) => ({
      collapsedProjectKeys: new Set(),
      collapsedWorkspaceGroupKeys: new Set(),
      expandedAgentSections: [],
      collapsedPinned: false,
      collapsedFavorites: false,
      collapsedWorkspaces: false,
      collapsedPlugins: false,
      expandedArchived: false,
      toggleProjectCollapsed: (projectKey) =>
        set((state) => toggleProjectCollapsed(state, projectKey)),
      setProjectCollapsed: (projectKey, collapsed) =>
        set((state) => setProjectCollapsed(state, projectKey, collapsed)),
      toggleWorkspaceGroupCollapsed: (workspaceGroupKey) =>
        set((state) => toggleWorkspaceGroupCollapsed(state, workspaceGroupKey)),
      togglePinnedCollapsed: () => set((state) => togglePinnedCollapsed(state)),
      toggleFavoritesCollapsed: () => set((state) => toggleFavoritesCollapsed(state)),
      toggleWorkspacesCollapsed: () => set((state) => toggleWorkspacesCollapsed(state)),
      togglePluginsCollapsed: () => set((state) => togglePluginsCollapsed(state)),
      toggleArchivedExpanded: () => set((state) => toggleArchivedExpanded(state)),
      setAgentSectionExpanded: (key, expanded) =>
        set((state) => {
          if (state.expandedAgentSections.includes(key) === expanded) return state;
          return {
            expandedAgentSections: expanded
              ? [...state.expandedAgentSections, key]
              : state.expandedAgentSections.filter((section) => section !== key),
          };
        }),
    }),
    {
      name: "sidebar-collapsed-sections",
      storage: createValidatedPersistStorage(AsyncStorage, PersistedCollapsedProjectsSchema),
      partialize: (state) => serializeCollapsedProjects(state),
      merge: (persistedState, currentState) =>
        mergePersistedCollapsedProjects(persistedState, currentState),
    },
  ),
);
