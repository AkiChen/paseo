import { test, expect } from "../support/fixtures";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { getServerId } from "../support/helpers/server-id";

/**
 * The agent behind the workspace's active tab paints its sidebar row as selected. Two agents in
 * one workspace: the selected row has to move from the first to the second without the workspace
 * ever changing, which a per-workspace highlight could not do.
 */
test("Agents rows mark the agent behind the active workspace tab", async ({ page }) => {
  test.setTimeout(120_000);
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "agent-selection-",
    title: "Selected agent",
  });
  try {
    const second = await workspace.client.createAgent({
      provider: "mock",
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
      title: "Other agent",
    });

    await openAgentRoute(page, workspace);
    await page.getByTestId("sidebar-mode-agents").click();

    const serverId = getServerId();
    const selectedRow = page.getByTestId(`sidebar-recent-agent-${serverId}-${workspace.agentId}`);
    const otherRow = page.getByTestId(`sidebar-recent-agent-${serverId}-${second.id}`);
    await expect(selectedRow).toHaveAttribute("aria-selected", "true");
    await expect(otherRow).toHaveAttribute("aria-selected", "false");
    // The selected state is a fill, not only an attribute: the active row paints its surface, and
    // the idle row stays transparent so the two cannot be confused.
    await expect(selectedRow).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(otherRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await otherRow.click();
    await expect(otherRow).toHaveAttribute("aria-selected", "true");
    await expect(selectedRow).toHaveAttribute("aria-selected", "false");
    await expect(otherRow).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(selectedRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  } finally {
    await workspace.cleanup();
  }
});
