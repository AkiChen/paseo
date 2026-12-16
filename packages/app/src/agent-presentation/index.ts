import { useShallow } from "zustand/shallow";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/i18next";
import { useModelIcon } from "@/components/model-icons";
import type { PanelDescriptor } from "@/panels/panel-registry";
import { resolveAgentLabel } from "@/panels/tab-labels";
import { useSessionStore, selectAgentTurnPresentation, type Agent } from "@/stores/session-store";
import { countedBackgroundWork } from "@getpaseo/protocol/agent-state-bucket";
import { deriveSidebarStateBucket } from "@/utils/sidebar-agent-state";

/**
 * Live first: `model_changed` writes runtimeInfo, so it is the model the agent is running now; the
 * snapshot field covers agents created before any runtime info existed.
 */
export function resolveAgentModel(agent: Agent | null | undefined): string | null {
  return agent?.runtimeInfo?.model ?? agent?.model ?? null;
}
export { resolveAgentLabel };

function formatProviderLabel(provider: Agent["provider"]): string {
  if (!provider) {
    return "Agent";
  }
  return provider
    .split(/[-_\s]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

type SessionAgents = ReturnType<typeof useSessionStore.getState>["sessions"][string];

function findAgent(session: SessionAgents | undefined, agentId: string): Agent | null {
  return session?.agents?.get(agentId) ?? session?.agentDetails?.get(agentId) ?? null;
}

export function useAgentDescriptor(
  target: { kind: "agent"; agentId: string },
  context: { serverId: string },
): PanelDescriptor {
  useTranslation();
  const descriptorState = useSessionStore(
    useShallow((state) => {
      const session = state.sessions[context.serverId];
      const agent = findAgent(session, target.agentId);
      return {
        provider: agent?.provider ?? "codex",
        model: resolveAgentModel(agent),
        title: agent?.title ?? null,
        status: agent?.status ?? null,
        backgroundWork: agent?.backgroundWork,
        waitingOn: agent?.waitingOn,
        pendingPermissionCount: agent?.pendingPermissions.length ?? 0,
        requiresAttention: agent?.requiresAttention ?? false,
        attentionReason: agent?.attentionReason ?? null,
        isTurnActive: selectAgentTurnPresentation(session, target.agentId).isActive,
      };
    }),
  );
  // The tab glyph follows the agent's model, not just its provider, so a harness
  // that fronts several vendors does not show one robot for all of them.
  const icon = useModelIcon({
    provider: descriptorState.provider,
    modelId: descriptorState.model,
    serverId: context.serverId,
  });
  return buildAgentDescriptor({ ...descriptorState, icon });
}

/**
 * What a waiting agent waits on. It counts its own running background work plus the agents it
 * awaits, so with none of the first running, it is waiting on agents.
 */
function describeWaiting(backgroundWork: Agent["backgroundWork"]): string {
  return countedBackgroundWork(backgroundWork) > 0
    ? i18n.t("message.backgroundWork.running")
    : i18n.t("message.waitingOnAgents");
}

export function buildAgentDescriptor(input: {
  provider: Agent["provider"];
  title: string | null;
  status: Agent["status"] | null;
  backgroundWork?: Agent["backgroundWork"];
  waitingOn?: Agent["waitingOn"];
  pendingPermissionCount: number;
  requiresAttention: boolean;
  attentionReason: Agent["attentionReason"];
  isTurnActive: boolean;
  icon: PanelDescriptor["icon"];
}): PanelDescriptor {
  const provider = input.provider;
  const label = resolveAgentLabel(input.title);
  const statusBucket = input.status
    ? deriveSidebarStateBucket({
        status: input.isTurnActive ? "running" : input.status,
        backgroundWork: input.backgroundWork,
        waitingOn: input.waitingOn,
        pendingPermissionCount: input.pendingPermissionCount,
        requiresAttention: input.requiresAttention,
        attentionReason: input.attentionReason,
      })
    : null;

  return {
    label: label ?? "",
    subtitle:
      statusBucket === "waiting"
        ? describeWaiting(input.backgroundWork)
        : `${formatProviderLabel(provider)} agent`,
    tooltip: label ?? `${formatProviderLabel(provider)} agent`,
    titleState: label ? "ready" : "loading",
    icon: input.icon,
    statusBucket,
  };
}
