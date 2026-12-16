import { useSessionStore } from "@/stores/session-store";
import { isMediaFile } from "@getpaseo/protocol/media-types";
import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import Download from "lucide-react-native/icons/download";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useFileHandle, useFileHandleSnapshot } from "@/file-panels/file";
import { FilePanelLoading } from "@/file-panels/loading";
import { FilePanelPicker, useFilePanelChoice } from "@/file-panels";
import { FilePanelView } from "@/file-panels/view";
import { resolveFilePreviewReadTarget } from "@/file-explorer/preview-target";
import { useFileDownload } from "@/hooks/use-file-download";
import { useAppActivelyVisible } from "@/hooks/use-app-visible";
import { getComponentMountKey } from "@/panels/panel-instance-attributes";
import { useHostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import { buildAbsoluteExplorerPath } from "@/utils/explorer-paths";
import { formatFileSize } from "@/utils/format-file-size";
import type { WorkspaceFileLocation } from "@/workspace/file-open";
import { FileMediaPreview } from "./media-preview";

/**
 * The file tab: stats the file, picks its panel and mounts it. The panel reads, saves and shows
 * its own loading; the tab only knows the file exists, its kind, and whether the panel has
 * unsaved changes.
 */
export function FilePane({
  serverId,
  workspaceId,
  workspaceRoot,
  location,
  navigationRevision,
}: {
  serverId: string;
  workspaceId?: string | null;
  workspaceRoot: string;
  location: WorkspaceFileLocation;
  navigationRevision: number;
}) {
  const mediaPath = location.path.trim();
  // COMPAT(workspaceMediaPreview): added in v0.10.3, remove gate after 2027-05-25.
  const supportsMediaPreview = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.workspaceMediaPreview === true,
  );
  return supportsMediaPreview && isMediaFile(mediaPath) ? (
    <MediaFilePane serverId={serverId} workspaceRoot={workspaceRoot} path={mediaPath} />
  ) : (
    <LoadedFilePane
      workspaceId={workspaceId}
      serverId={serverId}
      workspaceRoot={workspaceRoot}
      location={location}
      navigationRevision={navigationRevision}
    />
  );
}

function LoadedFilePane({
  workspaceId,
  serverId,
  workspaceRoot,
  location,
  navigationRevision,
}: {
  workspaceId?: string | null;
  serverId: string;
  workspaceRoot: string;
  location: WorkspaceFileLocation;
  navigationRevision: number;
}) {
  const { t } = useTranslation();
  const connectionStatus = useHostRuntimeConnectionStatus(serverId);
  const isHostUnavailable = connectionStatus === "offline" || connectionStatus === "error";
  const root = workspaceRoot.trim();
  const path = location.path.trim();
  const target = useMemo(
    () => (path ? resolveFilePreviewReadTarget({ path, workspaceRoot: root }) : null),
    [path, root],
  );
  const downloadFile = useFileDownload({
    serverId,
    workspaceId,
    workspaceRoot: target?.cwd ?? root,
  });
  const handleDownload = useCallback(() => {
    if (target) {
      downloadFile({ fileName: path.split(/[\\/]/).pop() ?? path, path: target.path });
    }
  }, [downloadFile, path, target]);
  const absolutePath = useMemo(
    () => buildAbsoluteExplorerPath({ workspaceRoot: root, entryPath: path }),
    [path, root],
  );
  // A hidden tab or a backgrounded app stops observing; observing again reports what changed.
  const isActive = useRetainedPanelActive();
  const isAppVisible = useAppActivelyVisible();
  const handle = useFileHandle({
    serverId,
    target,
    absolutePath,
    observing: isActive && isAppVisible,
  });
  const snapshot = useFileHandleSnapshot(handle);
  const targetKey = target ? `${target.cwd}:${target.path}` : null;
  const { panel, choice } = useFilePanelChoice({
    serverId,
    targetKey,
    path,
    fileKind: snapshot.status === "ready" ? snapshot.kind : null,
    presentable: isActive,
    lineNavigation: location.lineStart ? navigationRevision : null,
  });
  const panelLocation = useMemo(
    () => ({
      lineStart: location.lineStart,
      lineEnd: location.lineEnd,
      path,
    }),
    [location.lineEnd, location.lineStart, path],
  );

  let body;
  if (isHostUnavailable && snapshot.status !== "ready" && target) {
    body = <Text style={styles.errorText}>{t("workspace.terminal.hostDisconnected")}</Text>;
  } else if (!handle || snapshot.status === "loading") {
    return (
      <View style={styles.container} testID="workspace-file-pane">
        <FilePanelLoading />
      </View>
    );
  } else if (snapshot.status === "missing" || snapshot.status === "error") {
    body = (
      <>
        <Text style={styles.errorText}>
          {snapshot.status === "error" ? snapshot.error : t("panels.file.notFound")}
        </Text>
        <Button variant="outline" onPress={handle.retry}>
          {t("common.actions.retry")}
        </Button>
      </>
    );
  } else if (!panel) {
    body = (
      <>
        <Text style={styles.mutedText}>{t("panels.file.binaryPreviewUnavailable")}</Text>
        <Text style={styles.mutedText}>{formatFileSize(snapshot.size)}</Text>
        <Button variant="outline" leftIcon={Download} onPress={handleDownload}>
          {t("workspace.fileActions.download")}
        </Button>
      </>
    );
  } else {
    const panelMountKey = panel.builtin
      ? `${panel.id}:${targetKey}`
      : `${panel.id}:${targetKey}:${getComponentMountKey(panel.contribution.Component)}`;
    return (
      <View style={styles.container} testID="workspace-file-pane">
        <FilePanelPicker choice={choice} />
        <FilePanelView
          key={panelMountKey}
          panel={panel}
          file={handle.file}
          params={panelLocation}
          revision={navigationRevision}
          suspendPendingSave={handle.holdWrites}
        />
      </View>
    );
  }
  return (
    <View style={styles.container} testID="workspace-file-pane">
      <View style={styles.centerState}>{body}</View>
    </View>
  );
}

/**
 * The media player for a workspace video or audio file. It reads the file the
 * same way an inline image does: an absolute path outside the workspace is read
 * from its filesystem root, so the daemon can hand it over, and the workspace
 * subdirectory a tab was opened from cannot narrow the read.
 */
function MediaFilePane({
  serverId,
  workspaceRoot,
  path,
}: {
  serverId: string;
  workspaceRoot: string;
  path: string;
}) {
  const client = useSessionStore((state) => state.sessions[serverId]?.client ?? null);
  const root = workspaceRoot.trim();
  const target = useMemo(
    () => resolveFilePreviewReadTarget({ path, workspaceRoot: root }),
    [path, root],
  );
  return (
    <View style={styles.container} testID="workspace-file-pane">
      <FileMediaPreview
        serverId={serverId}
        cwd={target?.cwd ?? root}
        path={target?.path ?? path}
        client={client}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    minHeight: 0,
    backgroundColor: theme.colors.surface0,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[4],
  },
  errorText: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  mutedText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
}));
