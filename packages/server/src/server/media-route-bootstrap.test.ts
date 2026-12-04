import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterEach, describe, expect, test } from "vitest";

import { createTestPaseoDaemon, type TestPaseoDaemon } from "./test-utils/paseo-daemon.js";

interface MediaAnswer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function requestMedia(port: number, token: string | null, range?: string): Promise<MediaAnswer> {
  const search = token === null ? "" : `?token=${encodeURIComponent(token)}`;
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: "127.0.0.1",
        port,
        path: `/api/files/media${search}`,
        headers: range ? { range } : {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
  });
}

/**
 * The file pane plays a clip by pointing a media element at this route, and a media
 * element cannot send the daemon's bearer token. These tests hold the route to its
 * mount point above that auth: a missing path here is a still image instead of a video.
 */
describe("daemon media route", () => {
  let daemon: TestPaseoDaemon | null = null;
  let workspaceRoot: string | null = null;

  afterEach(async () => {
    await daemon?.close();
    daemon = null;
    if (workspaceRoot !== null) {
      await rm(workspaceRoot, { recursive: true, force: true });
      workspaceRoot = null;
    }
  });

  async function startDaemonWithClip(): Promise<{ port: number; token: string }> {
    workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "paseo-media-route-"));
    await mkdir(workspaceRoot, { recursive: true });
    const clip = Buffer.alloc(2048, 7);
    await writeFile(path.join(workspaceRoot, "clip.mp4"), clip);

    daemon = await createTestPaseoDaemon({ listenPort: 0 });
    const client = new DaemonClient({
      url: `ws://127.0.0.1:${daemon.port}/ws`,
      clientId: "cid_media_route_test",
      reconnect: { enabled: false },
    });
    await client.connect();
    try {
      const payload = await client.requestMediaToken(workspaceRoot, "clip.mp4");
      if (!payload.token) throw new Error(`No media token: ${payload.error ?? "unknown"}`);
      return { port: daemon.port, token: payload.token };
    } finally {
      await client.close();
    }
  }

  test("answers a media element's token without the daemon password", async () => {
    const { port, token } = await startDaemonWithClip();

    const answer = await requestMedia(port, token, "bytes=0-99");

    expect(answer.status).toBe(206);
    expect(answer.headers["content-type"]).toBe("video/mp4");
    expect(answer.headers["content-range"]).toBe("bytes 0-99/2048");
    expect(answer.body).toHaveLength(100);
  });

  test("is mounted where a missing route would answer 401", async () => {
    const { port } = await startDaemonWithClip();

    const answer = await requestMedia(port, null);

    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body.toString("utf8"))).toEqual({ error: "Missing media token" });
  });

  test("refuses a token this daemon never issued", async () => {
    const { port } = await startDaemonWithClip();

    const answer = await requestMedia(port, "not-a-token");

    expect(answer.status).toBe(403);
  });

  test("exposes the range headers a seeking media element reads", async () => {
    const { port, token } = await startDaemonWithClip();

    const answer = await requestMedia(port, token, "bytes=1000-");

    expect(answer.status).toBe(206);
    expect(answer.headers["accept-ranges"]).toBe("bytes");
  });
});
