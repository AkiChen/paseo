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
import { prepareDashboardHtml } from "./bridge";

type DashboardProps = {
  theme: PluginWorkspacePanelProps["theme"];
};

function Dashboard({ theme }: DashboardProps) {
  const open = useRpc(openDashboard);
  const request = useRpc(dashboardRequest);
  const save = useRpc(setStorage);
  const resolveConsole = useRpc(consoleLink);
  const frame = useRef<HtmlFrameHandle>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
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
    void open({}).then(
      (result) => {
        if (current) setHtml(prepareDashboardHtml(result.html, result.storage));
      },
      (failure) => {
        if (current) setError(String(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [open, revision]);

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
        const result = await request(requestInput.parse(data));
        // HtmlFrame limits individual messages to 4 MB; transport the response in bounded chunks.
        const size = 200_000;
        for (let offset = 0; offset < Math.max(1, result.body.length); offset += size) {
          send({
            chunk: result.body.slice(offset, offset + size),
            done: offset + size >= result.body.length,
            status: result.status,
            contentType: result.contentType,
          });
        }
      } catch (failure) {
        send({ error: String(failure) });
      }
    },
    [request, save, resolveConsole],
  );

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {error && (
        <View style={{ padding: 12, gap: 8 }}>
          <Text style={{ color: theme.colors.foreground }}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重新加载网页"
            onPress={() => setRevision((value) => value + 1)}
            style={{ alignSelf: "flex-start", paddingVertical: 8 }}
          >
            <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>重新加载</Text>
          </Pressable>
        </View>
      )}
      {!html && !error && <ActivityIndicator style={{ flex: 1 }} />}
      {html && HtmlFrame && (
        <HtmlFrame
          key={revision}
          ref={frame}
          html={html}
          fill
          onMessage={onMessage}
          onError={(event) => {
            if (event.type === "load" || event.type === "script") setError(event.message);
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

export function DashboardPanel({ theme }: PluginWorkspacePanelProps) {
  return <Dashboard theme={theme} />;
}

export function DashboardScreen({ theme }: PluginScreenProps) {
  return <Dashboard theme={theme} />;
}
