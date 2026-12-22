import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { withUnistyles } from "react-native-unistyles";
import type { AggregatedAgent } from "@/hooks/use-aggregated-agents";
import type { Theme } from "@/styles/theme";
import { summarizeAgentStatusCounts } from "./agent-status-summary-model";
import { AgentStatusIcon } from "./agent-status-icon";

const ThemedAgentStatusIcon = withUnistyles(AgentStatusIcon);

const waitingColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotWarning });
const failedColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotDanger });
const runningColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotRunning });
const attentionColorMapping = (theme: Theme) => ({ color: theme.colors.statusDotSuccess });

/** The same live status icons, counts and labels in the top bar and collapsed topics. */
export function useAgentStatusSummaryItems(agents: readonly AggregatedAgent[]) {
  const { t } = useTranslation();
  const counts = useMemo(() => summarizeAgentStatusCounts(agents), [agents]);
  return useMemo(() => {
    const entries = [
      counts.waiting > 0
        ? {
            key: "waiting" as const,
            count: counts.waiting,
            label: t("agentStatusSummary.waiting", { count: counts.waiting }),
            icon: <ThemedAgentStatusIcon status="waiting" uniProps={waitingColorMapping} />,
          }
        : null,
      counts.failed > 0
        ? {
            key: "failed" as const,
            count: counts.failed,
            label: t("agentStatusSummary.failed", { count: counts.failed }),
            icon: <ThemedAgentStatusIcon status="failed" uniProps={failedColorMapping} />,
          }
        : null,
      counts.attention > 0
        ? {
            key: "attention" as const,
            count: counts.attention,
            label: t("agentStatusSummary.attention", { count: counts.attention }),
            icon: <ThemedAgentStatusIcon status="attention" uniProps={attentionColorMapping} />,
          }
        : null,
      counts.running > 0
        ? {
            key: "running" as const,
            count: counts.running,
            label: t("agentStatusSummary.running", { count: counts.running }),
            icon: <ThemedAgentStatusIcon status="running" uniProps={runningColorMapping} />,
          }
        : null,
    ];
    return entries.filter((entry) => entry !== null);
  }, [counts, t]);
}
