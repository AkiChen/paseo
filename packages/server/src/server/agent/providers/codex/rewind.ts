import type {
  CodexThreadForkParams,
  CodexThreadForkResponse,
  CodexThreadRollbackParams,
  CodexThreadRollbackResponse,
} from "./app-server-transport.js";
import {
  parseCodexThreadForkResponse,
  parseCodexThreadRollbackResponse,
} from "./app-server-transport.js";
import { readCodexThreadHistoryMode, type CodexThreadHistoryMode } from "./thread-history.js";
export { readCodexThreadHistoryMode, type CodexThreadHistoryMode };
import type { ConversationRewindCut } from "../../agent-sdk-types.js";

export interface CodexRewindClient {
  forkThread?(params: CodexThreadForkParams): Promise<CodexThreadForkResponse>;
  rollbackThread?(params: CodexThreadRollbackParams): Promise<CodexThreadRollbackResponse>;
  request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown>;
}

export interface CodexUserMessageTurn {
  messageId: string;
  /** The native turn the message started or joined; null when Codex did not say. */
  turnId: string | null;
}

export interface CodexUserMessageTurnIndex {
  resolve(messageId: string): { index: number; turnId: string | null } | null;
  count(): number;
  /** The thread's user messages, in order. A steered message shares its native turn's id. */
  list(): readonly CodexUserMessageTurn[];
}

/**
 * What the provider kept, given the first user message the rewind removed. Codex removes whole
 * native turns, so a steered target takes the earlier messages of its turn with it.
 */
function rewindCut(
  messages: readonly CodexUserMessageTurn[],
  targetIndex: number,
  firstRemoved: number,
): ConversationRewindCut {
  if (firstRemoved === targetIndex) return { kind: "at_target" };
  return { kind: "after", retainedMessageId: messages[firstRemoved - 1]?.messageId ?? null };
}

/** The index of the first message in the native turn of `messages[index]`. */
function turnStart(messages: readonly CodexUserMessageTurn[], index: number): number {
  const turnId = messages[index]?.turnId ?? null;
  if (turnId === null) return index;
  let start = index;
  while (start > 0 && messages[start - 1]!.turnId === turnId) start -= 1;
  return start;
}

/** The index of the first message a rollback of the last `numTurns` native turns removes. */
function rollbackStart(messages: readonly CodexUserMessageTurn[], numTurns: number): number {
  let start = messages.length;
  for (let turns = 0; turns < numTurns && start > 0; turns += 1) {
    start = turnStart(messages, start - 1);
  }
  return start;
}

async function forkCodexThread(
  client: CodexRewindClient,
  params: CodexThreadForkParams,
): Promise<CodexThreadForkResponse> {
  if (client.forkThread) {
    return client.forkThread(params);
  }
  return parseCodexThreadForkResponse(await client.request("thread/fork", params));
}

async function rollbackCodexThread(
  client: CodexRewindClient,
  params: CodexThreadRollbackParams,
): Promise<CodexThreadRollbackResponse> {
  if (client.rollbackThread) {
    return client.rollbackThread(params);
  }
  return parseCodexThreadRollbackResponse(await client.request("thread/rollback", params));
}

/**
 * Codex does not carry the parent thread's config into a fork; without it the
 * forked thread falls back to the default model provider.
 */
function buildForkParams(input: {
  threadId: string;
  cwd?: string | null;
  model?: string | null;
  serviceTier?: string | null;
  config?: Record<string, unknown> | null;
}): CodexThreadForkParams {
  return {
    threadId: input.threadId,
    cwd: input.cwd ?? null,
    model: input.model ?? null,
    serviceTier: input.serviceTier ?? null,
    ...(input.config ? { config: input.config } : {}),
    excludeTurns: false,
    persistExtendedHistory: true,
  };
}

