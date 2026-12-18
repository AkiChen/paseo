import type { ComposerInputSnapshot } from "./input";

const INDENT = "    ";
const LIST = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

function lineStart(text: string, offset: number): number {
  return offset === 0 ? 0 : text.lastIndexOf("\n", offset - 1) + 1;
}

function lineEnd(text: string, offset: number): number {
  const end = text.indexOf("\n", offset);
  return end < 0 ? text.length : end;
}

function leadingWhitespace(line: string): string {
  return /^[ \t]*/.exec(line)![0];
}

function inCodeFence(text: string, start: number): boolean {
  let fence: string | null = null;
  for (const line of text.slice(0, start).split("\n")) {
    const match = FENCE.exec(line);
    if (!match) continue;
    if (!fence) fence = match[1];
    else if (match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) {
      fence = null;
    }
  }
  return fence !== null;
}

function nextListMarker(marker: string): string {
  if (!/^\d/.test(marker)) return marker;
  return String(Number(marker.slice(0, -1)) + 1) + marker.slice(-1);
}

function renumberFollowingSiblings(suffix: string, indent: string, marker: string): string {
  if (!/^\d/.test(marker)) return suffix;
  let number = Number(marker.slice(0, -1));
  const delimiter = marker.slice(-1);
  const lines = suffix.split("\n");
  // The first line is the remainder of the current item. Later siblings belong to
  // the same list until a blank line or an unrelated block is encountered.
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) break;
    const match = LIST.exec(line);
    const whitespace = leadingWhitespace(line);
    if (whitespace.startsWith(indent) && whitespace.length > indent.length) continue;
    if (!match || match[1] !== indent || !/^\d/.test(match[2]) || !match[2].endsWith(delimiter)) {
      break;
    }
    number++;
    lines[index] = indent + number + delimiter + line.slice(indent.length + match[2].length);
  }
  return lines.join("\n");
}

export function resolveSmartNewline(input: ComposerInputSnapshot): ComposerInputSnapshot | null {
  const { text, selection } = input;
  const { start, end } = selection;
  const startOfLine = lineStart(text, start);
  const endOfLine = lineEnd(text, start);
  const line = text.slice(startOfLine, endOfLine);
  const before = text.slice(startOfLine, start);
  const indent = leadingWhitespace(before);
  // A selection across lines is replaced by the ordinary newline behavior.
  if (end > endOfLine) return null;

  const list = inCodeFence(text, startOfLine) ? null : LIST.exec(line);
  if (list && before.length >= list[0].length) {
    if (start === end && !line.slice(list[0].length).trim()) {
      const retainedIndent = list[1].slice(0, Math.max(0, list[1].length - INDENT.length));
      const caret = startOfLine + retainedIndent.length;
      return {
        text: text.slice(0, startOfLine) + retainedIndent + text.slice(endOfLine),
        selection: { start: caret, end: caret },
      };
    }
    const marker = nextListMarker(list[2]);
    const checkbox = list[4] ? "[ ] " : "";
    const inserted = "\n" + list[1] + marker + list[3] + checkbox;
    const caret = start + inserted.length;
    const suffix = renumberFollowingSiblings(text.slice(end), list[1], marker);
    return {
      text: text.slice(0, start) + inserted + suffix,
      selection: { start: caret, end: caret },
    };
  }

  if (!indent) return null;
  const inserted = "\n" + indent;
  const caret = start + inserted.length;
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    selection: { start: caret, end: caret },
  };
}

function outdentLength(line: string): number {
  if (line.startsWith("\t")) return 1;
  return Math.min(INDENT.length, /^ */.exec(line)![0].length);
}

function previousSiblingNumber(lines: string[], index: number, indent: string, delimiter: string) {
  for (let previous = index - 1; previous >= 0; previous--) {
    const line = lines[previous];
    if (!line.trim()) return null;
    const whitespace = leadingWhitespace(line);
    if (whitespace.startsWith(indent) && whitespace.length > indent.length) continue;
    const match = LIST.exec(line);
    if (match?.[1] === indent && /^\d/.test(match[2]) && match[2].endsWith(delimiter)) {
      return Number(match[2].slice(0, -1));
    }
    return null;
  }
  return null;
}

function offsetAfterReplacement(
  offset: number,
  start: number,
  oldLength: number,
  newLength: number,
) {
  if (offset <= start) return offset;
  if (offset < start + oldLength) return start + Math.min(offset - start, newLength);
  return offset + newLength - oldLength;
}

function renumberIndentedRows(
  input: ComposerInputSnapshot,
  firstOffset: number,
  originalLines: string[],
): ComposerInputSnapshot {
  if (
    inCodeFence(input.text, firstOffset) ||
    originalLines.some((line) => FENCE.test(line)) ||
    !originalLines.some((line) => /^\s*\d{1,9}[.)][ \t]/.test(line))
  ) {
    return input;
  }

  const lines = input.text.split("\n");
  const first = input.text.slice(0, firstOffset).split("\n").length - 1;
  const last = first + originalLines.length - 1;
  let offset = firstOffset;
  let { start, end } = input.selection;

  for (let index = first; index < lines.length; index++) {
    const line = lines[index];
    const match = LIST.exec(line);
    if (!match && index > last) break;
    if (match && /^\d/.test(match[2])) {
      const indent = match[1];
      const marker = match[2];
      const delimiter = marker.slice(-1);
      const moved = index <= last && indent !== leadingWhitespace(originalLines[index - first]);
      const previous = previousSiblingNumber(lines, index, indent, delimiter);
      if (moved || previous !== null) {
        const nextMarker = String((previous ?? 0) + 1) + delimiter;
        if (marker !== nextMarker) {
          lines[index] = indent + nextMarker + line.slice(indent.length + marker.length);
          const markerStart = offset + indent.length;
          start = offsetAfterReplacement(start, markerStart, marker.length, nextMarker.length);
          end = offsetAfterReplacement(end, markerStart, marker.length, nextMarker.length);
        }
      }
    }
    offset += lines[index].length + 1;
  }

  return { text: lines.join("\n"), selection: { start, end } };
}

export function resolveSmartIndent(
  input: ComposerInputSnapshot,
  outdent: boolean,
): ComposerInputSnapshot | null {
  const { text, selection } = input;
  const { start, end } = selection;
  // Keep keyboard navigation available when a composer is empty, and when no
  // indentation can be removed by Shift+Tab.
  if (!text) return null;
  const first = lineStart(text, start);
  const lastOffset = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const last = lineEnd(text, lastOffset);
  const lines = text.slice(first, last).split("\n");
  let offset = first;
  let startDelta = 0;
  let endDelta = 0;
  const edited = lines.map((line) => {
    const removed = outdent ? outdentLength(line) : 0;
    const inserted = outdent ? "" : INDENT;
    // A selection that ends exactly before the next line must not indent it.
    if (offset <= start) {
      startDelta += inserted.length - Math.min(removed, start - offset);
    }
    if (offset <= end) {
      endDelta += inserted.length - Math.min(removed, end - offset);
    }
    offset += line.length + 1;
    return inserted + line.slice(removed);
  });
  const next = text.slice(0, first) + edited.join("\n") + text.slice(last);
  if (text === next) return null;
  return renumberIndentedRows(
    { text: next, selection: { start: start + startDelta, end: end + endDelta } },
    first,
    lines,
  );
}
