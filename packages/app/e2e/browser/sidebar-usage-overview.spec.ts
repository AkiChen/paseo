import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect } from "../support/fixtures";
import { openSettings } from "../support/helpers/app";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { approveClientPluginsInUi } from "../support/helpers/plugin-execution-approval";
import { renameModalInput, renameModalSubmit } from "../support/helpers/rename";
import { getServerId } from "../support/helpers/server-id";

const pluginId = "agent-usage-plugin";
const clientFixture = `
import React from "react";
import { Text } from "react-native";
import { SidebarRow } from "@getpaseo/plugin/client/ui";

function UsageScreen() {
  return <Text>Usage dashboard fixture</Text>;
}

function UsageEntry({ openScreen }) {
  return (
    <SidebarRow icon="Activity" label="Agent Usage" onPress={() => openScreen({ screenId: "usage" })} />
  );
}

export default function contribute(client) {
  client.addScreen({ id: "usage", title: "Agent Usage", Component: UsageScreen });
  client.addSidebarFooterItem({ id: "usage", title: "Agent Usage", Component: UsageEntry });
  return () => {};
}
`;
const fixture = `
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
const rpc = (name) => defineRpc({ name, input: z.unknown(), output: z.unknown() });

export default function contribute(server) {
  server.handle(rpc("usage.report"), (input) => {
    const now = new Date();
    const agents = [
      { id: "codex", label: "Codex", totalTokens: 2400 },
      { id: "agy", label: "Antigravity", totalTokens: 600 },
    ];
    if (input.origin === "local" && input.range === "7d" && input.granularity === "day") {
      return {
        scanning: false,
        scanError: null,
        agents,
        series: [
          {
            key: new Date(now.getTime() - 86400000).toISOString().slice(0, 10),
            byAgent: { codex: 2400 },
            byAgentCostUsd: { codex: 2 },
          },
          {
            key: now.toISOString().slice(0, 10),
            byAgent: { agy: 600 },
            byAgentCostUsd: { agy: 1 },
          },
        ],
      };
    }
    if (input.origin !== "local" || input.range !== "24h" || input.granularity !== "hour") {
      throw new Error("Unexpected overview query");
    }
    return {
      generatedAt: now.getTime(),
      scanning: false,
      scanError: null,
      agents: [{ id: "codex", label: "Codex", totalTokens: 2400 }],
      series: [{ key: now.toISOString().slice(0, 13), totalTokens: 2400 }],
      models: [
        { agent: "codex", model: "model-alpha", totalTokens: 1800, requests: 2, costUsd: 1 },
        { agent: "codex", model: "model-beta", totalTokens: 600, requests: 3, costUsd: 2 },
      ],
    };
  });
  return () => {};
}
`;

