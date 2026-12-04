// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { HostProfile } from "@/types/host-connection";

const daemons = vi.hoisted(() => ({ hosts: [] as HostProfile[] }));
vi.mock("@/runtime/host-runtime", () => ({ useHosts: () => daemons.hosts }));

const { FileMediaPreview } = await import("./media-preview.web");

function hostWith(endpoint: string): HostProfile {
  return {
    serverId: "srv_media",
    label: "host",
    password: "",
    preferredConnectionId: `direct:${endpoint}`,
    connections: [{ id: `direct:${endpoint}`, type: "directTcp", endpoint }],
  } as HostProfile;
}

type FakeClient = DaemonClient & {
  tokenCalls: number;
  readCalls: number;
};

function fakeClient(options: { token: string | null }): FakeClient {
  const client = {
    tokenCalls: 0,
    readCalls: 0,
    async requestMediaToken() {
      client.tokenCalls += 1;
      return {
        token: options.token,
        error: options.token === null ? "no route" : null,
        cwd: "/root",
        path: "clip.mp4",
        fileName: "clip.mp4",
        mimeType: "video/mp4",
        size: 2048,
      };
    },
    async readFile() {
      client.readCalls += 1;
      return {
        kind: "binary" as const,
        bytes: new Uint8Array([0, 1, 2, 3]),
        mime: "video/mp4",
      };
    },
  };
  return client as unknown as FakeClient;
}

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  daemons.hosts = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  URL.createObjectURL = () => "blob:clip";
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function renderPreview(client: FakeClient) {
  await act(async () => {
    root.render(
      <FileMediaPreview serverId="srv_media" cwd="/root" path="clip.mp4" client={client} />,
    );
    await Promise.resolve();
  });
  await expect
    .poll(() => host.querySelector("video, audio, [data-testid='media-preview-error']"))
    .not.toBeNull();
}

function element(): HTMLVideoElement | HTMLAudioElement {
  const media = host.querySelector("video, audio");
  if (media === null) throw new Error(`No media element: ${host.textContent ?? ""}`);
  return media as HTMLVideoElement | HTMLAudioElement;
}

describe("FileMediaPreview transports", () => {
  it("streams from a daemon on this machine over its HTTP origin", async () => {
    daemons.hosts = [hostWith("127.0.0.1:6767")];
    const client = fakeClient({ token: "media-token" });

    await renderPreview(client);

    expect(client.tokenCalls).toBe(1);
    expect(client.readCalls).toBe(0);
    expect(element().getAttribute("src")).toContain("/api/files/media?token=media-token");
  });

  it("reads over the socket for a daemon another machine hosts", async () => {
    daemons.hosts = [hostWith("10.1.128.18:6767")];
    const client = fakeClient({ token: "media-token" });

    await renderPreview(client);

    // The media route only answers loopback peers, so this daemon's origin would refuse it.
    expect(client.tokenCalls).toBe(0);
    expect(client.readCalls).toBe(1);
    expect(element().getAttribute("src")).toBe("blob:clip");
  });

  it("falls back to the socket when the element cannot play an HTTP source", async () => {
    daemons.hosts = [hostWith("127.0.0.1:6767")];
    const client = fakeClient({ token: "media-token" });

    await renderPreview(client);
    expect(client.readCalls).toBe(0);

    await act(async () => {
      element().dispatchEvent(new Event("error", { bubbles: false }));
      await Promise.resolve();
    });

    await expect.poll(() => client.readCalls).toBe(1);
    expect(element().getAttribute("src")).toBe("blob:clip");
  });

  it("reports the failure when the socket cannot read the file either", async () => {
    daemons.hosts = [hostWith("127.0.0.1:6767")];
    const client = fakeClient({ token: "media-token" });
    client.readFile = async () => {
      throw new Error("read refused");
    };

    await renderPreview(client);
    await act(async () => {
      element().dispatchEvent(new Event("error", { bubbles: false }));
      await Promise.resolve();
    });

    await expect
      .poll(() => host.querySelector("[data-testid='media-preview-error']")?.textContent)
      .toContain("read refused");
  });
});
