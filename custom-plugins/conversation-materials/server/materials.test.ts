import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractMaterials, makeMaterial, mergeMaterials } from "./extract";
import { extractDiagrams, saveInlineDiagrams } from "./diagrams";
import {
  emptyIndex,
  indexDirectory,
  previewMaterial,
  readIndex,
  snapshotOutput,
  writeIndex,
} from "./store";
import type { Material } from "../shared/contracts";

const now = "2026-12-18T02:00:00.000Z";
const entry = (seqStart: number, item: unknown) => ({
  seqStart,
  timestamp: now,
  item,
});
const tool = (detail: unknown, status = "completed") => ({
  type: "tool_call",
  status,
  detail,
});
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

describe("conversation materials", () => {
  it("distinguishes uploaded images, reads, writes and source URLs, retaining user attribution", () => {
    const cwd = join(tmpdir(), "materials-workspace");
    const combined = new Map<string, Material>();
    for (const item of [
      entry(1, {
        type: "user_message",
        text: "[paper](https://example.org/paper)",
        images: [{ path: join(cwd, "image.png"), fileName: "Screenshot" }],
      }),
      entry(2, tool({ type: "read", filePath: "config.yaml" })),
      entry(3, tool({ type: "write", filePath: "report.md" })),
      entry(
        4,
        tool({
          type: "search",
          webResults: [
            { title: "Research", url: "https://example.org/research" },
          ],
        })
      ),
      entry(5, {
        type: "assistant_message",
        text: "[image](image.png) https://example.org/paper",
      }),
      entry(6, tool({ type: "write", filePath: "failed.txt" }, "failed")),
    ])
      mergeMaterials(combined, extractMaterials(cwd, item));
    const items = [...combined.values()];
    expect(
      items.find((item) => item.target.endsWith("report.md"))
    ).toMatchObject({
      category: "output",
      origin: "write",
    });
    expect(
      items.find((item) => item.target.endsWith("config.yaml"))
    ).toMatchObject({
      category: "source",
      origin: "read",
    });
    expect(
      items.find((item) => item.target.endsWith("image.png"))
    ).toMatchObject({
      category: "source",
      origin: "user",
      title: "Screenshot",
    });
    expect(
      items.find((item) => item.target === "https://example.org/paper")
    ).toMatchObject({
      origin: "user",
    });
    expect(
      items.find((item) => item.target === "https://example.org/research")
    ).toMatchObject({
      title: "Research",
    });
    expect(items.some((item) => item.target.endsWith("failed.txt"))).toBe(
      false
    );
    expect(
      makeMaterial(cwd, "javascript:alert(1)", "source", "manual", null, now)
    ).toBeNull();
    expect(
      makeMaterial(
        cwd,
        "https://user:password@example.org/",
        "source",
        "manual",
        null,
        now
      )
    ).toBeNull();
  });

  it("recognizes successful plotting output printed as a bare path without misclassifying reads", () => {
    const cwd = "/workspace";
    const image = "/mnt/artifacts/prompt_attention.png";
    const source = "/mnt/artifacts/source_image.png";
    const command = [
      "cat > /tmp/draw.py <<'PY'",
      `out = Path(\\"${image}\\")`,
      `img = Image.open("${source}")`,
      "fig.savefig(out, dpi=170)",
      "print(out)",
      "PY",
      "python /tmp/draw.py",
    ].join("\n");
    const extracted = extractMaterials(
      cwd,
      entry(
        10,
        tool({
          type: "shell",
          command,
          output: `${image}\n${source}\n-rw------- 1 root root 503K Dec 18 ${image}`,
          exitCode: 0,
        })
      )
    );
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toMatchObject({
      target: image,
      category: "output",
      origin: "write",
    });
    expect(
      extractMaterials(
        cwd,
        entry(
          11,
          tool({
            type: "shell",
            command: `ls -lh "${image}"`,
            output: image,
            exitCode: 0,
          })
        )
      )
    ).toEqual([]);
    expect(
      extractMaterials(
        cwd,
        entry(
          12,
          tool({
            type: "shell",
            command,
            output: image,
            exitCode: 1,
          })
        )
      )
    ).toEqual([]);
    expect(
      extractMaterials(
        cwd,
        entry(
          13,
          tool({
            type: "shell",
            command: "python report.py",
            output: "Saved to /mnt/artifacts/report.pdf",
            exitCode: 0,
          })
        )
      )
    ).toMatchObject([
      { target: "/mnt/artifacts/report.pdf", category: "output" },
    ]);
  });

  it("indexes complete inline diagrams, ignores unrelated examples and preserves their preview", async () => {
    const directory = await mkdtemp(join(tmpdir(), "conversation-diagrams-test-"));
    directories.push(directory);
    const text = [
      "Generated diagrams",
      "````markdown",
      "```mermaid",
      "flowchart TD",
      "  example --> ignored",
      "```",
      "````",
      "```mermaid",
      "flowchart LR",
      "  Start --> Done",
      "```",
      "~~~mmd",
      "sequenceDiagram",
      "  Alice->>Bob: hello",
      "~~~",
      "```mermaid",
      "flowchart TD",
      "  unfinished --> block",
    ].join("\n");
    expect(extractDiagrams(text)).toHaveLength(2);
    const message = entry(2652, { type: "assistant_message", text });
    const rows = await saveInlineDiagrams(directory, directory, message);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ category: "output", origin: "diagram", targetKind: "file", seq: 2652 });
    expect(rows[0].title).toContain("flowchart");
    expect(await previewMaterial(rows[0])).toEqual({ markdown: "```mermaid\nflowchart LR\n  Start --> Done\n```\n" });
    expect(await saveInlineDiagrams(directory, directory, message)).toEqual(rows);
    expect(await saveInlineDiagrams(directory, directory, entry(2653, { type: "user_message", text }))).toEqual([]);
  });

  it("persists separate agent indexes and previews a frozen output after the original changes", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "conversation-materials-test-")
    );
    directories.push(directory);
    const original = join(directory, "report.md");
    await writeFile(original, "# Original");
    const agentA = indexDirectory("agent/a", directory);
    const agentB = indexDirectory("agent/b", directory);
    const item = makeMaterial(directory, original, "output", "write", 1, now)!;
    const saved = await snapshotOutput(agentA, directory, item);
    expect(saved.snapshot).toBeTruthy();
    await writeIndex(agentA, {
      ...emptyIndex(),
      updatedAt: now,
      items: [saved],
    });
    await writeFile(original, "# Changed");
    const persisted = await readIndex(agentA);
    expect((await readIndex(agentB)).items).toEqual([]);
    expect(await readFile(saved.snapshot!, "utf8")).toBe("# Original");
    expect(await previewMaterial(persisted.items[0]!)).toEqual({
      text: "# Original",
    });
  });
});