test("sidebar can collapse to hourly usage and localizes the details", async ({ page }) => {
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: "usage-overview-",
    title: "Overview session",
  });
  const directory = await mkdtemp(path.join(tmpdir(), "paseo-usage-overview-"));
  try {
    await writeFile(
      path.join(directory, "paseo-plugin.json"),
      JSON.stringify({ id: pluginId, requirements: { paseo: ">=0.21.4" } }),
    );
    await writeFile(path.join(directory, "index.server.ts"), fixture);
    await writeFile(path.join(directory, "index.client.tsx"), clientFixture);
    await workspace.client.patchDaemonConfig({ pluginsEnabled: true });
    const installed = await workspace.client.installDirectoryPlugin(directory);
    expect(installed.status).toBe("running");
    await openAgentRoute(page, workspace);
    await approveClientPluginsInUi(page, [pluginId]);

    const overview = page.getByTestId("sidebar-usage-overview");
    await expect(overview.getByText("2.4K tokens", { exact: true })).toBeVisible();
    await expect(overview.getByText("Weekly allowance remaining", { exact: true })).toHaveCount(0);
    const chart = overview.getByTestId("sidebar-usage-hourly-chart");
    await expect(chart.locator("rect")).toHaveCount(24);
    await expect(chart.locator("rect").last()).toBeVisible();
    await expect(chart.locator("polyline")).toHaveAttribute("stroke-dasharray", /0\.1[,\s]+4/);
    await expect(overview.getByText(/hosts reporting/i)).toHaveCount(0);
    const models = overview.getByTestId("sidebar-usage-models");
    await expect(models.getByText(/^model-/)).toHaveText(["model-alpha", "model-beta"]);
    await expect(models.getByText(/^model-/).first()).toHaveText("model-alpha");
    await expect(models.getByText("75%", { exact: true })).toBeVisible();
    await models.getByRole("button", { name: "Requests" }).click();
    await expect(models.getByText(/^model-/).first()).toHaveText("model-beta");
    await models.getByRole("button", { name: "Cost" }).click();
    await expect(models.getByText("$2.00", { exact: true })).toBeVisible();
    const cumulative = overview.getByTestId("sidebar-usage-cumulative");
    await expect(cumulative.getByText("7-day cumulative usage", { exact: true })).toBeVisible();
    await expect(cumulative.getByText("3K", { exact: true })).toBeVisible();
    await expect(cumulative.locator("rect").last()).toBeVisible();
    await cumulative.getByRole("button", { name: "Cost" }).click();
    await expect(cumulative.getByText("$3.00", { exact: true })).toBeVisible();
    await expect(overview.getByText(/API-equivalent estimates/i)).toHaveCount(0);
    const toggle = overview.getByTestId("sidebar-usage-overview-toggle");
    const entry = page.getByTestId(`plugin-sidebar-footer-${pluginId}-usage`);
    await expect(entry).toHaveCount(1);
    await expect(entry).toHaveText("Last 24 hours");
    await expect(entry).toHaveAccessibleName("Open Agent Usage");
    await entry.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Open Agent Usage");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.getByText("2.4K tokens", { exact: true }).click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(chart).toBeVisible();
    await expect(models).toBeHidden();
    await expect(cumulative).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(models.getByText("$2.00", { exact: true })).toBeVisible();
    await expect(cumulative.getByText("$3.00", { exact: true })).toBeVisible();
    await page.getByTestId("sidebar-mode-agents").click();
    await expect(overview.getByText("2.4K tokens", { exact: true })).toBeVisible();
    await page
      .getByTestId(`sidebar-recent-agent-${getServerId()}-${workspace.agentId}`)
      .click({ button: "right" });
    await page.getByText("Move to topic", { exact: true }).click();
    await page.getByText("New topic…", { exact: true }).click();
    await renameModalInput(page, "sidebar-agent-topic-create").fill("Usage topic");
    await renameModalSubmit(page, "sidebar-agent-topic-create").click();
    const groupChevron = page
      .getByTestId("sidebar-agent-topic-Usage topic")
      .getByTestId("sidebar-group-chevron");
    await expect(groupChevron).toBeVisible();
    await expect
      .poll(async () => {
        const [usage, topic] = await Promise.all([
          overview.getByTestId("sidebar-usage-chevron").boundingBox(),
          groupChevron.boundingBox(),
        ]);
        if (!usage || !topic) return Infinity;
        return Math.abs(usage.x + usage.width / 2 - (topic.x + topic.width / 2));
      })
      .toBeLessThan(1);
    await openSettings(page);
    await page.getByRole("button", { name: "System", exact: true }).click();
    await page
      .getByRole("menuitem", { name: "简体中文 - Simplified Chinese", exact: true })
      .click();
    await page.goBack();
    await expect(cumulative.getByText("近 7 天累计", { exact: true })).toBeVisible();
    await expect(toggle).toHaveAccessibleName(/^收起用量明细/);
    await entry.getByText("近 24 小时", { exact: true }).click();
    await expect(page.getByText("Usage dashboard fixture")).toBeVisible();
  } finally {
    await workspace.client.removePlugin(pluginId).catch(() => undefined);
    await workspace.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
});