export async function revertCodexConversation(input: {
  client: CodexRewindClient;
  threadId: string | null;
  messageId: string;
  cwd?: string | null;
  model?: string | null;
  serviceTier?: string | null;
  config?: Record<string, unknown> | null;
  developerInstructions?: string;
  userMessageTurns: CodexUserMessageTurnIndex;
  threadRollbackAvailable: boolean;
  setThreadId: (threadId: string) => void | Promise<void>;
}): Promise<ConversationRewindCut> {
  if (!input.threadId) {
    throw new Error("Codex thread is not ready for rewind");
  }

  const targetTurn = input.userMessageTurns.resolve(input.messageId);
  if (targetTurn === null) {
    throw new Error(`Codex could not find user message ${input.messageId} in the current thread`);
  }

  const messages = input.userMessageTurns.list();
  const currentUserTurnCount = input.userMessageTurns.count();
  const numTurns = currentUserTurnCount - targetTurn.index;
  if (numTurns < 0) {
    throw new Error(`Codex user message ${input.messageId} is outside the current thread`);
  }

  // Codex does not carry the parent thread's config into a fork; without it the
  // forked thread falls back to the default model provider.
  const forkParams: CodexThreadForkParams = {
    threadId: input.threadId,
    cwd: input.cwd ?? null,
    model: input.model ?? null,
    serviceTier: input.serviceTier ?? null,
    ...(input.config ? { config: input.config } : {}),
    ...(input.developerInstructions ? { developerInstructions: input.developerInstructions } : {}),
    // Paseo re-reads the rewound thread through paged history, not the fork reply.
    excludeTurns: true,
    persistExtendedHistory: true,
  };

  if (
    !input.threadRollbackAvailable ||
    (await readCodexThreadHistoryMode(input.client, input.threadId)) === "paginated"
  ) {
    if (!targetTurn.turnId) {
      throw new Error(`Codex could not find the turn containing user message ${input.messageId}`);
    }
    const forked = await forkCodexThread(input.client, {
      ...forkParams,
      beforeTurnId: targetTurn.turnId,
    });
    await input.setThreadId(forked.thread.id);
    return rewindCut(messages, targetTurn.index, turnStart(messages, targetTurn.index));
  }

  // Legacy threads on Codex before 0.156 fork and then roll back. Fork is
  // non-destructive: the old thread file stays on disk and remains
  // recoverable with `codex resume <old-uuid>` if the rewind target was wrong.
  const forked = await forkCodexThread(input.client, forkParams);
  const forkedThreadId = forked.thread.id;

  // Codex rollback is chat-only by design. File edits from rewound turns stay
  // on disk; a future file primitive would be a separate capability.
  const rolledBack = await rollbackCodexThread(input.client, {
    threadId: forkedThreadId,
    numTurns,
  });
  await input.setThreadId(rolledBack.thread.id);
  return rewindCut(messages, targetTurn.index, rollbackStart(messages, numTurns));
}

/**
 * Branch a Codex thread without touching the source.
 *
 * `truncateFromUserMessageId` names the first user message the branch must not
 * inherit, so the caller keeps everything before it (the turn the user forked
 * from). Paginated threads fork before that turn; legacy threads fork the whole
 * thread and roll the extra turns off the copy.
 */
export async function forkCodexConversation(input: {
  client: CodexRewindClient;
  threadId: string;
  truncateFromUserMessageId?: string | null;
  cwd?: string | null;
  model?: string | null;
  serviceTier?: string | null;
  config?: Record<string, unknown> | null;
  userMessageTurns: CodexUserMessageTurnIndex;
  /**
   * History mode read from the session that owns the source thread. A cold
   * client forked in a separate app-server can read it too, but the live one is
   * cheaper and never contends with the writer lock.
   */
  historyMode?: CodexThreadHistoryMode;
}): Promise<string> {
  const truncateFromUserMessageId = input.truncateFromUserMessageId ?? null;
  const truncateTurn = truncateFromUserMessageId
    ? input.userMessageTurns.resolve(truncateFromUserMessageId)
    : null;
  if (truncateFromUserMessageId && truncateTurn === null) {
    throw new Error(
      `Codex could not find user message ${truncateFromUserMessageId} in the current thread`,
    );
  }

  const forkParams = buildForkParams(input);
  const historyMode =
    input.historyMode ?? (await readCodexThreadHistoryMode(input.client, input.threadId));

  if (historyMode === "paginated") {
    if (!truncateTurn) {
      return (await forkCodexThread(input.client, forkParams)).thread.id;
    }
    if (!truncateTurn.turnId) {
      throw new Error(
        `Codex could not find the turn containing user message ${truncateFromUserMessageId}`,
      );
    }
    const forked = await forkCodexThread(input.client, {
      ...forkParams,
      beforeTurnId: truncateTurn.turnId,
    });
    return forked.thread.id;
  }

  const forked = await forkCodexThread(input.client, forkParams);
  const numTurns = truncateTurn ? input.userMessageTurns.count() - truncateTurn.index : 0;
  if (numTurns <= 0) {
    return forked.thread.id;
  }
  // Rollback shapes the copy only: the source thread keeps every turn.
  const rolledBack = await rollbackCodexThread(input.client, {
    threadId: forked.thread.id,
    numTurns,
  });
  return rolledBack.thread.id;
}
