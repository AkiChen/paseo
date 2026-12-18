import { z } from "zod";
export const AGENT_USAGE_PLUGIN_ID = "agent-usage-plugin";
export const HOUR_MS = 3_600_000;
export const HISTORY_HOURS = 24;

const count = z.number().finite().nonnegative();
const usageModelSchema = z.object({
  agent: z.string(),
  model: z.string(),
  totalTokens: count,
  requests: count,
  costUsd: count,
});
const usageAgentsSchema = z.array(
  z.object({ id: z.string(), label: z.string().optional(), totalTokens: count }),
);

export const usageHistorySchema = z.object({
  generatedAt: z.number().finite(),
  scanning: z.boolean(),
  scanError: z.string().nullable(),
  agents: usageAgentsSchema,
  series: z.array(z.object({ key: z.string(), totalTokens: count })),
  models: z.array(usageModelSchema).optional(),
});

export const CUMULATIVE_DAYS = 7;
const DAY_MS = 24 * HOUR_MS;
export const cumulativeHistorySchema = usageHistorySchema
  .pick({ scanning: true, scanError: true, agents: true })
  .extend({
    series: z.array(
      z.object({
        key: z.iso.date(),
        byAgent: z.record(z.string(), count),
        byAgentCostUsd: z.record(z.string(), count),
      }),
    ),
  });
export type CumulativeHistory = z.infer<typeof cumulativeHistorySchema>;
export type CumulativeMetric = "byAgent" | "byAgentCostUsd";

export function cumulativeUsage(histories: readonly CumulativeHistory[], metric: CumulativeMetric) {
  const agents = new Map<string, string>();
  const daily = new Map<string, Map<string, number>>();
  for (const history of histories) {
    for (const { id, label } of history.agents) agents.set(id, label ?? id);
    for (const point of history.series) {
      const values = daily.get(point.key) ?? new Map<string, number>();
      for (const [id, value] of Object.entries(point[metric])) {
        values.set(id, (values.get(id) ?? 0) + value);
      }
      daily.set(point.key, values);
    }
  }
  const latest = [...daily.keys()].sort().at(-1);
  if (!latest) return { days: [], agents: [] };
  const end = Date.parse(latest);
  const running = new Map<string, number>();
  const days = Array.from({ length: CUMULATIVE_DAYS }, (_, index) => {
    const key = new Date(end - (CUMULATIVE_DAYS - 1 - index) * DAY_MS).toISOString().slice(0, 10);
    for (const [id, value] of daily.get(key) ?? []) {
      running.set(id, (running.get(id) ?? 0) + value);
    }
    const values = new Map(running);
    return { key, values, total: [...values.values()].reduce((sum, value) => sum + value, 0) };
  });
  const active = Array.from(running, ([id, value]) => ({ id, label: agents.get(id) ?? id, value }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  return { days, agents: active };
}

export type UsageHistory = z.infer<typeof usageHistorySchema>;
export type ModelUsageMetric = "totalTokens" | "requests" | "costUsd";

export function rankUsageModels(histories: readonly UsageHistory[], metric: ModelUsageMetric) {
  const models = new Map<string, { value: number; agents: Map<string, string> }>();
  for (const history of histories) {
    const agentNames = new Map(history.agents.map(({ id, label }) => [id, label ?? id]));
    for (const model of history.models ?? []) {
      const group = models.get(model.model) ?? { value: 0, agents: new Map<string, string>() };
      group.value += model[metric];
      group.agents.set(model.agent, agentNames.get(model.agent) ?? model.agent);
      models.set(model.model, group);
    }
  }
  const rows = Array.from(models, ([name, row]) => ({ name, ...row }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return { rows, total: rows.reduce((sum, row) => sum + row.value, 0) };
}

export function mergeUsageHours(histories: readonly UsageHistory[]) {
  const latest = Math.max(...histories.map(({ generatedAt }) => Math.floor(generatedAt / HOUR_MS)));
  const points: number[] = Array.from({ length: HISTORY_HOURS }, () => 0);
  for (const history of histories) {
    const last = history.series.at(-1);
    if (!last) continue;
    // Agent Usage's hour keys are host-local. Anchor each series to its absolute scan timestamp.
    const hourOf = (key: string) => Date.parse(`${key}:00:00Z`) / HOUR_MS;
    const lastLocalHour = hourOf(last.key);
    const hostHour = Math.floor(history.generatedAt / HOUR_MS);
    for (const point of history.series) {
      const index = HISTORY_HOURS - 1 + hostHour - latest + hourOf(point.key) - lastLocalHour;
      if (Number.isInteger(index) && index >= 0 && index < points.length) {
        points[index] += point.totalTokens;
      }
    }
  }
  return points;
}
