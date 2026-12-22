import path from "node:path";
import { writeFile } from "node:fs/promises";
import { ensureExplorerSidebar } from "../support/helpers/workspace-tabs";
import { test, expect } from "../support/fixtures";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { approveClientPluginsInUi } from "../support/helpers/plugin-execution-approval";
import {
  requestDiagram,
  waitForDiagramTurnToComplete,
  expectCompletedDiagram,
} from "../support/helpers/diagram";

const pluginPath = path.resolve(__dirname, "../../../../custom-plugins/conversation-materials");

test("conversation materials indexes links and persists per-agent manual entries", async ({
  page,
}) => {
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "conversation-materials-",
    title: "First materials agent",
    initialPrompt: "Review https://example.org/research",
  });
  try {
    const second = await workspace.client.createAgent({
      provider: "mock",
      title: "Second materials agent",
      cwd: workspace.cwd,
      workspaceId: workspace.workspaceId,
    });
    await openAgentRoute(page, workspace);
    const explorer = await ensureExplorerSidebar(page);
    const files = explorer.getByTestId("workspace-tab-files");
    await files.click({ position: { x: 12, y: 13 } });
    await expect(files).toHaveAttribute("aria-selected", "true");
    const toggle = page.getByTestId("workspace-explorer-toggle").first();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await workspace.client.patchDaemonConfig({ pluginsEnabled: true });
    const installation = await workspace.client.installDirectoryPlugin(pluginPath);
    expect(installation.status).toBe("running");
    await approveClientPluginsInUi(page, ["conversation-materials"]);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await ensureExplorerSidebar(page);
    const materialsTab = explorer.getByRole("button", {
      name: "Conversation materials",
      exact: true,
    });
    await expect(materialsTab).toBeVisible();
    await expect(explorer.getByTestId("workspace-tab-files")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(materialsTab).toHaveAttribute("aria-selected", "false");
    await materialsTab.click({ position: { x: 12, y: 13 } });
    const panel = page.getByTestId("conversation-materials-panel");
    const sources = panel.getByTestId("materials-section-source");
    await expect(sources.getByText("example.org", { exact: true })).toBeVisible();
    const outputs = panel.getByTestId("materials-section-output");
    const sourceToggle = sources.getByRole("button", {
      name: "Sources",
      exact: true,
    });
    const outputToggle = outputs.getByRole("button", {
      name: "Outputs",
      exact: true,
    });
    await sourceToggle.click();
    await expect(sources.getByText("example.org", { exact: true })).toHaveCount(0);
    await expect(outputs.getByText("No items yet")).toBeVisible();
    await outputToggle.click();
    await expect(outputs.getByText("No items yet")).toHaveCount(0);
    await sourceToggle.click();
    await expect(sources.getByText("example.org", { exact: true })).toBeVisible();
    await workspace.client.invokePluginRpc("conversation-materials", "materials.add", {
      agentId: workspace.agentId,
      category: "source",
      target: "https://example.net/notes",
    });
    await panel.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(sources.getByText("example.net", { exact: true })).toBeVisible();
    await outputToggle.click();
    for (let index = 0; index < 5; index++) {
      const target = path.join(workspace.cwd, `result-${index}.txt`);
      await writeFile(target, `preview content ${index}`, "utf8");
      await workspace.client.invokePluginRpc("conversation-materials", "materials.add", {
        agentId: workspace.agentId,
        category: "output",
        target,
      });
      await workspace.client.invokePluginRpc("conversation-materials", "materials.add", {
        agentId: workspace.agentId,
        category: "source",
        target: `https://source-${index}.example.org/`,
      });
    }
    await panel.getByRole("button", { name: "Refresh", exact: true }).click();
    const outputRows = outputs.getByTestId("materials-rows-output");
    const sourceRows = sources.getByTestId("materials-rows-source");
    await expect(outputRows.getByRole("button")).toHaveCount(5);
    await expect(sourceRows.getByRole("button")).toHaveCount(7);
    await expect.poll(() => outputRows.evaluate((element) => element.clientHeight)).toBe(240);
    await outputRows.getByText("result-0.txt", { exact: true }).click();
    const preview = panel.getByTestId("materials-preview");
    await expect(preview.getByText("preview content 0", { exact: true })).toBeInViewport();
    await expect(preview).toBeInViewport();
    await expect(
      preview.getByTestId("materials-text-preview").getByText("1", { exact: true }),
    ).toBeVisible();
    await expect(outputRows.getByText("result-0.txt", { exact: true })).toBeInViewport();
    for (const rows of [outputRows, sourceRows]) {
      await expect.poll(() => rows.evaluate((element) => element.clientHeight)).toBe(144);
      await expect
        .poll(() => rows.evaluate((element) => element.scrollHeight > element.clientHeight))
        .toBe(true);
    }
    await expect.poll(() => outputRows.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await sourceRows.getByText("source-0.example.org", { exact: true }).click();
    await expect(preview.getByText("https://source-0.example.org/", { exact: true })).toBeVisible();
    await preview.getByRole("button", { name: "Close preview" }).click();
    await expect(preview).toHaveCount(0);
    await expect.poll(() => outputRows.evaluate((element) => element.clientHeight)).toBe(240);
    await expect.poll(() => sourceRows.evaluate((element) => element.clientHeight)).toBe(336);
    const markdownPath = path.join(workspace.cwd, "report.md");
    await writeFile(markdownPath, "# Report heading\n\n**Important result**", "utf8");
    await workspace.client.invokePluginRpc("conversation-materials", "materials.add", {
      agentId: workspace.agentId,
      category: "output",
      target: markdownPath,
    });
    await panel.getByRole("button", { name: "Refresh", exact: true }).click();
    await outputRows.getByText("report.md", { exact: true }).click();
    await expect(preview.getByRole("heading", { name: "Report heading" })).toBeVisible();
    await expect(preview.getByText("Important result", { exact: true })).toBeVisible();
    await preview.getByRole("button", { name: "Close preview" }).click();
    await openAgentRoute(page, {
      workspaceId: workspace.workspaceId,
      agentId: second.id,
    });
    await expect(panel.getByText("Second materials agent", { exact: true })).toBeVisible();
    await expect(sources.getByText("example.net", { exact: true })).toHaveCount(0);
    await openAgentRoute(page, workspace);
    await expect(sources.getByText("example.net", { exact: true })).toBeVisible();
  } finally {
    await workspace.client.removePlugin("conversation-materials").catch(() => undefined);
    await workspace.cleanup();
  }
});

