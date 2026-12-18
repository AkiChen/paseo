import type { PluginClientContext } from "@getpaseo/plugin/client";
import { MaterialsPanel } from "./client/panel";
import { messages } from "./client/messages";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addWorkspacePanel({
    id: "materials",
    title: messages.message("title"),
    icon: "FolderOpen",
    locations: ["explorer"],
    minWidth: 300,
    Component: MaterialsPanel,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-materials",
    title: messages.message("title"),
    icon: "FolderOpen",
    context: "workspace",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open(
        { panelId: "materials" },
        { placement: { type: "explorer" } }
      );
    },
  });
  // Register once per workspace without opening the sidebar or changing its selected tab.
  const initialized = new Set<string>();
  const pending = new Map<string, () => void>();
  let disposed = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const ensureTab = (workspaceId: string) => {
    if (disposed || initialized.has(workspaceId) || pending.has(workspaceId))
      return;
    const layout = client.workspaceLayout(workspaceId);
    let retry: ReturnType<typeof setTimeout> | undefined;
    const initialize = () => {
      if (disposed || !pending.has(workspaceId)) return;
      const state = layout.get();
      // A workspace may arrive from the daemon before its local layout is hydrated.
      if (state.focusedPaneId === null) return;
      try {
        if (
          !state.tabs.some(
            (tab) => tab.panelId === "conversation-materials/materials"
          )
        ) {
          layout.open(
            { panelId: "materials" },
            {
              placement: { type: "explorer" },
              intent: "background",
            }
          );
        }
      } catch {
        clearTimeout(retry);
        retry = setTimeout(initialize, 1000);
        return;
      }
      initialized.add(workspaceId);
      pending.get(workspaceId)?.();
      pending.delete(workspaceId);
    };
    const unsubscribe = layout.subscribe(() => queueMicrotask(initialize));
    pending.set(workspaceId, () => {
      clearTimeout(retry);
      unsubscribe();
    });
    initialize();
  };

  const stop = client.paseo.workspaces.subscribe((update) => {
    if (update.kind === "upsert") {
      queueMicrotask(() => ensureTab(update.workspace.id));
    } else {
      pending.get(update.id)?.();
      pending.delete(update.id);
      initialized.delete(update.id);
    }
  });

  async function seed(attempt = 0) {
    try {
      let cursor: string | undefined;
      do {
        const page = await client.paseo.workspaces.list({
          page: { limit: 200, cursor },
        });
        if (disposed) return;
        for (const entry of page.entries) ensureTab(entry.id);
        cursor = page.pageInfo.hasMore
          ? page.pageInfo.nextCursor ?? undefined
          : undefined;
      } while (cursor);
    } catch {
      if (!disposed) {
        retryTimer = setTimeout(
          () => void seed(attempt + 1),
          Math.min(30_000, 1000 * 2 ** attempt)
        );
      }
    }
  }

  void seed();
  return () => {
    disposed = true;
    clearTimeout(retryTimer);
    stop();
    for (const release of pending.values()) release();
    removeCommand();
    removePanel();
  };
}
