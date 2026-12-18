import { test, expect } from "../support/fixtures";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { renameModalInput, renameModalSubmit } from "../support/helpers/rename";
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

    await otherRow.hover();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await otherRow.click();
    await expect(otherRow).toHaveAttribute("aria-selected", "true");
    await expect(selectedRow).toHaveAttribute("aria-selected", "false");
    await expect(otherRow).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(selectedRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  } finally {
    await workspace.cleanup();
  }
});

test("Agents row menu shows Archive and persists a renamed session", async ({ page }) => {
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "agent-menu-",
    title: "Original session title",
  });
  try {
    await openAgentRoute(page, workspace);
    await page.getByTestId("sidebar-mode-agents").click();

    const rowId = `${getServerId()}-${workspace.agentId}`;
    const row = page.getByTestId(`sidebar-recent-agent-${rowId}`);
    await row.click({ button: "right" });
    const menu = page.getByTestId(`sidebar-recent-agent-menu-${rowId}`);
    await expect(menu.getByText("Archive", { exact: true })).toBeVisible();
    await menu.getByText("Rename agent", { exact: true }).click();

    const input = renameModalInput(page, "sidebar-agent-rename");
    await expect(input).toHaveValue("Original session title");
    await input.fill("Renamed from the Agents sidebar");
    await renameModalSubmit(page, "sidebar-agent-rename").click();

    await expect(row).toContainText("Renamed from the Agents sidebar");
    await expect
      .poll(async () => {
        const agents = await workspace.client.fetchAgents({ scope: "active" });
        return agents.entries.find(({ agent }) => agent.id === workspace.agentId)?.agent.title;
      })
      .toBe("Renamed from the Agents sidebar");
  } finally {
    await workspace.cleanup();
  }
});

test("Topics own their status rows and omit completed and zero badges", async ({ page }) => {
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "agent-topic-",
    title: "Agent in a topic",
  });
  try {
    const other = await workspace.client.createAgent({
      provider: "mock",
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
      title: "Ungrouped agent",
    });
    await openAgentRoute(page, workspace);
    await page.getByTestId("sidebar-mode-agents").click();
    const serverId = getServerId();
    const rowId = `${serverId}-${workspace.agentId}`;
    const statusRow = page.getByTestId(`sidebar-recent-agent-${rowId}`);
    await statusRow.click({ button: "right" });
    await page.getByText("Move to topic", { exact: true }).click();
    await page.getByText("New topic…", { exact: true }).click();
    await renameModalInput(page, "sidebar-agent-topic-create").fill("Review");
    await renameModalSubmit(page, "sidebar-agent-topic-create").click();

    const topic = page.getByTestId("sidebar-agent-topic-section-Review");
    const topicRow = topic.getByTestId(`sidebar-recent-agent-${rowId}-topic`);
    const topicHeader = topic.getByTestId("sidebar-agent-topic-Review");
    const ungrouped = page.getByTestId("sidebar-agents-ungrouped");
    await expect(topic.getByTestId("sidebar-agents-status-done")).toContainText("Agent in a topic");
    await expect(topic.getByTestId("sidebar-recent-agents-group-done")).toHaveCount(0);
    await expect(statusRow).toHaveCount(0);
    await expect(
      ungrouped.getByTestId(`sidebar-recent-agent-${serverId}-${other.id}`),
    ).toBeVisible();
    await expect(ungrouped.getByTestId("sidebar-recent-agents-group-done")).toHaveCount(0);

    await topicHeader.click();
    await expect(topicHeader).toHaveAttribute("aria-expanded", "false");
    await expect(topicRow).toHaveCount(0);
    await expect(topic.getByTestId("sidebar-agent-topic-count-done")).toHaveCount(0);
    await expect(topic.getByTestId("sidebar-agent-topic-count-running")).toHaveCount(0);
    await expect(topic.getByTestId("sidebar-agent-topic-count-attention")).toHaveCount(0);
    await expect(ungrouped.getByText("Ungrouped", { exact: true })).toBeVisible();

    await topicHeader.click({ button: "right" });
    await page.getByText("Rename topic", { exact: true }).click();
    await expect(renameModalInput(page, "sidebar-agent-topic-rename")).toHaveValue("Review");
    await renameModalInput(page, "sidebar-agent-topic-rename").fill("Data review");
    await renameModalSubmit(page, "sidebar-agent-topic-rename").click();
    await expect(topicHeader).toContainText("Data review");
    await expect(topicHeader).toHaveAttribute("aria-expanded", "false");

    const running = await workspace.client.createAgent({
      provider: "mock",
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
      title: "Running agent",
      modeId: "load-test",
      model: "five-minute-stream",
      initialPrompt: "Stay running while checking status headings.",
    });
    await expect(ungrouped.getByTestId("sidebar-recent-agents-group-running")).toBeVisible();
    await expect(ungrouped.getByTestId("sidebar-recent-agents-group-done")).toBeVisible();

    await ungrouped
      .getByTestId(`sidebar-recent-agent-${serverId}-${running.id}`)
      .click({ button: "right" });
    await page.getByText("Move to topic", { exact: true }).click();
    await page.getByRole("menuitem", { name: "Data review", exact: true }).click();
    await expect(topic.getByTestId("sidebar-recent-agents-group-running")).toBeVisible();
    await expect(topic.getByTestId("sidebar-recent-agents-group-done")).toBeVisible();
    await expect(ungrouped.getByTestId("sidebar-recent-agents-group-done")).toHaveCount(0);
  } finally {
    await workspace.cleanup();
  }
});
