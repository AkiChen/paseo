import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AgentTimelineRow } from "./agent-timeline-store-types.js";

type TimelineRecord = { row: AgentTimelineRow } | { update: AgentTimelineRow };

function parseRecord(line: string): TimelineRecord | null {
  if (line.trim().length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    // A write interrupted mid-append leaves a partial trailing line.
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const candidate = parsed as { row?: unknown; update?: unknown };
  const raw = candidate.update ?? candidate.row;
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const row = raw as AgentTimelineRow;
  if (
    typeof row.seq !== "number" ||
    !Number.isInteger(row.seq) ||
    row.seq <= 0 ||
    typeof row.timestamp !== "string" ||
    typeof row.item !== "object" ||
    row.item === null
  ) {
    return null;
  }
  return candidate.update ? { update: row } : { row };
}

/** Reads the fork's pre-SQLite timeline for an agent that cannot replay its own history. */
export class FileAgentTimelineStore {
  constructor(private readonly directory: string) {}

  async getCommittedRows(agentId: string): Promise<AgentTimelineRow[]> {
    const fileName = `agent-${Buffer.from(agentId, "utf8").toString("base64url")}.jsonl`;
    let contents: string;
    try {
      contents = await readFile(path.join(this.directory, fileName), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const rows = new Map<number, AgentTimelineRow>();
    for (const line of contents.split("\n")) {
      const record = parseRecord(line);
      if (!record) continue;
      const row = "update" in record ? record.update : record.row;
      rows.set(row.seq, row);
    }
    return [...rows.values()].sort((a, b) => a.seq - b.seq);
  }
}
