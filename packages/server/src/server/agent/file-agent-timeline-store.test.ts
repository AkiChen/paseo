import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { FileAgentTimelineStore } from "./file-agent-timeline-store.js";

test("reads the legacy timeline with replacements and a partial trailing write", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "paseo-legacy-timeline-"));
  try {
    const store = new FileAgentTimelineStore(directory);
    expect(await store.getCommittedRows("missing")).toEqual([]);
    const row = {
      seq: 1,
      timestamp: "2026-12-15T00:00:00.000Z",
      item: { type: "assistant_message", text: "before", messageId: "m1" },
    };
    const updated = { ...row, item: { ...row.item, text: "after" } };
    const name = `agent-${Buffer.from("test").toString("base64url")}.jsonl`;
    await writeFile(
      path.join(directory, name),
      [JSON.stringify({ row }), JSON.stringify({ update: updated }), '{"row":'].join("\n"),
    );
    expect(await store.getCommittedRows("test")).toEqual([updated]);
  } finally {
    await rm(directory, { recursive: true });
  }
});
