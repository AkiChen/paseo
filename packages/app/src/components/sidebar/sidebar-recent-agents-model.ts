import type { TFunction } from "i18next";
import { z } from "zod";
import type { AggregatedAgent } from "@/hooks/use-aggregated-agents";
import { getStatusBucketLabel } from "@/hooks/sidebar-status-view-model";
import {
  deriveSidebarStateBucket,
  STATUS_BUCKET_ORDER,
  type SidebarStateBucket,
} from "@/utils/sidebar-agent-state";

export interface RecentAgentGroup {
  bucket: SidebarStateBucket;
  label: string;
  agents: AggregatedAgent[];
}

/**
 * The agents the sidebar lists in its Agents mode.
 *
 * Root agents only: a subagent is a tool call's child that the parent track owns, so surfacing it
 * next to the conversations the user switches between would present implementation detail as a
 * destination. Archived agents are closed, not recent.
 */
export function selectRecentAgents(agents: readonly AggregatedAgent[]): AggregatedAgent[] {
  return agents
    .filter((agent) => !agent.archivedAt && !agent.parentAgentId)
    .sort(compareRecentAgents);
}

/**
 * Groups the recent agents the way the workspace list already groups workspaces.
 *
 * Running agents sort by id, not by activity. Their activity updates constantly, and a list that
 * reorders under the pointer is worse than one whose order is arbitrary but fixed; the id is the
 * only stable key an agent has. Every other bucket keeps newest-activity-first, because there the
 * user is looking for what just happened rather than trying to click a moving target.
 */
export function buildRecentAgentGroups(
  agents: readonly AggregatedAgent[],
  t: TFunction,
): RecentAgentGroup[] {
  const buckets = new Map<SidebarStateBucket, AggregatedAgent[]>();
  for (const agent of selectRecentAgents(agents)) {
    const bucket = getRecentAgentBucket(agent);
    const rows = buckets.get(bucket) ?? [];
    rows.push(agent);
    buckets.set(bucket, rows);
  }

  const groups: RecentAgentGroup[] = [];
  for (const bucket of STATUS_BUCKET_ORDER) {
    const rows = buckets.get(bucket);
    if (!rows || rows.length === 0) {
      continue;
    }
    rows.sort(bucket === "running" ? compareByAgentId : compareRecentAgents);
    groups.push({ bucket, label: getStatusBucketLabel(bucket, t), agents: rows });
  }
  return groups;
}

export const AGENT_TOPIC_LABEL = "paseo.sidebar.topic";
export const AGENT_TOPIC_ID_LABEL = "paseo.sidebar.topic-id";
export const AGENT_TOPIC_DETAILS_LABEL = "paseo.sidebar.topic-details";
export const AGENT_TOPIC_MAX_LENGTH = 80;

const topicDetailsSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(AGENT_TOPIC_MAX_LENGTH),
  // Retain the old field when writing labels that older clients may still read.
  icon: z.string().default("folder"),
  revision: z.number().int().nonnegative(),
});
export type AgentTopicDetails = z.infer<typeof topicDetailsSchema>;

export interface AgentTopic {
  details: AgentTopicDetails;
  agents: AggregatedAgent[];
}

export function getAgentTopicId(agent: Pick<AggregatedAgent, "labels">): string {
  const legacyName = agent.labels[AGENT_TOPIC_LABEL]?.trim().normalize("NFC");
  if (!legacyName) return "";
  return agent.labels[AGENT_TOPIC_ID_LABEL] || legacyName;
}

export function readTopicDetails(
  agent: Pick<AggregatedAgent, "labels">,
  id: string,
): AgentTopicDetails {
  try {
    const raw = agent.labels[AGENT_TOPIC_DETAILS_LABEL];
    const stored = raw && topicDetailsSchema.safeParse(JSON.parse(raw));
    if (stored && stored.success && stored.data.id === id) return stored.data;
  } catch {
    // Older clients only store the original topic name.
  }
  return {
    id,
    name: agent.labels[AGENT_TOPIC_LABEL].trim().normalize("NFC"),
    icon: "folder",
    revision: 0,
  };
}

export function buildAgentTopics(agents: readonly AggregatedAgent[]): AgentTopic[] {
  const byTopic = new Map<string, AgentTopic>();
  for (const agent of selectRecentAgents(agents)) {
    const id = getAgentTopicId(agent);
    if (!id) continue;
    const details = readTopicDetails(agent, id);
    const topic = byTopic.get(id) ?? { details, agents: [] };
    // Prefer the latest copy across hosts. Use stable content order to resolve concurrent writes
    // based on the same revision, independent of the order in which hosts connected.
    const current = topic.details;
    if (
      details.revision > current.revision ||
      (details.revision === current.revision && JSON.stringify(details) > JSON.stringify(current))
    ) {
      topic.details = details;
    }
    topic.agents.push(agent);
    byTopic.set(id, topic);
  }

  // Members enter each group newest first, so the first member is the group's last activity.
  return Array.from(byTopic.values()).sort(
    (a, b) =>
      b.agents[0].lastActivityAt.getTime() - a.agents[0].lastActivityAt.getTime() ||
      a.details.name.localeCompare(b.details.name) ||
      a.details.id.localeCompare(b.details.id),
  );
}

export function buildRecentAgentSections(
  agents: readonly AggregatedAgent[],
  t: TFunction,
): RecentAgentGroup[] {
  const rows: Record<"attention" | "running" | "done", AggregatedAgent[]> = {
    attention: [],
    running: [],
    done: [],
  };
  for (const { bucket, agents: members } of buildRecentAgentGroups(agents, t)) {
    const section =
      bucket === "done"
        ? "done"
        : bucket === "running" || bucket === "waiting"
          ? "running"
          : "attention";
    rows[section].push(...members);
  }
  return (["attention", "running", "done"] as const).flatMap((bucket) =>
    rows[bucket].length
      ? [{ bucket, label: getStatusBucketLabel(bucket, t), agents: rows[bucket] }]
      : [],
  );
}

export function getRecentAgentBucket(agent: AggregatedAgent): SidebarStateBucket {
  return deriveSidebarStateBucket({
    status: agent.status,
    requiresAttention: Boolean(agent.requiresAttention),
    attentionReason: agent.attentionReason ?? null,
    pendingPermissionCount: agent.pendingPermissionCount ?? 0,
  });
}

function compareRecentAgents(left: AggregatedAgent, right: AggregatedAgent): number {
  const byActivity = right.lastActivityAt.getTime() - left.lastActivityAt.getTime();
  if (byActivity !== 0) {
    return byActivity;
  }
  return compareByAgentId(left, right);
}

function compareByAgentId(left: AggregatedAgent, right: AggregatedAgent): number {
  if (left.serverId !== right.serverId) {
    return left.serverId.localeCompare(right.serverId);
  }
  return left.id.localeCompare(right.id);
}
