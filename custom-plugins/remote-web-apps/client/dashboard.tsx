import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import {
  openExternalUrl,
  useRpc,
  type PluginScreenProps,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import {
  consoleLink,
  dashboardRequest,
  openDashboard,
  requestInput,
  setStorage,
  storageInput,
} from "../shared/contracts";
import { dashboardAppearance, prepareDashboardHtml } from "./bridge";
import { dashboardCacheForHost, type CachedResult } from "./dashboard-cache";

type DashboardProps = {
  theme: PluginWorkspacePanelProps["theme"];
  hostId: string;
};

function Dashboard({ theme, hostId }: DashboardProps) {
  const cache = dashboardCacheForHost(hostId);
  const appearance = dashboardAppearance(theme.colors.surface0);
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
  const open = useRpc(openDashboard);
  const request = useRpc(dashboardRequest);
  const save = useRpc(setStorage);
  const resolveConsole = useRpc(consoleLink);
  const frame = useRef<HtmlFrameHandle>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const retried = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setHtml(null);
    setError(null);
    setReady(false);
    void open({})
      .then((result) => {
        if (current) {
          setHtml(prepareDashboardHtml(result.html, result.storage, appearanceRef.current));
        }
      })
      .catch((failure) => {
        if (current) setError(String(failure));
      });
    return () => {
      current = false;
    };
  }, [open, revision]);

  const reload = useCallback(() => {
    setReady(false);
    setHtml(null);
    setError(null);
    setRevision((value) => value + 1);
  }, []);

  const recover = useCallback(
    (message: string) => {
      if (!retried.current) {
        retried.current = true;
        reload();
      } else {
        setError(message);
      }
    },
    [reload],
  );

  useEffect(() => {
    if (ready || error) return;
    const timer = setTimeout(() => recover("网页加载超时，请重新加载。"), 20_000);
    return () => clearTimeout(timer);
  }, [ready, error, revision, recover]);

  useEffect(() => {
    if (html && appearance) frame.current?.postMessage({ channel: "dashboard-theme", appearance });
  }, [html, appearance]);

  const onMessage = useCallback(
    async (message: unknown) => {
      if (!message || typeof message !== "object") return;
      const data = message as Record<string, unknown>;
      if (data.channel === "dashboard-console" && typeof data.jobId === "string") {
        try {
          const { url } = await resolveConsole({ jobId: data.jobId });
          await openExternalUrl(url);
        } catch (failure) {
          if (mounted.current) setError(String(failure));
        }
        return;
      }
      if (data.channel === "dashboard-storage") {
        const input = storageInput.safeParse(data);
        if (input.success)
          try {
            await save(input.data);
          } catch (failure) {
            if (mounted.current) setError(String(failure));
          }
        return;
      }
      if (data.channel !== "dashboard-request" || typeof data.id !== "string") return;
      const destination = frame.current;
      const send = (response: object) => {
        if (mounted.current && frame.current === destination)
          destination?.postMessage({ channel: "dashboard-response", id: data.id, ...response });
      };
      try {
        const input = requestInput.parse(data);
        const cached = data.warm === true ? cache.get(input) : undefined;
        let result: CachedResult;
        if (cached) {
          result = cached;
        } else {
          const started = cache.start();
          result = await request(input);
          cache.record(input, result, started);
        }
        // HtmlFrame limits individual messages to 4 MB; transport the response in bounded chunks.
        const size = 200_000;
        for (let offset = 0; offset < Math.max(1, result.body.length); offset += size) {
          send({
            chunk: result.body.slice(offset, offset + size),
            done: offset + size >= result.body.length,
            status: result.status,
            contentType: result.contentType,
            cachedAt: cached?.cachedAt,
          });
        }
      } catch (failure) {
        send({ error: String(failure) });
      }
    },
    [request, save, resolveConsole, cache],
  );

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {error && (
        <View style={{ padding: 12, gap: 8 }}>
          <Text style={{ color: theme.colors.foreground }}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重新加载网页"
            onPress={() => {
              retried.current = false;
              reload();
            }}
            style={{ alignSelf: "flex-start", paddingVertical: 8 }}
          >
            <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>重新加载</Text>
          </Pressable>
        </View>
      )}
      {!ready && !error && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12 }}>
          <ActivityIndicator />
          <Text style={{ color: theme.colors.foregroundMuted }}>正在加载训练指标…</Text>
        </View>
      )}
      {html && HtmlFrame && (
        <HtmlFrame
          key={revision}
          ref={frame}
          html={html}
          fill
          onMessage={onMessage}
          onLoad={() => setReady(true)}
          onError={(event) => {
            if (event.type === "load" || event.type === "navigation") {
              recover(event.message);
            } else if (event.type === "script" || event.type === "message") {
              setError(event.message);
            }
          }}
          testID="remote-web-apps-dashboard"
        />
      )}
      {!HtmlFrame && (
        <Text style={{ padding: 12, color: theme.colors.foreground }}>
          当前客户端版本不支持网页嵌入。
        </Text>
      )}
    </View>
  );
}

export function DashboardPanel({ theme, host }: PluginWorkspacePanelProps) {
  return <Dashboard key={host.id} theme={theme} hostId={host.id} />;
}

export function DashboardScreen({ theme, host }: PluginScreenProps) {
  return <Dashboard key={host.id} theme={theme} hostId={host.id} />;
}
