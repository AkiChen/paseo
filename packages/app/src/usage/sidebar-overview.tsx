import { SidebarGroupChevron } from "@/components/sidebar/sidebar-group-header";
import { Button } from "@/components/ui/button";
import { useFetchQuery } from "@/data/query";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useAppVisible } from "@/hooks/use-app-visible";
import { usePluginList } from "@/plugins/plugin-list";
import { useHostRuntimeClient, useHostRuntimeIsConnected, useHosts } from "@/runtime/host-runtime";
import { CumulativeUsageChart, HourlyUsageChart, ModelUsageRanking } from "./sidebar-usage-charts";
import { AgentUsagePluginEntry } from "./sidebar-plugin-entry";
import {
  AGENT_USAGE_PLUGIN_ID,
  HOUR_MS,
  HISTORY_HOURS,
  cumulativeHistorySchema,
  mergeUsageHours,
  usageHistorySchema,
  type CumulativeHistory,
  type UsageHistory,
} from "./overview-model";

const HISTORY_REFRESH_MS = 5 * 60_000;
const COLLAPSE_ICON = <SidebarGroupChevron collapsed={false} testID="sidebar-usage-chevron" />;
const EXPAND_ICON = <SidebarGroupChevron collapsed testID="sidebar-usage-chevron" />;

interface HostReading {
  history?: UsageHistory;
  cumulative?: CumulativeHistory;
  cumulativePending: boolean;
  status: "loading" | "missing" | "ready" | "error";
}

type PublishReading = (serverId: string, reading: HostReading | null) => void;
type UsageHostClient = ReturnType<typeof useHostRuntimeClient>;

function useCumulativeHistory(client: UsageHostClient, serverId: string, enabled: boolean) {
  return useFetchQuery({
    queryKey: ["sidebar-usage-cumulative", serverId],
    enabled,
    staleTimeMs: HISTORY_REFRESH_MS,
    refetchOnMount: true,
    refetchInterval: enabled
      ? (query) => (query.state.data?.scanning ? 10_000 : HISTORY_REFRESH_MS)
      : false,
    dataShape: "value",
    retry: false,
    queryFn: async () => {
      if (!client) throw new Error("Agent Usage host is offline");
      const reply = await client.invokePluginRpc(AGENT_USAGE_PLUGIN_ID, "usage.report", {
        range: "7d",
        granularity: "day",
        origin: "local",
      });
      return cumulativeHistorySchema.parse(reply);
    },
  });
}

function historyStatus({
  connected,
  failed,
  hasPlugins,
  installed,
  snapshot,
}: {
  connected: boolean;
  failed: boolean;
  hasPlugins: boolean;
  installed: boolean;
  snapshot?: UsageHistory;
}): HostReading["status"] {
  if (!connected) return "missing";
  if (failed || snapshot?.scanError) return "error";
  if (!hasPlugins || snapshot?.scanning || (installed && !snapshot)) return "loading";
  return snapshot ? "ready" : "missing";
}

function HostReadingObserver({
  serverId,
  active,
  publish,
}: {
  serverId: string;
  active: boolean;
  publish: PublishReading;
}) {
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const plugins = usePluginList(serverId, { enabled: active });
  const installed =
    plugins.data?.some(
      (plugin) => plugin.id === AGENT_USAGE_PLUGIN_ID && plugin.status === "running",
    ) ?? false;
  const enabled = active && connected && installed && client !== null;
  const history = useFetchQuery({
    queryKey: ["sidebar-usage-overview", serverId],
    enabled,
    staleTimeMs: HISTORY_REFRESH_MS,
    refetchOnMount: true,
    dataShape: "value",
    refetchInterval: enabled
      ? (query) => (query.state.data?.scanning ? 10_000 : HISTORY_REFRESH_MS)
      : false,
    retry: false,
    queryFn: async () => {
      if (!client) throw new Error("Agent Usage host is offline");
      return usageHistorySchema.parse(
        await client.invokePluginRpc(AGENT_USAGE_PLUGIN_ID, "usage.report", {
          range: "24h",
          granularity: "hour",
          origin: "local",
        }),
      );
    },
  });
  const snapshot = connected && installed ? history.data : undefined;
  const cumulativeQuery = useCumulativeHistory(client, serverId, enabled);
  const cumulative = enabled ? cumulativeQuery.data : undefined;
  const cumulativePending = enabled && cumulativeQuery.isPending;
  const status = historyStatus({
    connected,
    failed: history.isError || plugins.isError,
    hasPlugins: Boolean(plugins.data),
    installed,
    snapshot,
  });

  useEffect(() => {
    publish(serverId, {
      history: snapshot,
      cumulative,
      cumulativePending,
      status,
    });
  }, [publish, serverId, snapshot, cumulative, cumulativePending, status]);
  useEffect(() => () => publish(serverId, null), [publish, serverId]);
  return null;
}

