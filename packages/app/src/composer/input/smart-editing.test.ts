import { describe, expect, it } from "vitest";
import { resolveSmartIndent, resolveSmartNewline } from "./smart-editing";

function at(text: string, start = text.length, end = start) {
  return { text, selection: { start, end } };
}

describe("smart composer editing", () => {
  it("continues bullets and nested numbered lists", () => {
    expect(resolveSmartNewline(at("- item"))).toEqual(at("- item\n- "));
    expect(resolveSmartNewline(at("    4. child"))).toEqual(at("    4. child\n    5. "));
    expect(resolveSmartNewline(at("9) item"))).toEqual(at("9) item\n10) "));
    expect(resolveSmartNewline(at("- [x] done"))).toEqual(at("- [x] done\n- [ ] "));
  });

  it("exits an empty list item, preserving the surrounding text", () => {
    expect(resolveSmartNewline(at("1. first\n2. "))).toEqual(at("1. first\n"));
    expect(resolveSmartNewline(at("    - "))).toEqual(at(""));
    expect(resolveSmartNewline(at("1. first\n2. \n3. last", 12))).toEqual(
      at("1. first\n\n3. last", 9),
    );
  });

  it("renumbers following siblings without changing a nested list or another paragraph", () => {
    const text = "1. first\n2. second\n    1. child\n3. third\n\n8. other";
    const next = "1. first\n2. \n3. second\n    1. child\n4. third\n\n8. other";
    expect(resolveSmartNewline(at(text, 8))).toEqual(at(next, 12));
  });

  it("copies code indentation without interpreting code as a list", () => {
    const code = "```python\n    1. example";
    expect(resolveSmartNewline(at(code))).toEqual(at(code + "\n    "));
    expect(resolveSmartNewline(at("    run()"))).toEqual(at("    run()\n    "));
    expect(resolveSmartNewline(at("plain text"))).toBeNull();
    expect(resolveSmartNewline(at("- first\nsecond", 3, 11))).toBeNull();
  });

  it("indents and outdents the current line and preserves the caret", () => {
    expect(resolveSmartIndent(at("abc", 1), false)).toEqual(at("    abc", 5));
    expect(resolveSmartIndent(at("    abc", 5), true)).toEqual(at("abc", 1));
    expect(resolveSmartIndent(at("\t  abc", 2), true)).toEqual(at("  abc", 1));
    expect(resolveSmartIndent(at("abc", 1), true)).toBeNull();
    expect(resolveSmartIndent(at(""), false)).toBeNull();
  });

  it("renumbers moved ordered items at their new nesting level", () => {
    const text = "1. first\n2. second\n3. third";
    const nested = "1. first\n    1. second\n2. third";
    const edited = resolveSmartIndent(at(text, 12), false);
    expect(edited).toEqual(at(nested, 16));
    expect(resolveSmartIndent(edited!, true)).toEqual(at(text, 12));
  });

  it("preserves numbered code when indenting a selected fenced block", () => {
    const code = "```text\n8. literal\n```";
    const result = resolveSmartIndent(at(code, 0, code.length), false);
    expect(result?.text).toBe("    ```text\n    8. literal\n    ```");
  });

  it("indents selected lines without modifying the next unselected line", () => {
    const text = "alpha\nbeta\ngamma";
    const edited = "    alpha\n    beta\ngamma";
    const result = resolveSmartIndent(at(text, 0, 11), false);
    expect(result).toEqual(at(edited, 4, 19));
    expect(resolveSmartIndent(result!, true)).toEqual(at(text, 0, 11));
  });
});
