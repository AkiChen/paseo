import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View, type PointerEvent } from "react-native";
import Svg, { Polyline, Rect } from "react-native-svg";
import { StyleSheet } from "react-native-unistyles";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  HOUR_MS,
  cumulativeUsage,
  rankUsageModels,
  type CumulativeHistory,
  type CumulativeMetric,
  type ModelUsageMetric,
  type UsageHistory,
} from "./overview-model";

const HOUR_COLUMN_WIDTH = 10;
const PLOT_HEIGHT = 52;
const HOURLY_COLOR = "#8A7FA8";
const AGENT_COLORS: Record<string, string> = {
  codex: "#4C8DFF",
  agy: "#487F9B",
  claude: "#D97757",
  opencode: "#3E9B72",
  pi: "#8F6FD1",
  codebuddy: "#16B8A6",
};

export function HourlyUsageChart({
  points,
  start,
  number,
}: {
  points: readonly number[];
  start: number;
  number: Intl.NumberFormat;
}) {
  const { i18n } = useTranslation();
  const [hovered, setHovered] = useState<number | null>(null);
  const movePointer = useCallback(
    (event: PointerEvent) => {
      const target = event.currentTarget as unknown as HTMLElement;
      const { left, width } = target.getBoundingClientRect();
      const column = Math.floor(((event.nativeEvent.clientX - left) / width) * points.length);
      setHovered(Math.max(0, Math.min(points.length - 1, column)));
    },
    [points.length],
  );
  const leaveChart = useCallback(() => setHovered(null), []);
  const hour = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const label = (index: number) => hour.format(start + index * HOUR_MS);
  const buckets = points.map((value, index) => ({ value, time: start + index * HOUR_MS }));
  const peak = Math.max(1, ...points);
  const height = (value: number) => (value / peak) * (PLOT_HEIGHT - 2);
  const average = points.map((_, index) => {
    const window = points.slice(Math.max(0, index - 6), index + 1);
    return window.reduce((sum, point) => sum + point, 0) / window.length;
  });
  const line = average
    .map((value, index) => `${index * HOUR_COLUMN_WIDTH + 5},${PLOT_HEIGHT - 1 - height(value)}`)
    .join(" ");
  return (
    <>
      <View testID="sidebar-usage-hourly-chart">
        <Svg
          width="100%"
          height={PLOT_HEIGHT}
          viewBox={`0 0 ${points.length * HOUR_COLUMN_WIDTH} ${PLOT_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          {buckets.map(({ value, time }, index) => (
            <Rect
              key={time}
              x={index * HOUR_COLUMN_WIDTH + 2}
              y={PLOT_HEIGHT - height(value)}
              width={6}
              height={height(value)}
              rx={0.7}
              fill={HOURLY_COLOR}
              opacity={hovered === null || hovered === index ? 1 : 0.65}
            />
          ))}
          <Polyline
            points={line}
            fill="none"
            stroke="#777580"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeDasharray="0.1 4"
          />
        </Svg>
        <View
          style={styles.hoverArea}
          onPointerMove={movePointer}
          onPointerLeave={leaveChart}
          aria-hidden
        />
        {hovered !== null ? (
          <View pointerEvents="none" style={styles.hourLabel}>
            <Text style={styles.secondary}>
              {label(hovered)} · {number.format(points[hovered])} tokens
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.axis}>
        {[0, 6, 12, 18, points.length - 1].map((index) => (
          <Text key={index} style={styles.secondary}>
            {label(index)}
          </Text>
        ))}
      </View>
    </>
  );
}

const MODEL_METRICS = ["totalTokens", "requests", "costUsd"] as const;
const CUMULATIVE_PLOT_HEIGHT = 64;
const DAY_COLUMN_WIDTH = 26;

export function CumulativeUsageChart({
  histories,
  loading,
  number,
}: {
  histories: readonly CumulativeHistory[];
  loading: boolean;
  number: Intl.NumberFormat;
}) {
  const { t, i18n } = useTranslation();
  const [metric, setMetric] = useState<CumulativeMetric>("byAgent");
  const { days, agents } = cumulativeUsage(histories, metric);
  const total = days.at(-1)?.total ?? 0;
  const currency = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: "currency",
    currency: "USD",
  });
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  });
  const formatter = metric === "byAgentCostUsd" ? currency : number;
  const columns = days.flatMap((day, index) => {
    let bottom = CUMULATIVE_PLOT_HEIGHT;
    return agents.map(({ id }) => {
      const height = ((day.values.get(id) ?? 0) / Math.max(0.01, total)) * CUMULATIVE_PLOT_HEIGHT;
      bottom -= height;
      return { key: `${day.key}:${id}`, x: index * DAY_COLUMN_WIDTH + 4, y: bottom, height, id };
    });
  });
  return (
    <View style={styles.ranking} testID="sidebar-usage-cumulative">
      <View style={styles.cumulativeHeader}>
        <Text style={styles.heading}>{t("sidebar.usageOverview.cumulative")}</Text>
        {days.length > 0 ? <Text style={styles.heading}>{formatter.format(total)}</Text> : null}
      </View>
      <SegmentedControl
        options={[
          { value: "byAgent", label: t("sidebar.usageOverview.totalTokens") },
          { value: "byAgentCostUsd", label: t("sidebar.usageOverview.costUsd") },
        ]}
        size="sm"
        variant="pills"
        value={metric}
        onValueChange={setMetric}
      />
      {days.length > 0 ? (
        <>
          <Svg
            width="100%"
            height={CUMULATIVE_PLOT_HEIGHT}
            viewBox={`0 0 ${days.length * DAY_COLUMN_WIDTH} ${CUMULATIVE_PLOT_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            {columns.map(({ key, id, x, y, height }) => (
              <Rect key={key} x={x} y={y} width={18} height={height} fill={agentColor(id)} />
            ))}
          </Svg>
          <View style={styles.axis}>
            {days.map(({ key }) => (
              <Text key={key} style={[styles.secondary, styles.dayLabel]}>
                {date.format(Date.parse(key))}
              </Text>
            ))}
          </View>
          <View style={styles.legend}>
            {agents.map(({ id, label, value }) => (
              <View key={id} style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: agentColor(id) }]} />
                <Text style={styles.secondary}>
                  {label} {formatter.format(value)}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <Text style={styles.secondary}>
          {t(loading ? "sidebar.usageOverview.loading" : "sidebar.usageOverview.error")}
        </Text>
      )}
    </View>
  );
}

