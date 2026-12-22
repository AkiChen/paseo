import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { INTERNAL_MARKER, routePageMessage } from "./messages";
import { PageOutbox } from "./outbox";
import type { HtmlFrameHandle, HtmlFrameProps } from "./types";
import { useHtmlFrameState } from "./use-html-frame-state";

// `allow-scripts` alone: an opaque origin, so the page cannot reach Paseo's DOM, cookies or
// storage, and none of popups, forms, downloads or top navigation. Same token set as
// file-panels/html-preview.web.tsx and the Mermaid runtime.
const SANDBOX = "allow-scripts";

// Authenticate the document after load, then refuse subsequent navigations. Browsers may
// fire an initial about:blank load before srcdoc is ready, so each unverified load gets its
// own handshake and cannot release the outbox until the bootstrap answers.
const BLANK_DOCUMENT = "<!doctype html><title></title>";
const READY_TOKEN_GRACE_MS = 2_000;

export const HtmlFrame = forwardRef<HtmlFrameHandle, HtmlFrameProps>(
  function HtmlFrame(props, ref) {
    const { t } = useTranslation();
    const { document, token, sizing, handleRouted, callbacks } = useHtmlFrameState(props, "web");
    const iframe = useRef<HTMLIFrameElement | null>(null);
    const [navigated, setNavigated] = useState<string | null>(null);
    const verified = useRef(false);
    const verificationPort = useRef<MessagePort | null>(null);
    const unverifiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const active = props.active !== false;
    const lastHeight = useRef(sizing.height);
    if (active && sizing.height !== null) lastHeight.current = sizing.height;

    const refused = navigated === document;
    const refusedRef = useRef(refused);
    refusedRef.current = refused;

    const outbox = useRef<PageOutbox | null>(null);
    if (outbox.current === null) {
      outbox.current = new PageOutbox(
        (text) => verificationPort.current?.postMessage(JSON.parse(text)),
        (message) =>
          callbacks.current.onError?.({
            type: "message",
            direction: "outbound",
            message,
          }),
      );
    }
    useImperativeHandle(
      ref,
      () => ({
        postMessage: (message) => {
          if (refusedRef.current) return;
          outbox.current?.post(message);
        },
      }),
      [],
    );

    const clearUnverifiedTimer = useCallback(() => {
      verificationPort.current?.close();
      verificationPort.current = null;
      if (unverifiedTimer.current !== null) {
        clearTimeout(unverifiedTimer.current);
        unverifiedTimer.current = null;
      }
    }, []);

    const refuseNavigation = useCallback(() => {
      if (refusedRef.current) return;
      refusedRef.current = true;
      clearUnverifiedTimer();
      outbox.current?.reset(true);
      setNavigated(document);
      callbacks.current.onError?.({
        type: "navigation",
        message: "The page tried to navigate and was stopped",
      });
    }, [clearUnverifiedTimer, document, callbacks]);

    useLayoutEffect(() => {
      verified.current = false;
      clearUnverifiedTimer();
      outbox.current?.reset();
      return clearUnverifiedTimer;
    }, [document, active, clearUnverifiedTimer]);

    useLayoutEffect(() => {
      if (!active || refused) return;
      function receive(event: MessageEvent): void {
        if (refusedRef.current) return;
        if (event.source === null || event.source !== iframe.current?.contentWindow) return;
        handleRouted(routePageMessage(event.data));
      }
      window.addEventListener("message", receive);
      return () => window.removeEventListener("message", receive);
    }, [active, refused, handleRouted]);

    const onLoad = useCallback(() => {
      if (refusedRef.current) return;
      if (verified.current) {
        refuseNavigation();
        return;
      }
      clearUnverifiedTimer();
      const channel = new MessageChannel();
      verificationPort.current = channel.port1;
      channel.port1.addEventListener("message", (event) => {
        if (
          verificationPort.current !== channel.port1 ||
          refusedRef.current ||
          verified.current ||
          event.data !== token
        )
          return;
        verified.current = true;
        if (unverifiedTimer.current !== null) {
          clearTimeout(unverifiedTimer.current);
          unverifiedTimer.current = null;
        }
        outbox.current?.loaded();
        callbacks.current.onLoad?.();
      });
      channel.port1.start();
      unverifiedTimer.current = setTimeout(() => {
        unverifiedTimer.current = null;
        if (!verified.current && !refusedRef.current) {
          refuseNavigation();
        }
      }, READY_TOKEN_GRACE_MS);
      iframe.current?.contentWindow?.postMessage({ [INTERNAL_MARKER]: "verify" }, "*", [
        channel.port2,
      ]);
    }, [clearUnverifiedTimer, refuseNavigation, token, callbacks]);

    const style = useMemo(
      () => ({
        display: "block",
        border: 0,
        width: "100%",
        colorScheme: "normal",
        background: "transparent",
        ...(sizing.fill
          ? { flex: 1, minHeight: 0, height: "100%" }
          : { height: sizing.height ?? 0 }),
      }),
      [sizing.fill, sizing.height],
    );

    const placeholderHeight = lastHeight.current ?? 0;
    const placeholderStyle = useMemo(
      () => (sizing.fill ? { flex: 1 } : { height: placeholderHeight }),
      [sizing.fill, placeholderHeight],
    );

    if (!active) {
      return <div data-testid={props.testID} style={placeholderStyle} />;
    }
    return (
      // Keyed by document so a changed page loads in a fresh frame (see html-preview.web.tsx).
      <iframe
        key={`${document}${refused ? "#blank" : ""}`}
        ref={iframe}
        data-testid={props.testID}
        title={t("panels.file.filePanels.builtin.html")}
        srcDoc={refused ? BLANK_DOCUMENT : document}
        sandbox={SANDBOX}
        referrerPolicy="no-referrer"
        scrolling={sizing.scrollEnabled ? "yes" : "no"}
        onLoad={refused ? undefined : onLoad}
        style={style}
      />
    );
  },
);
