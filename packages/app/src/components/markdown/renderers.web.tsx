import { Text } from "react-native";
import {
  forwardRef,
  useCallback,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
} from "react";
import { setStringAsync } from "expo-clipboard";
import { Copy } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import type {
  CodeBlockRendererProps,
  LinkRendererProps,
  MarkdownRenderers,
  MathRendererProps,
} from "react-native-enriched-markdown";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useFileLink } from "@/assistant-file-links";
import {
  MARKDOWN_COPY_IGNORE_ATTRIBUTE,
  MARKDOWN_COPY_RECOGNIZED_LINK_ATTRIBUTE,
} from "@/assistant-selection-copy/markup";
import { useToast } from "@/contexts/toast-api-context";
import { useForgeShorthand } from "@/git/forge-shorthand";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { HighlightedCodeBlock } from "@/components/highlighted-code-block";
import type { Theme } from "@/styles/theme";
import { MathFence } from "./fence/math";
import { MarkdownMath } from "./fence/math/render";
import { MermaidFence } from "./fence/mermaid";
import { isRecognizedLink, markdownLinkSource } from "./source";
import { WebBlockquote } from "./quote-block.web";

const ThemedCodeBlock = withUnistyles(HighlightedCodeBlock);
const codeStyle = (theme: Theme) => ({
  inheritedStyles: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
  },
  textStyle: { backgroundColor: theme.colors.surface2, padding: 12, borderRadius: 8 },
});
function WebCodeBlock({ code, language }: CodeBlockRendererProps) {
  // `mmd` is the DeepSeek Harness diagram skill's own extension; both spellings draw.
  const kind = language?.toLowerCase();
  if (kind === "mermaid" || kind === "mmd") return <MermaidFence code={code} />;
  if (kind === "math") return <MathFence code={code} />;
  return <ThemedCodeBlock code={code} language={language} uniProps={codeStyle} />;
}

/** Share the fence path's KaTeX so `$`/`$$` math and `math` fences draw identically. */
function WebMath({ tex, display }: MathRendererProps) {
  return <MarkdownMath tex={tex} display={display} />;
}

// The library styles links inline, so a stylesheet :hover rule cannot underline them.
const LINK_HOVER_STYLE = { textDecoration: "underline" } as const;

function WebLink({
  link,
  anchorProps,
  children,
  copyFilePaths = false,
}: LinkRendererProps & { copyFilePaths?: boolean }) {
  const forgeShorthand = useForgeShorthand();
  // A forge reference like `#12` carries its web URL so hover, copy and new-tab opens work.
  const forgeUrl = link.sourceType === "text" ? forgeShorthand?.resolve(link.url) : null;
  const { target, tooltipPath, onHoverIn } = useFileLink(
    forgeUrl ? markdownLinkSource(forgeUrl) : markdownLinkSource(link.url, link.sourceType),
  );
  const tooltip = forgeUrl ?? tooltipPath;
  const [hovered, setHovered] = useState(false);
  const handleMouseEnter = useCallback(() => setHovered(true), []);
  const handleMouseLeave = useCallback(() => setHovered(false), []);
  const anchorStyle = useMemo(
    () => ({
      ...anchorProps.style,
      overflowWrap: "anywhere" as const,
      ...(hovered ? LINK_HOVER_STYLE : null),
    }),
    [anchorProps.style, hovered],
  );
  // Selection copy pastes a link Paseo recognized as the text the reply showed.
  const recognized = isRecognizedLink(link);
  const copyAnchorProps = useMemo(
    () =>
      recognized
        ? { ...anchorProps, [MARKDOWN_COPY_RECOGNIZED_LINK_ATTRIBUTE]: "true" }
        : anchorProps,
    [anchorProps, recognized],
  );
  const anchor = (
    <a
      {...copyAnchorProps}
      href={forgeUrl ?? anchorProps.href}
      style={anchorStyle}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}
    </a>
  );
  return (
    <>
      <Tooltip delayDuration={400}>
        <TooltipTrigger asChild onHoverIn={onHoverIn}>
          <InlineLinkTrigger>{anchor}</InlineLinkTrigger>
        </TooltipTrigger>
        {tooltip ? (
          <TooltipContent side="top" align="start" maxWidth={520}>
            <Text selectable={false} style={styles.tooltipPath}>
              {tooltip}
            </Text>
          </TooltipContent>
        ) : null}
      </Tooltip>
      {copyFilePaths && target ? <CopyPathButton path={target.path} /> : null}
    </>
  );
}

const CopyPathButton = withUnistyles(
  function CopyPathButton({ path, buttonStyle }: { path: string; buttonStyle?: CSSProperties }) {
    const { t } = useTranslation();
    const toast = useToast();
    const label = t("workspace.fileActions.copyPath");
    const copy = useCallback(async () => {
      const written = await setStringAsync(path).catch(() => false);
      if (written) toast.copied();
      else toast.error(t("common.errors.unableToCopy"));
    }, [path, t, toast]);

    // A native HTML button stays valid inside paragraphs and separate from the link.
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        style={buttonStyle}
        onClick={copy}
        {...{ [MARKDOWN_COPY_IGNORE_ATTRIBUTE]: "true" }}
      >
        <Copy size="0.875em" color="currentColor" aria-hidden />
      </button>
    );
  },
  (theme) => ({
    buttonStyle: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      verticalAlign: "middle",
      marginInlineStart: theme.spacing[1],
      minWidth: theme.spacing[6],
      minHeight: theme.spacing[6],
      padding: 0,
      border: 0,
      background: "transparent",
      color: theme.colors.foregroundMuted,
      font: "inherit",
      cursor: "pointer",
      userSelect: "none",
    } satisfies CSSProperties,
  }),
);
// TooltipTrigger also supplies native Pressable handlers; forward only DOM events.
// A View renders a div, which is invalid inside the library's prose paragraphs.
const InlineLinkTrigger = forwardRef<HTMLSpanElement, ComponentProps<"span">>(
  function InlineLinkTrigger({ children, onMouseEnter, onMouseLeave, onFocus, onBlur }, ref) {
    return (
      <span
        ref={ref}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </span>
    );
  },
);
const styles = StyleSheet.create((theme) => ({
  tooltipPath: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
  },
}));

export const WEB_RENDERERS: MarkdownRenderers = {
  codeBlock: WebCodeBlock,
  link: WebLink,
  blockquote: WebBlockquote,
  math: WebMath,
};

export const WEB_CHAT_RENDERERS: MarkdownRenderers = {
  ...WEB_RENDERERS,
  link: (props) => <WebLink {...props} copyFilePaths />,
};
