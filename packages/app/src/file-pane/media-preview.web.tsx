import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { mediaKindOf, mediaMimeTypeOf } from "@getpaseo/protocol/media-types";
import type { HostProfile } from "@/types/host-connection";
import { isLoopbackEndpoint } from "@/hosts/connection-display";
import { resolveDaemonHttpTarget } from "@/utils/daemon-http-target";
import { useHosts } from "@/runtime/host-runtime";

interface WorkspaceMediaPreviewProps {
  serverId: string;
  cwd: string;
  path: string;
  client: DaemonClient | null;
}

type MediaPreviewState =
  | { status: "loading" }
  | { status: "ready"; url: string; kind: "video" | "audio" }
  | { status: "error"; message: string };

/**
 * Ceiling for in-memory playback on SSH/relay hosts. The WebSocket file
 * transfer has no streaming consumer on this side yet, so a larger file would
 * sit in the renderer's heap; failing loudly is better than stalling the app.
 */
const MAX_INLINE_MEDIA_BYTES = 128 * 1024 * 1024;

/** What the player can say about a failure: the daemon's own words when it has them. */
function describeMediaFailure(error: unknown, generic: string): string {
  const message = error instanceof Error ? error.message.trim() : String(error).trim();
  return message === "" || message === "[object Object]" ? generic : `${generic} — ${message}`;
}

/**
 * Log an unplayable source where the desktop log can see it. A media element
 * reports failure as an opaque MediaError — no status, no body — so the transport,
 * the source origin and the MediaError code are what make a report actionable.
 */
function logMediaFailure(input: {
  stage: string;
  serverId: string;
  path: string;
  transport: MediaTransport;
  url: string | null;
  element: HTMLMediaElement | null;
  daemon?: HostProfile;
  client: DaemonClient | null;
}) {
  const error = input.element?.error ?? null;
  let source: string | null = null;
  try {
    source = input.url === null ? null : new URL(input.url).origin + " (token redacted)";
  } catch {
    source = input.url;
  }
  console.error("[media-preview] video/audio did not play", {
    stage: input.stage,
    file: input.path,
    transport: input.transport,
    source,
    mediaError: error === null ? null : { code: error.code, message: error.message },
    readyState: input.element?.readyState ?? null,
    networkState: input.element?.networkState ?? null,
    daemon: input.daemon === undefined ? null : describeDaemon(input.daemon),
    client: input.client === null ? null : describeClient(input.client),
  });
}

/** The facts that decide whether a route opens natively or crosses the relay. */
function describeDaemon(daemon: HostProfile) {
  const relay = daemon.connections.find(
    (connection) => connection.type === "remoteSsh" || connection.type === "relay",
  );
  return {
    serverId: daemon.serverId,
    preferredConnectionId: daemon.preferredConnectionId,
    connections: daemon.connections.map((connection) => ({
      type: connection.type,
      ...("endpoint" in connection ? { endpoint: connection.endpoint } : {}),
      ...("relayEndpoint" in connection ? { relayEndpoint: connection.relayEndpoint } : {}),
    })),
    relay: relay
      ? { type: relay.type, endpoint: "endpoint" in relay ? relay.endpoint : undefined }
      : null,
    // A daemon on this machine opens the route natively; anything else leaves the
    // network choice to the connection that carried the WebSocket.
    sameMachine: daemon.connections.some(
      (connection) => connection.type === "directTcp" && isLoopbackEndpoint(connection.endpoint),
    ),
  };
}

function describeClient(client: DaemonClient) {
  try {
    return { connected: client.getConnectionState()?.status ?? null };
  } catch {
    return null;
  }
}

type MediaTransport = "http" | "socket";

/**
 * Plays a workspace video/audio file in a native media element.
 *
 * Two transports feed the element:
 * - a daemon on this machine has an HTTP origin, so the element streams from its
 *   `/api/files/media` route with a media token and range requests;
 * - any other host has no reachable origin on this machine — an SSH or relay
 *   transport has none at all, and a LAN or Tailscale daemon refuses a peer that
 *   is not loopback — so the bytes come over the authenticated WebSocket file
 *   transfer and play from a Blob URL.
 *
 * The Blob path holds the file in memory, which is fine for the short clips the
 * agents produce but is why the direct route exists as the preferred path. An
 * HTTP attempt that the element cannot play falls back to it once: a daemon older
 * than this route answers 404 to the request and would otherwise show nothing.
 */