export function SidebarUsageOverview({
  active,
  onBeforeNavigate,
}: {
  active: boolean;
  onBeforeNavigate: () => void;
}) {
  const { t, i18n } = useTranslation();
  const hosts = useHosts();
  const visible = useAppVisible();
  const [readings, setReadings] = useState<Record<string, HostReading>>({});
  const [expanded, setExpanded] = useState(true);
  const toggleDetails = useCallback(() => setExpanded((previous) => !previous), []);
  const publish = useCallback<PublishReading>((id, reading) => {
    setReadings((current) => {
      if (reading) return { ...current, [id]: reading };
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);
  const data = hosts.flatMap(({ serverId }) => (readings[serverId] ? [readings[serverId]] : []));
  const histories = data.flatMap(({ history }) => (history ? [history] : []));
  const cumulative = data.flatMap((reading) => (reading.cumulative ? [reading.cumulative] : []));
  const cumulativePending = data.some((reading) => reading.cumulativePending);
  const loading = data.some(({ status }) => status === "loading");
  const error = data.some(({ status }) => status === "error");
  const latestHour = Math.max(
    0,
    ...histories.map(({ generatedAt }) => Math.floor(generatedAt / HOUR_MS)),
  );
  const rangeStart = (latestHour - HISTORY_HOURS + 1) * HOUR_MS;
  const points = mergeUsageHours(histories);
  const total = points.reduce((sum, value) => sum + value, 0);
  const number = new Intl.NumberFormat(i18n.resolvedLanguage, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const emptyState = loading ? "loading" : "missing";
  const emptyLabel = error ? "error" : emptyState;
  const totalLabel = `${number.format(total)} tokens`;

  return (
    <ScrollView
      style={styles.overview}
      contentContainerStyle={styles.card}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      testID="sidebar-usage-overview"
    >
      {hosts.map(({ serverId }) => (
        <HostReadingObserver
          key={serverId}
          serverId={serverId}
          active={active && visible}
          publish={publish}
        />
      ))}
      <View style={styles.history}>
        <View style={styles.row}>
          <AgentUsagePluginEntry onBeforeNavigate={onBeforeNavigate} />
          {histories.length ? (
            <Button
              variant="ghost"
              size="sm"
              style={styles.foldButton}
              textStyle={styles.value}
              accessibilityLabel={`${t(expanded ? "sidebar.usageOverview.collapse" : "sidebar.usageOverview.expand")} · ${totalLabel}`}
              aria-expanded={expanded}
              onPress={toggleDetails}
              testID="sidebar-usage-overview-toggle"
              trailing={expanded ? COLLAPSE_ICON : EXPAND_ICON}
            >
              {totalLabel}
            </Button>
          ) : null}
        </View>
        {histories.length ? (
          <HourlyUsageChart points={points} start={rangeStart} number={number} />
        ) : (
          <Text style={styles.caption}>{t(`sidebar.usageOverview.${emptyLabel}`)}</Text>
        )}
      </View>
      {histories.length > 0 ? (
        <View style={!expanded && styles.hidden}>
          <ModelUsageRanking histories={histories} number={number} />
          <CumulativeUsageChart
            histories={cumulative}
            loading={cumulativePending}
            number={number}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  overview: { maxHeight: "52%", flexGrow: 0, flexShrink: 0 },
  card: {
    marginHorizontal: theme.spacing[3],
    marginVertical: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
    gap: theme.spacing[1],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    // The header shares the Agents list's outer inset. The plot keeps the card's padding.
    marginHorizontal: -theme.spacing[3],
  },
  caption: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  value: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  history: { paddingVertical: theme.spacing[1], gap: theme.spacing[0.5] },
  foldButton: { paddingRight: theme.spacing[2], borderWidth: 0 },
  hidden: { display: "none" },
}));
