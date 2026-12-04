// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { HostProfile } from "@/types/host-connection";
import { resolveDaemonHttpTarget } from "./daemon-http-target";

function hostWith(endpoint: string, useTls = false): HostProfile {
  return {
    serverId: "srv_media",
    label: "host",
    password: "",
    preferredConnectionId: `direct:${endpoint}`,
    connections: [{ id: `direct:${endpoint}`, type: "directTcp", endpoint, useTls }],
  } as HostProfile;
}

describe("resolveDaemonHttpTarget", () => {
  it("answers on the origin of a loopback host", () => {
    expect(resolveDaemonHttpTarget(hostWith("127.0.0.1:6767")).baseUrl).toBe(
      "http://127.0.0.1:6767",
    );
    expect(resolveDaemonHttpTarget(hostWith("localhost:6767", true)).baseUrl).toBe(
      "https://localhost:6767",
    );
  });

  it("has no origin for a host whose TCP endpoint is not loopback", () => {
    // The media route only answers loopback peers, so a LAN or Tailscale endpoint cannot use it.
    for (const endpoint of ["10.1.128.18:6767", "192.168.1.4:6767", "dev.tail1234.ts.net:6767"]) {
      const target = resolveDaemonHttpTarget(hostWith(endpoint));
      expect(target.baseUrl, endpoint).toBeNull();
      expect(target.authCredentials, endpoint).toBeNull();
      expect(target.authHeader, endpoint).toBeNull();
    }
  });

  it("has no origin for an SSH or relay host", () => {
    const ssh: HostProfile = {
      serverId: "srv_ssh",
      label: "ssh host",
      password: "",
      preferredConnectionId: "ssh:host",
      connections: [
        {
          id: "ssh:host",
          type: "ssh",
          endpoint: "root@10.1.128.18:22",
        },
      ],
    } as unknown as HostProfile;
    expect(resolveDaemonHttpTarget(ssh).baseUrl).toBeNull();
  });

  it("carries the profile's credentials out of the origin", () => {
    const target = resolveDaemonHttpTarget(hostWith("user:secret@127.0.0.1:6767"));
    expect(target.baseUrl).toBe("http://127.0.0.1:6767");
    expect(target.authCredentials).toEqual({ username: "user", password: "secret" });
    expect(target.authHeader).toBe(`Basic ${btoa("user:secret")}`);
  });
});