test("inline Mermaid replies become previewable conversation outputs", async ({ page }) => {
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "conversation-mermaid-",
    title: "Mermaid materials agent",
    featureValues: {
      mockStreamingAssistantResponse: "```mermaid\nflowchart LR\n  Begin --> Finish\n```",
      mockStreamingAssistantIntervalMs: 10,
    },
  });
  try {
    await openAgentRoute(page, workspace);
    await requestDiagram(workspace);
    await waitForDiagramTurnToComplete(workspace);
    await expectCompletedDiagram(page, ["Begin", "Finish"]);
    await workspace.client.patchDaemonConfig({ pluginsEnabled: true });
    const installation = await workspace.client.installDirectoryPlugin(pluginPath);
    expect(installation.status).toBe("running");
    await approveClientPluginsInUi(page, ["conversation-materials"]);
    const explorer = await ensureExplorerSidebar(page);
    await explorer
      .getByRole("button", { name: "Conversation materials", exact: true })
      .click({ position: { x: 12, y: 13 } });
    const panel = page.getByTestId("conversation-materials-panel");
    const search = panel.getByPlaceholder("Search materials");
    await search.click();
    await expect(search).toBeFocused();
    await expect
      .poll(() =>
        search.evaluate((element) => {
          const scroll = element.closest('[data-testid="materials-list"]')!;
          const input = element.getBoundingClientRect();
          const container = scroll.getBoundingClientRect();
          const style = getComputedStyle(element);
          const outline =
            (parseFloat(style.outlineWidth) || 0) + (parseFloat(style.outlineOffset) || 0);
          return (
            input.left - container.left >= Math.max(3, outline) &&
            container.right - input.right >= Math.max(3, outline)
          );
        }),
      )
      .toBe(true);
    await search.fill("Mermaid");
    const output = panel.getByTestId("materials-section-output").getByText(/Mermaid flowchart/);
    await expect(output).toBeVisible();
    await output.click();
    const preview = panel.getByTestId("materials-preview");
    const svg = preview
      .getByRole("img", { name: "Diagram" })
      .locator("iframe")
      .contentFrame()
      .locator("#diagram svg");
    await expect(svg).toBeVisible({ timeout: 30_000 });
    await expect(svg).toContainText("Begin");
    await expect(svg).toContainText("Finish");
  } finally {
    await workspace.client.removePlugin("conversation-materials").catch(() => undefined);
    await workspace.cleanup();
  }
});
