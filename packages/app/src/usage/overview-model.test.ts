import { describe, expect, it } from "vitest";
import {
  cumulativeUsage,
  mergeUsageHours,
  rankUsageModels,
  type UsageHistory,
} from "./overview-model";

const now = Date.parse("2026-12-17T05:30:00Z");
const history: UsageHistory = {
  generatedAt: now,
  scanError: null,
  scanning: false,
  agents: [{ id: "codex", totalTokens: 140 }],
  series: [
    { key: "2026-12-17T12", totalTokens: 40 },
    { key: "2026-12-17T13", totalTokens: 100 },
  ],
};

describe("sidebar usage overview", () => {
  it("aligns host-local hour labels to a common absolute timeline", () => {
    const utc = {
      ...history,
      series: [
        { key: "2026-12-17T04", totalTokens: 10 },
        { key: "2026-12-17T05", totalTokens: 25 },
      ],
    };
    expect(mergeUsageHours([history, utc]).slice(-3)).toEqual([0, 50, 125]);
  });

  it("ranks combined model usage by the selected metric across hosts", () => {
    const codex = { agent: "codex", model: "same-model", totalTokens: 90, requests: 2, costUsd: 0 };
    const agy = { agent: "agy", model: "other-model", totalTokens: 80, requests: 8, costUsd: 3 };
    const histories = [
      { ...history, models: [codex] },
      {
        ...history,
        models: [agy, { ...codex, agent: "agy", totalTokens: 40, requests: 1, costUsd: 1 }],
      },
    ];
    expect(rankUsageModels(histories, "totalTokens")).toMatchObject({
      total: 210,
      rows: [
        {
          name: "same-model",
          value: 130,
          agents: new Map([
            ["codex", "codex"],
            ["agy", "agy"],
          ]),
        },
        { name: "other-model", value: 80 },
      ],
    });
    expect(rankUsageModels(histories, "requests").rows[0]?.name).toBe("other-model");
    expect(rankUsageModels(histories, "costUsd")).toMatchObject({ total: 4 });
    expect(rankUsageModels([history], "totalTokens")).toEqual({ rows: [], total: 0 });
  });

  it("stacks cumulative usage by agent and carries totals across empty days", () => {
    const base = { agents: history.agents, scanning: false, scanError: null };
    const histories = [
      {
        ...base,
        series: [
          { key: "2026-12-15", byAgent: { codex: 5 }, byAgentCostUsd: { codex: 1 } },
          { key: "2026-12-17", byAgent: { codex: 9 }, byAgentCostUsd: { codex: 3 } },
        ],
      },
      {
        ...base,
        series: [{ key: "2026-12-17", byAgent: { agy: 7 }, byAgentCostUsd: { agy: 2 } }],
      },
    ];
    expect(cumulativeUsage(histories, "byAgent").days.map((day) => day.total)).toEqual([
      0, 0, 0, 0, 5, 5, 21,
    ]);
    expect(cumulativeUsage(histories, "byAgentCostUsd").agents).toMatchObject([
      { id: "codex", value: 4 },
      { id: "agy", value: 2 },
    ]);
  });
});
