import { parseLocalImagePath } from "@getpaseo/protocol/path-utils";
import type { StreamItem } from "@/types/stream";
import { createAssistantMarkdownParser } from "@/utils/assistant-markdown-parser";
import { isTurnBoundary } from "./turn-membership";

const parser = createAssistantMarkdownParser();

function localImageKey(source: string): string | null {
  const path = parseLocalImagePath(source);
  if (path?.kind !== "posix" && path?.kind !== "drive") return null;
  // Markdown normalizes spaces in link destinations into URL escapes.
  if (/^file:/i.test(source)) return path.path;
  try {
    return decodeURIComponent(path.path);
  } catch {
    return path.path;
  }
}

/** Keep tool previews until their image appears in a later, committed reply in the same turn. */
export function findDuplicateToolImages(items: readonly StreamItem[]): Map<string, string> {
  const replacements = new Map<string, string>();
  const laterImages = new Map<string, string>();
  let next: StreamItem | null = null;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (isTurnBoundary(item, next)) laterImages.clear();
    next = item;
    if (item.kind !== "assistant_message" || !item.text.includes("![")) continue;

    if (item.messageId?.startsWith("tool-image:")) {
      // Only provider-created standalone previews may disappear. Keep all authored text.
      const match = /^\s*!\[Image\]\(([^\n]+)\)\s*$/.exec(item.text);
      const path = match ? localImageKey(match[1]!) : null;
      const replacement = path ? laterImages.get(path) : undefined;
      if (replacement && !item.turnMetrics) replacements.set(item.id, replacement);
      continue;
    }

    for (const token of parser.parse(item.text, {})) {
      for (const child of token.children ?? []) {
        if (child.type !== "image") continue;
        const source = child.attrGet("src");
        const path = source ? localImageKey(source) : null;
        if (path) laterImages.set(path, item.id);
      }
    }
  }
  return replacements;
}