export function FileMediaPreview({ serverId, cwd, path, client }: WorkspaceMediaPreviewProps) {
  const { t } = useTranslation();
  const daemons = useHosts();
  const daemonProfile = useMemo(
    () => daemons.find((daemon) => daemon.serverId === serverId),
    [daemons, serverId],
  );
  const httpTarget = useMemo(() => resolveDaemonHttpTarget(daemonProfile), [daemonProfile]);
  const [transport, setTransport] = useState<MediaTransport>("http");
  const [state, setState] = useState<MediaPreviewState>({ status: "loading" });
  const mountedRef = useRef(true);
  const objectUrlRef = useRef<string | null>(null);
  const mimeType = useMemo(() => mediaMimeTypeOf(path), [path]);
  const kind = useMemo(() => mediaKindOf(path), [path]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (objectUrlRef.current !== null) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const loadMedia = useCallback(async () => {
    if (!client || !mimeType || !kind) {
      setState({ status: "error", message: t("panels.file.noPreview") });
      return;
    }
    setState({ status: "loading" });
    const baseUrl = transport === "http" ? httpTarget.baseUrl : null;
    try {
      if (baseUrl !== null) {
        // The daemon may be older than this route (a connected host updates on its own
        // schedule), and its absence is the only failure another transport can fix.
        let payload: Awaited<ReturnType<DaemonClient["requestMediaToken"]>>;
        try {
          payload = await client.requestMediaToken(cwd, path);
        } catch {
          if (!mountedRef.current) return undefined;
          logMediaFailure({
            stage: "media-token",
            serverId,
            path,
            transport,
            url: null,
            element: null,
            daemon: daemonProfile,
            client,
          });
          setTransport("socket");
          setState({ status: "loading" });
          return undefined;
        }
        if (!mountedRef.current) {
          return;
        }
        if (!payload.token) {
          logMediaFailure({
            stage: "media-token-refused",
            serverId,
            path,
            transport,
            url: null,
            element: null,
            daemon: daemonProfile,
            client,
          });
          setState({
            status: "error",
            message: payload.error ?? t("panels.file.failedToLoadPreview"),
          });
          return;
        }
        const url = new URL("/api/files/media", baseUrl);
        url.searchParams.set("token", payload.token);
        if (httpTarget.authCredentials) {
          url.username = httpTarget.authCredentials.username;
          url.password = httpTarget.authCredentials.password;
        }
        setState({ status: "ready", url: url.toString(), kind });
        return;
      }

      // Every other host: the WebSocket transport is the only channel to the
      // daemon, so the file arrives as binary frames and plays from memory. It
      // seeks by re-reading, which is why the browser keeps the whole clip.
      const file = await client.readFile(cwd, path, undefined, MAX_INLINE_MEDIA_BYTES);
      if (!mountedRef.current) {
        return;
      }
      if (file.kind !== "binary") {
        setState({ status: "error", message: t("panels.file.noPreview") });
        return;
      }
      const blob = new Blob([file.bytes.slice().buffer], { type: file.mime || mimeType });
      if (objectUrlRef.current !== null) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      objectUrlRef.current = URL.createObjectURL(blob);
      setState({ status: "ready", url: objectUrlRef.current, kind });
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      logMediaFailure({
        stage: "read",
        serverId,
        path,
        transport,
        url: null,
        element: null,
        daemon: daemonProfile,
        client,
      });
      setState({
        status: "error",
        message: describeMediaFailure(error, t("panels.file.failedToLoadPreview")),
      });
    }
  }, [client, cwd, daemonProfile, httpTarget, kind, mimeType, path, serverId, t, transport]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const onError = useCallback(
    (event: { currentTarget?: EventTarget | null }) => {
      // The element reports a failed load for a status it does not like (an older
      // daemon has no media route) as well as for bytes it cannot decode. Retry over
      // the WebSocket once before declaring the file unplayable.
      const element = event.currentTarget instanceof HTMLMediaElement ? event.currentTarget : null;
      const url = state.status === "ready" ? state.url : null;
      logMediaFailure({
        stage: transport === "http" ? "element-http" : "element-socket",
        serverId,
        path,
        transport,
        url,
        element,
        daemon: daemonProfile,
        client,
      });
      if (transport === "http" && httpTarget.baseUrl !== null) {
        setState({ status: "loading" });
        setTransport("socket");
        return;
      }
      setState({ status: "error", message: t("panels.file.failedToLoadPreview") });
    },
    [client, daemonProfile, httpTarget.baseUrl, path, serverId, state, t, transport],
  );

  if (state.status === "loading") {
    return (
      <View style={styles.centerState} testID="media-preview-loading">
        <Text style={styles.mutedText}>{t("panels.file.loading")}</Text>
      </View>
    );
  }

  if (state.status === "error") {
    return (
      <View style={styles.centerState} testID="media-preview-error">
        <Text style={styles.errorText}>{state.message}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container} testID="media-file-preview">
      {state.kind === "video" ? (
        <video
          data-testid="media-video"
          src={state.url}
          controls
          playsInline
          preload="metadata"
          style={VIDEO_STYLE}
          onError={onError}
        />
      ) : (
        <audio
          data-testid="media-audio"
          src={state.url}
          controls
          preload="metadata"
          style={AUDIO_STYLE}
          onError={onError}
        />
      )}
    </View>
  );
}

const VIDEO_STYLE = {
  width: "100%",
  height: "100%",
  maxHeight: "100%",
  objectFit: "contain",
  backgroundColor: "black",
} as const;

const AUDIO_STYLE = {
  width: "100%",
  maxWidth: 560,
} as const;

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    minHeight: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface0,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[4],
  },
  mutedText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  errorText: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
}));
