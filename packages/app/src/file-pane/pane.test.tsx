// @vitest-environment jsdom

import { act, render, type RenderResult } from "@testing-library/react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilePane } from "./pane";
import { useSessionStore } from "@/stores/session-store";
import type { WorkspaceFileLocation } from "@/workspace/file-open";

const SERVER_ID = "file-pane-media";
const WORKSPACE_ROOT = "C:/Users/test/repo";
const OUTSIDE_LOCATION: WorkspaceFileLocation = { path: "/root/outputs/model_gen.mp4" };

const mediaReads = vi.hoisted(() => [] as Array<{ cwd: string; path: string }>);

// The player is the boundary this test covers: what the pane asks it to read.
vi.mock("./media-preview", () => ({
  FileMediaPreview: (props: { cwd: string; path: string }) => {
    mediaReads.push({ cwd: props.cwd, path: props.path });
    return null;
  },
}));

let view: RenderResult | null = null;

function seedSession(): void {
  useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
  useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
    serverId: "srv_media",
    hostname: "test",
    version: "0.17.5",
    features: { workspaceMediaPreview: true },
  });
}

function renderMediaPane(location: WorkspaceFileLocation): void {
  act(() => {
    view = render(
      <FilePane
        serverId={SERVER_ID}
        workspaceId="workspace"
        workspaceRoot={WORKSPACE_ROOT}
        location={location}
        navigationRevision={0}
      />,
    );
  });
}

describe("FilePane media", () => {
  beforeEach(() => {
    mediaReads.length = 0;
  });

  afterEach(() => {
    act(() => {
      view?.unmount();
    });
    view = null;
    useSessionStore.getState().clearSession(SERVER_ID);
  });

  it("reads a video outside the workspace from its filesystem root", () => {
    seedSession();

    renderMediaPane(OUTSIDE_LOCATION);

    expect(mediaReads).toEqual([{ cwd: "/", path: "/root/outputs/model_gen.mp4" }]);
  });

  it("reads a Windows video outside the workspace from its drive root", () => {
    seedSession();

    const driveLocation: WorkspaceFileLocation = { path: "D:/renders/model_gen.mp4" };
    renderMediaPane(driveLocation);

    expect(mediaReads).toEqual([{ cwd: "D:/", path: "D:/renders/model_gen.mp4" }]);
  });

  it("reads a workspace video through the workspace root", () => {
    seedSession();

    const workspaceLocation: WorkspaceFileLocation = { path: "runs/7/clip.mp4" };
    renderMediaPane(workspaceLocation);

    expect(mediaReads).toEqual([{ cwd: WORKSPACE_ROOT, path: "runs/7/clip.mp4" }]);
  });
});
