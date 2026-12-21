import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Material } from "../shared/contracts";
import type { TimelineEntry } from "./extract";
import { makeMaterial } from "./extract";

const MAX_DIAGRAM_BYTES = 256 * 1024;

interface Diagram {
  title: string;
  markdown: string;
}

/** Collect complete Mermaid/mmd fences, ignoring examples inside other fenced blocks. */
export function extractDiagrams(message: string): Diagram[] {
  const diagrams: Diagram[] = [];
  let active: { marker: string; mermaid: boolean; lines: string[] } | null = null;
  for (const line of message.split(/\r?\n/)) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!active) {
      if (fence) {
        const info = fence[2].trim().split(/\s+/, 1)[0].toLowerCase();
        active = {
          marker: fence[1],
          mermaid: info === "mermaid" || info === "mmd",
          lines: [],
        };
      }
      continue;
    }
    if (
      fence &&
      fence[1][0] === active.marker[0] &&
      fence[1].length >= active.marker.length &&
      !fence[2].trim()
    ) {
      if (active.mermaid) {
        const source = active.lines.join("\n").trim();
        if (source && Buffer.byteLength(source, "utf8") <= MAX_DIAGRAM_BYTES - 32) {
          // Use the matching fence from the message so a longer embedded marker remains safe.
          const markdown = active.marker + "mermaid\n" + source + "\n" + active.marker + "\n";
          const title = /^\s*title\s*:\s*(.+)$/m.exec(source)?.[1]?.trim().slice(0, 160);
          const kind =
            /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph|sankey|quadrantChart|xychart|architecture-beta|block-beta|kanban)\b/im.exec(
              source,
            )?.[1];
          diagrams.push({ title: title || ["Mermaid", kind].filter(Boolean).join(" "), markdown });
        }
      }
      active = null;
    } else if (active.mermaid) {
      active.lines.push(line);
    }
  }
  return diagrams;
}

/** Persist inline diagrams as private, content-addressed Markdown files on the agent's daemon. */
export async function saveInlineDiagrams(
  directory: string,
  cwd: string,
  entry: TimelineEntry,
): Promise<Material[]> {
  const item = entry.item as { type?: unknown; text?: unknown } | null;
  if (item?.type !== "assistant_message" || typeof item.text !== "string") return [];
  const diagrams = extractDiagrams(item.text);
  if (!diagrams.length) return [];

  const root = join(directory, "diagrams");
  await mkdir(root, { recursive: true });
  const rows: Material[] = [];
  for (const [index, diagram] of diagrams.entries()) {
    const digest = createHash("sha256").update(diagram.markdown).digest("hex");
    const path = join(root, "mermaid-" + digest + ".md");
    const current = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (current !== diagram.markdown) {
      const temp = path + "." + randomUUID() + ".tmp";
      await writeFile(temp, diagram.markdown, { mode: 0o600 });
      await rename(temp, path);
    }
    const title =
      diagram.title + " · #" + entry.seqStart + (diagrams.length > 1 ? "." + (index + 1) : "");
    const material = makeMaterial(
      cwd,
      path,
      "output",
      "diagram",
      entry.seqStart,
      entry.timestamp,
      title,
    );
    if (material) rows.push(material);
  }
  return rows;
}
