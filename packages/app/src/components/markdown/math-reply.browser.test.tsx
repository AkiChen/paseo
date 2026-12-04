import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n/i18next";
import { MarkdownRenderer } from "./renderer";

// The reply shape that lost its formulas: inline `$…$` in Chinese prose, and a display `$$`
// block on its own line, with fullwidth punctuation around both.
const REPLY = [
  "两者换算关系：直接左乘底盘在 W_H 下的位姿（即 $T_{W_H \\leftarrow \\text{base}}$），实测：",
  "$$| T_{W_H \\leftarrow \\text{base}} \\cdot p_{\\text{V1 eef}} - 6.32 \\times 10^{-8}\\text{ m}$$",
  "说明二者对应同一个物理 Flange。",
].join("\n");

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  await i18n.changeLanguage("zh");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** The library parses through WASM asynchronously, so the first commit can be empty. */
async function render(markdown: string) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MarkdownRenderer text={markdown} />
      </QueryClientProvider>,
    ),
  );
  await expect
    .poll(() => container.textContent?.length ?? 0, { timeout: 10_000 })
    .toBeGreaterThan(0);
  return container;
}

function mathCount(host: HTMLElement) {
  return host.querySelectorAll("math").length;
}

describe("math in a chat reply", () => {
  it("draws inline `$…$` as MathML", async () => {
    const host = await render(REPLY);
    expect(host.textContent).not.toContain("$T_");
    // The formula stays inside the paragraph that carried it.
    const paragraph = host.querySelector("p");
    expect(paragraph?.querySelectorAll("math").length).toBeGreaterThan(0);
  });

  it("draws a display `$$` block as MathML and keeps its text", async () => {
    const host = await render(REPLY);
    expect(host.textContent).not.toContain("$$");
    expect(host.textContent).toContain("Flange");
  });

  it("draws a display block written inside a list item without breaking the list", async () => {
    const host = await render(["1. 换算关系：", "   $$a = b$$", "   后续说明"].join("\n"));
    expect(host.querySelectorAll("li").length).toBe(1);
    expect(mathCount(host)).toBeGreaterThan(0);
  });

  it("leaves prose dollars alone", async () => {
    const host = await render("价格 $5，成本 $8，共 $13");
    expect(host.textContent).toContain("价格 $5，成本 $8，共 $13");
    expect(mathCount(host)).toBe(0);
  });

  it("still fences `\\[ … \\]`, which the engine does not parse", async () => {
    const host = await render("\\[ F = m a \\]");
    expect(mathCount(host)).toBeGreaterThan(0);
    expect(host.textContent).not.toContain("\\[");
  });
});