function agentColor(id: string) {
  return AGENT_COLORS[id] ?? "#8A8F96";
}

export function ModelUsageRanking({
  histories,
  number,
}: {
  histories: readonly UsageHistory[];
  number: Intl.NumberFormat;
}) {
  const { t, i18n } = useTranslation();
  const [metric, setMetric] = useState<ModelUsageMetric>("totalTokens");
  const { rows, total } = rankUsageModels(histories, metric);
  const currency = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: "currency",
    currency: "USD",
  });
  const percent = new Intl.NumberFormat(i18n.resolvedLanguage, { style: "percent" });
  const format = (value: number) => (metric === "costUsd" ? currency : number).format(value);
  const max = rows[0]?.value ?? 1;
  return (
    <View style={styles.ranking} testID="sidebar-usage-models">
      <Text style={styles.heading}>{t("sidebar.usageOverview.models")}</Text>
      <SegmentedControl
        options={MODEL_METRICS.map((value) => ({
          value,
          label: t(`sidebar.usageOverview.${value}`),
        }))}
        size="sm"
        variant="pills"
        value={metric}
        onValueChange={setMetric}
      />
      {rows.map(({ name, agents, value }, index) => (
        <View key={name} style={styles.model}>
          <View style={styles.modelHeader}>
            <Text style={styles.secondary}>{index + 1}</Text>
            <View style={styles.modelName}>
              <Text numberOfLines={1} style={styles.heading}>
                {name || t("sidebar.usageOverview.unknownModel")}
              </Text>
              <Text numberOfLines={1} style={styles.secondary}>
                {[...agents.values()].join(" · ")}
              </Text>
            </View>
            <Text style={styles.heading}>{format(value)}</Text>
            <Text style={styles.share}>{percent.format(value / total)}</Text>
          </View>
          <View style={styles.barTrack}>
            <View
              style={[
                styles.bar,
                {
                  width: `${(value / max) * 100}%`,
                  backgroundColor: agentColor(agents.keys().next().value ?? ""),
                },
              ]}
            />
          </View>
        </View>
      ))}
      <Text style={styles.secondary}>
        {rows.length
          ? t("sidebar.usageOverview.modelTotal", { count: rows.length, total: format(total) })
          : t("sidebar.usageOverview.noModels")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  hoverArea: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  hourLabel: {
    position: "absolute",
    top: 0,
    left: 0,
    backgroundColor: theme.colors.surface1,
    paddingHorizontal: theme.spacing[1],
    borderRadius: theme.borderRadius.base,
  },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  ranking: { gap: theme.spacing[1], paddingBottom: theme.spacing[2] },
  cumulativeHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dayLabel: { flex: 1, textAlign: "center" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1] },
  legendItem: { flexDirection: "row", alignItems: "center", gap: theme.spacing[0.5] },
  legendSwatch: { width: 6, height: 6, borderRadius: 1 },
  heading: { color: theme.colors.foreground, fontSize: theme.fontSize.sm, fontWeight: "600" },
  secondary: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  model: {
    gap: theme.spacing[1],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
    paddingVertical: theme.spacing[1],
  },
  modelHeader: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1] },
  modelName: { flex: 1, minWidth: 0 },
  share: {
    minWidth: 33,
    textAlign: "right",
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  barTrack: { height: 3, borderRadius: 2, backgroundColor: theme.colors.surface2 },
  bar: { height: 3, borderRadius: 2 },
}));
