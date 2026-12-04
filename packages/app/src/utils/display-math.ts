/**
 * Rewrites LaTeX display math into a fenced `math` block the fence renderer
 * draws with KaTeX.
 *
 * Agents write display math the way LaTeX does — `\[ ... \]` or `$$ ... $$`,
 * often across several lines. Markdown has no math rule, so `\[` is just an
 * escaped bracket and the formula reaches the transcript as literal source.
 * Fenced blocks already have a first-class renderer, so the least invasive fix
 * is to hand the formula to that path instead of teaching the parser a new
 * inline node.
 *
 * Only a delimiter at the start of a line is treated as display math; that is
 * the convention the agents follow, and it keeps `$5` in prose untouched.
 * Fenced code is skipped so a formula shown as source stays source, and an
 * unclosed delimiter is left alone: while a reply streams, the closing line
 * arrives after the opening one.
 *
 * `dollars: false` leaves `$$ ... $$` to a parser that recognizes it natively.
 * The web engine does, and it keeps the formula inside the list item or quote
 * it was written in, which a fence cannot. `\[ ... \]` has no engine rule, so
 * that delimiter is rewritten everywhere.
 */

const CODE_FENCE = /^\s{0,3}(```|~~~)/;

const MATH_FENCE = "math";

export interface DisplayMathOptions {
  /** Rewrite `$$ ... $$` too. On by default; only a dollar-aware engine passes `false`. */
  dollars?: boolean;
}

interface Formula {
  /** The source between the delimiters, joined across lines. */
  tex: string;
  /** Anything after the closing delimiter on its own line. */
  trailing: string;
  /** Index of the line the closing delimiter sits on. */
  endLine: number;
}

export function normalizeDisplayMath(
  markdown: string,
  { dollars = true }: DisplayMathOptions = {},
): string {
  if (!markdown.includes("\\[") && !(dollars && markdown.includes("$$"))) {
    return markdown;
  }

  const lines = markdown.split("\n");
  const output: string[] = [];
  let codeFence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    const match = line.match(CODE_FENCE);
    if (match) {
      if (codeFence === null) {
        codeFence = match[1];
      } else if (line.trimStart().startsWith(codeFence)) {
        codeFence = null;
      }
      output.push(line);
      continue;
    }

    const delimiter = codeFence === null ? openDelimiter(line, dollars) : null;
    const closingDelimiter = delimiter === "$$" ? "$$" : "\\]";
    const formula =
      delimiter === null
        ? null
        : readFormula(
            lines,
            index,
            line.slice(line.indexOf(delimiter) + delimiter.length),
            closingDelimiter,
          );
    if (formula === null || formula.tex === "") {
      output.push(line);
      continue;
    }

    output.push("", fenceFor(formula.tex, MATH_FENCE), "");
    if (formula.trailing) output.push(formula.trailing);
    index = formula.endLine;
  }

  return output.join("\n").replace(/^\n+/, "").replace(/\n+$/, "");
}

/** The display-math delimiter a line opens with, or null when it opens with none. */
function openDelimiter(line: string, dollars: boolean): string | null {
  const trimmed = line.trimStart();
  // A fence may be indented three spaces inside a list; deeper indentation is a code block.
  if (line.length - trimmed.length > 3) return null;
  if (trimmed.startsWith("\\[")) return "\\[";
  return dollars && trimmed.startsWith("$$") ? "$$" : null;
}

/** The formula a delimiter opens, or null while the closing delimiter has not arrived. */
function readFormula(
  lines: string[],
  openingLine: number,
  afterOpening: string,
  closingDelimiter: string,
): Formula | null {
  const inlineClose = afterOpening.indexOf(closingDelimiter);
  if (inlineClose >= 0) {
    return {
      tex: afterOpening.slice(0, inlineClose).trim(),
      trailing: afterOpening.slice(inlineClose + closingDelimiter.length).trim(),
      endLine: openingLine,
    };
  }

  const texLines: string[] = [];
  for (let next = openingLine + 1; next < lines.length; next += 1) {
    const close = lines[next].indexOf(closingDelimiter);
    if (close < 0) {
      texLines.push(lines[next]);
      continue;
    }
    return {
      tex: [afterOpening, ...texLines, lines[next].slice(0, close)].join("\n").trim(),
      trailing: lines[next].slice(close + closingDelimiter.length).trim(),
      endLine: next,
    };
  }
  return null;
}

function fenceFor(tex: string, language: string): string {
  // A fence long enough to survive backticks in the formula itself.
  const longestRun = Math.max(0, ...(tex.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}${language}\n${tex}\n${fence}`;
}
