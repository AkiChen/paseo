import { createHash } from "node:crypto";
import { basename, isAbsolute, resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractMedia,
  mediaKind,
  safeSource,
} from "../shared/essentials-media";
import type { Category, Material } from "../shared/contracts";

export type TimelineEntry = {
  seqStart: number;
  timestamp: string;
  item: unknown;
};
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export function makeMaterial(
  cwd: string,
  raw: unknown,
  category: Category,
  origin: Material["origin"],
  seq: number | null,
  timestamp: string,
  title?: unknown
): Material | null {
  if (typeof raw !== "string" || raw.length > 8192) return null;
  const source = raw.trim();
  if (!source || /^data:/i.test(source)) return null;
  const windowsPath = win32.isAbsolute(source) && /^[a-z]:/i.test(source);
  if (!windowsPath && !safeSource(source)) return null;
  let target: string;
  let targetKind: Material["targetKind"] = "file";
  try {
    if (/^https?:\/\//i.test(source)) {
      const url = new URL(source);
      if (url.username || url.password) return null;
      target = url.href;
      targetKind = "web";
    } else if (source.startsWith("file:")) target = fileURLToPath(source);
    else
      target =
        isAbsolute(source) || windowsPath ? source : resolve(cwd, source);
  } catch {
    return null;
  }
  return {
    id: createHash("sha256")
      .update(category + "\0" + target)
      .digest("hex")
      .slice(0, 32),
    category,
    origin,
    targetKind,
    target,
    seq,
    timestamp,
    title:
      typeof title === "string" && title.trim() && title.length <= 512
        ? title.trim()
        : targetKind === "file"
        ? basename(target.replaceAll("\\", "/"))
        : new URL(target).hostname,
  };
}

const savedMarker =
  /(?:\b(?:wrote|saved|generated|created|exported)\b|已?(?:写入|保存|生成|导出))/i;

function escapedPattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Recognize a reported local file, including the plain paths printed by plotting scripts. */
function plainReportedPath(line: string): string | null {
  let value = line.trim();
  const marker = savedMarker.exec(value);
  if (
    marker &&
    !isAbsolute(value) &&
    !win32.isAbsolute(value) &&
    !value.startsWith("file:")
  ) {
    value = value
      .slice(marker.index + marker[0].length)
      .trim()
      .replace(/^(?:to\b\s*|[:：]\s*)/i, "");
  }
  const quoted = /^(["'])(.+)\1$/.exec(value);
  if (quoted) value = quoted[2]!;
  const absolute =
    isAbsolute(value) || win32.isAbsolute(value) || value.startsWith("file:");
  const relative = /^(?:\.{1,2}[\\/])?[^\s<>:"'|?*]+$/.test(value);
  if ((!absolute && !relative) || !mediaKind(value) || /^https?:/i.test(value))
    return null;
  return value;
}

/**
 * A printed path alone is not write evidence (for example ls or a script reading an image).
 * Confirm it is passed to a file-writing API directly or through a literal path assignment.
 */
function commandWritesPath(command: string, path: string): boolean {
  const source = command.replace(/\\+(?=["'])/g, "");
  const literal = `(?:[rR])?["']${escapedPattern(path)}["']`;
  const writer = String.raw`\b(?:savefig|imwrite|write_image|to_csv|to_excel|to_parquet|to_json|save|savez(?:_compressed)?)\s*\(\s*(?:(?:fname|filename|path|file|fp|file_path|path_or_buf)\s*=\s*)?`;
  if (new RegExp(writer + literal).test(source)) return true;
  if (
    new RegExp(
      String.raw`\bPath\s*\(\s*` +
        literal +
        String.raw`\s*\)\s*\.write_(?:text|bytes)\s*\(`
    ).test(source)
  )
    return true;
  if (
    new RegExp(
      String.raw`\bopen\s*\(\s*` +
        literal +
        String.raw`\s*,\s*(?:mode\s*=\s*)?["'][wax][^"']*["']`
    ).test(source)
  )
    return true;
  const assignments = new RegExp(
    String.raw`\b([A-Za-z_]\w*)\s*=\s*(?:Path\s*\(\s*)?` + literal,
    "g"
  );
  for (const match of source.matchAll(assignments)) {
    if (
      new RegExp(writer + escapedPattern(match[1]!) + String.raw`\b`).test(
        source
      )
    )
      return true;
  }
  return false;
}

export function extractMaterials(
  cwd: string,
  entry: TimelineEntry
): Material[] {
  const item = object(entry.item);
  const rows: Material[] = [];
  const add = (
    raw: unknown,
    category: Category,
    origin: Material["origin"],
    title?: unknown
  ) => {
    const result = makeMaterial(
      cwd,
      raw,
      category,
      origin,
      entry.seqStart,
      entry.timestamp,
      title
    );
    if (result) rows.push(result);
  };
  if (item.type === "user_message" || item.type === "assistant_message") {
    const origin = item.type === "user_message" ? "user" : "reference";
    for (const image of Array.isArray(item.images) ? item.images : []) {
      const fields = object(image);
      add(fields.path, "source", "user", fields.fileName);
    }
    const message = typeof item.text === "string" ? item.text : "";
    for (const ref of extractMedia(message))
      add(ref.source, "source", origin, ref.label);
    // The media parser deliberately omits web pages. Include explicit hyperlinks as references.
    for (const match of message.matchAll(/https?:\/\/[^\s<>"'`\[\]()]+/gi)) {
      add(match[0].replace(/[.,;:!?，。；：！？]+$/, ""), "source", origin);
    }
  } else if (item.type === "tool_call" && item.status === "completed") {
    const detail = object(item.detail);
    if (detail.type === "write" || detail.type === "edit")
      add(detail.filePath, "output", "write");
    if (detail.type === "read") add(detail.filePath, "source", "read");
    if (detail.type === "fetch") add(detail.url, "source", "search");
    if (detail.type === "search") {
      for (const path of Array.isArray(detail.filePaths)
        ? detail.filePaths
        : [])
        add(path, "source", "search");
      for (const result of Array.isArray(detail.webResults)
        ? detail.webResults
        : []) {
        const fields = object(result);
        add(fields.url, "source", "search", fields.title);
      }
    }
    if (detail.type === "shell" && typeof detail.output === "string") {
      const shellCwd =
        typeof detail.cwd === "string" && isAbsolute(detail.cwd)
          ? detail.cwd
          : cwd;
      const command = typeof detail.command === "string" ? detail.command : "";
      const succeeded =
        typeof detail.exitCode !== "number" || detail.exitCode === 0;
      for (const line of detail.output.split("\n")) {
        const refs = extractMedia(line);
        for (const ref of refs) {
          const source = makeMaterial(
            shellCwd,
            ref.source,
            "source",
            "reference",
            entry.seqStart,
            entry.timestamp,
            ref.label
          );
          if (source) rows.push(source);
        }
        if (!succeeded) continue;
        const plain = plainReportedPath(line);
        const candidates = [
          ...refs.map((ref) => ({ source: ref.source, title: ref.label })),
          ...(plain ? [{ source: plain, title: undefined }] : []),
        ];
        for (const candidate of candidates) {
          if (/^https?:/i.test(candidate.source)) continue;
          if (
            !savedMarker.test(line) &&
            !commandWritesPath(command, candidate.source)
          )
            continue;
          const output = makeMaterial(
            shellCwd,
            candidate.source,
            "output",
            "write",
            entry.seqStart,
            entry.timestamp,
            candidate.title
          );
          if (output) rows.push(output);
        }
      }
    }
  }
  return rows;
}

export function mergeMaterials(
  index: Map<string, Material>,
  entries: readonly Material[]
) {
  const priority = {
    user: 3,
    read: 2,
    search: 1,
    reference: 0,
    write: 0,
    manual: 4,
    asset: 4,
    diagram: 0,
  };
  for (const entry of entries) {
    const previous = index.get(entry.id);
    if (previous) {
      if (priority[previous.origin] > priority[entry.origin]) continue;
      if (
        priority[previous.origin] === priority[entry.origin] &&
        previous.seq != null &&
        entry.seq != null &&
        previous.seq > entry.seq
      )
        continue;
    }
    index.set(entry.id, {
      ...entry,
      snapshot:
        entry.snapshot ??
        (entry.seq === previous?.seq ? previous.snapshot : undefined),
    });
  }
}
