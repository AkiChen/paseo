import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type MouseEventHandler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setStringAsync } from "expo-clipboard";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { i18n } from "@/i18n/i18next";
import { WEB_CHAT_RENDERERS, WEB_RENDERERS } from "./renderers.web";

vi.mock("expo-clipboard", { spy: true });

const toast = { show: () => () => {}, copied: vi.fn(), error: vi.fn() };
const LINK_TEXT = "src/index.ts";

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function anchorPropsFor(url: string, onClick?: MouseEventHandler<HTMLAnchorElement>) {
  return { href: url, onClick };
}

function renderAnchor(
  link: { url: string; sourceType?: "markdown" | "text" | "inline-code" },
  chat = false,
  onClick?: MouseEventHandler<HTMLAnchorElement>,
) {
  const Link = (chat ? WEB_CHAT_RENDERERS : WEB_RENDERERS).link;
  if (!Link) {
    throw new Error("Expected a web link renderer");
  }
  const anchorProps = anchorPropsFor(link.url, onClick);
  const client = new QueryClient();
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <ToastApiProvider api={toast}>
          <p>
            <Link link={link} anchorProps={anchorProps}>
              {LINK_TEXT}
            </Link>
          </p>
        </ToastApiProvider>
      </QueryClientProvider>,
    ),
  );
  const anchor = container.querySelector("a");
  if (!anchor) {
    throw new Error("Expected a rendered link");
  }
  return anchor;
}

it("marks a link it recognized from a path for selection copy", () => {
  const anchor = renderAnchor({ url: LINK_TEXT, sourceType: "text" });
  expect(anchor.getAttribute("href")).toBe(LINK_TEXT);
  expect(anchor.getAttribute("data-paseo-markdown-recognized-link")).toBe("true");
});

it("leaves an authored link wrapped", () => {
  const anchor = renderAnchor({ url: "https://example.test/doc", sourceType: "markdown" });
  expect(anchor.hasAttribute("data-paseo-markdown-recognized-link")).toBe(false);
});

it("copies the decoded output directory from a separate button in chat", async () => {
  const url = "/mnt/data/cpfs/b5/outputs/training%20run";
  const open = vi.fn<MouseEventHandler<HTMLAnchorElement>>((event) => event.preventDefault());
  const anchor = renderAnchor({ url, sourceType: "markdown" }, true, open);
  const button = container.querySelector("p > button");
  if (!button) throw new Error("Expected a separate copy button");
  expect(button.getAttribute("aria-label")).toBe("Copy path");
  expect(button.getAttribute("data-paseo-markdown-ignore")).toBe("true");
  expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);

  await userEvent.click(button);
  expect(setStringAsync).toHaveBeenCalledExactlyOnceWith("/mnt/data/cpfs/b5/outputs/training run");
  expect(toast.copied).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();

  await userEvent.click(anchor);
  expect(open).toHaveBeenCalledOnce();
});

it("omits the copy control for website links and for Markdown outside chat", () => {
  renderAnchor({ url: "https://example.test/doc", sourceType: "markdown" }, true);
  expect(container.querySelector("button")).toBeNull();

  renderAnchor({ url: "/mnt/data/outputs", sourceType: "markdown" });
  expect(container.querySelector("button")).toBeNull();
});
