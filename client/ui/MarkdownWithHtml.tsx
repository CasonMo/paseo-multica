import { t } from "../i18n/i18n";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import type { ComponentRef, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { Ui } from "./bits";
import { splitHtmlFences } from "../platform/html-fence";
import {
  buildHtmlPreviewDocument,
  mountHtmlPreview,
  type HtmlPreviewTheme,
} from "../platform/html-preview";

const COLLAPSED_HEIGHT = 480;
const FALLBACK_HEIGHT = 320;

function HtmlPreviewFrame({
  documentHtml,
  title,
  colorScheme,
  height,
  scrollable,
  onHeight,
}: {
  documentHtml: string;
  title: string;
  colorScheme: "dark" | "light";
  height: number;
  scrollable: boolean;
  onHeight(height: number): void;
}) {
  const hostRef = useRef<ComponentRef<typeof View>>(null);
  const frameRef = useRef<ReturnType<typeof mountHtmlPreview>>(null);

  useEffect(() => {
    const preview = mountHtmlPreview(hostRef.current, documentHtml, onHeight);
    frameRef.current = preview;
    return () => {
      frameRef.current = null;
      preview?.dispose();
    };
  }, [documentHtml, onHeight]);

  useEffect(() => {
    const frame = frameRef.current?.frame;
    if (!frame) return;
    frame.setAttribute("title", title);
    frame.setAttribute("scrolling", scrollable ? "auto" : "no");
    frame.style.colorScheme = colorScheme;
  }, [documentHtml, onHeight, title, colorScheme, scrollable]);

  return <View ref={hostRef} style={{ width: "100%", height }} />;
}

function ModeTab({
  ui,
  label,
  active,
  onPress,
}: {
  ui: Ui;
  label: string;
  active: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: 6,
          backgroundColor: active ? ui.c.fill : "transparent",
        },
        pressed && ui.s.pressed,
      ]}
    >
      <Text style={{ fontSize: 12, fontWeight: active ? "600" : "500", color: active ? ui.c.fg : ui.c.muted }}>
        {label}
      </Text>
    </Pressable>
  );
}

function HtmlHeader({ ui, title, children }: { ui: Ui; title: string; children?: ReactNode }) {
  return (
    <View
      style={[
        ui.s.row,
        {
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderColor: ui.c.border,
          backgroundColor: ui.c.card,
        },
      ]}
    >
      <Icon name="Code" size={13} color={ui.c.muted} />
      <Text style={{ fontSize: 12, fontWeight: "600", color: ui.c.muted, letterSpacing: 0.3 }}>{title}</Text>
      <View style={ui.s.grow} />
      {children}
    </View>
  );
}

function SourceText({ ui, source }: { ui: Ui; source: string }) {
  return (
    <Text
      selectable
      style={[
        ui.s.code,
        {
          borderWidth: 0,
          borderRadius: 0,
          backgroundColor: ui.c.canvas,
          padding: 12,
          lineHeight: 18,
        },
      ]}
    >
      {source}
    </Text>
  );
}

function HtmlFenceCard({ ui, source }: { ui: Ui; source: string }) {
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [height, setHeight] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const theme = useMemo<HtmlPreviewTheme>(
    () => ({ dark: ui.c.dark, background: ui.c.canvas, foreground: ui.c.fg }),
    [ui.c.dark, ui.c.canvas, ui.c.fg],
  );
  const documentHtml = useMemo(() => buildHtmlPreviewDocument(source, theme), [source, theme]);

  useEffect(() => {
    setHeight(null);
    setExpanded(false);
  }, [source]);

  if (documentHtml === null) {
    return (
      <View style={[ui.s.card, { overflow: "hidden", backgroundColor: ui.c.canvas }]}>
        <HtmlHeader ui={ui} title={t("HtmlBlock.6")} />
        <SourceText ui={ui} source={source} />
      </View>
    );
  }

  const overflowing = height !== null && height > COLLAPSED_HEIGHT;
  const displayedHeight = height === null ? FALLBACK_HEIGHT : overflowing && !expanded ? COLLAPSED_HEIGHT : height;
  const scrollable = !overflowing || expanded;

  return (
    <View style={[ui.s.card, { overflow: "hidden", backgroundColor: ui.c.canvas }]}>
      <HtmlHeader ui={ui} title={mode === "preview" ? t("HtmlBlock.5") : t("HtmlBlock.6")}>
        <ModeTab ui={ui} label={t("HtmlBlock.1")} active={mode === "preview"} onPress={() => setMode("preview")} />
        <ModeTab ui={ui} label={t("HtmlBlock.2")} active={mode === "source"} onPress={() => setMode("source")} />
      </HtmlHeader>
      {mode === "preview" ? (
        <>
          <HtmlPreviewFrame
            documentHtml={documentHtml}
            title={t("HtmlBlock.5")}
            colorScheme={theme.dark ? "dark" : "light"}
            height={displayedHeight}
            scrollable={scrollable}
            onHeight={setHeight}
          />
          {overflowing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={expanded ? t("HtmlBlock.4") : t("HtmlBlock.3")}
              accessibilityState={{ expanded }}
              onPress={() => setExpanded((current) => !current)}
              style={({ pressed }) => [
                ui.s.row,
                {
                  justifyContent: "center",
                  gap: 4,
                  paddingVertical: 7,
                  borderTopWidth: 1,
                  borderColor: ui.c.border,
                  backgroundColor: ui.c.card,
                },
                pressed && ui.s.pressed,
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: ui.c.brand }}>
                {expanded ? t("HtmlBlock.4") : t("HtmlBlock.3")}
              </Text>
              <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={13} color={ui.c.brand} />
            </Pressable>
          ) : null}
        </>
      ) : (
        <SourceText ui={ui} source={source} />
      )}
    </View>
  );
}

export function MarkdownWithHtml({
  ui,
  children,
  transformMarkdown,
  onLinkPress,
}: {
  ui: Ui;
  children: string;
  transformMarkdown?: (text: string) => string;
  onLinkPress?: (href: string) => boolean;
}) {
  const intercept = Platform.OS === "web" && Boolean(onLinkPress);
  const hostRef = useLinkHost(intercept ? onLinkPress : undefined);
  const segments = useMemo(() => splitHtmlFences(children), [children]);
  if (segments.every(segment => segment.kind === "markdown")) {
    const content = <Markdown>{transformMarkdown ? transformMarkdown(children) : children}</Markdown>;
    return intercept ? <View ref={hostRef}>{content}</View> : content;
  }
  return (
    <View ref={intercept ? hostRef : undefined} style={{ gap: 10 }}>
      {segments.map((segment, index) => {
        const html = segment.kind === "html";
        const text = html ? segment.source : segment.text;
        const content = transformMarkdown ? transformMarkdown(text) : text;
        const key = `${segment.kind}-${index}`;
        return html && Platform.OS === "web" ? <HtmlFenceCard key={key} ui={ui} source={content} /> :
          <Markdown key={key}>{html ? htmlFence(content) : content}</Markdown>;
      })}
    </View>
  );
}

type LinkEvent = {
  defaultPrevented?: boolean;
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  target?: unknown;
  preventDefault(): void;
  stopPropagation(): void;
};
type LinkHost = {
  addEventListener?(type: string, fn: (event: LinkEvent) => void, capture?: boolean): void;
  removeEventListener?(type: string, fn: (event: LinkEvent) => void, capture?: boolean): void;
};
type LinkAnchor = { getAttribute?(name: string): string | null };
type LinkTarget = { closest?(selector: string): LinkAnchor | null };

function useLinkHost(onLinkPress?: (href: string) => boolean) {
  const hostRef = useRef<ComponentRef<typeof View>>(null);
  const handler = useRef(onLinkPress);
  handler.current = onLinkPress;
  const enabled = Boolean(onLinkPress);
  useEffect(() => {
    if (!enabled || Platform.OS !== "web") return;
    const host = hostRef.current as unknown as LinkHost | null;
    if (!host?.addEventListener) return;
    const onClick = (event: LinkEvent) => {
      if (event.defaultPrevented) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as LinkTarget | null;
      const anchor = target?.closest?.("a[href]");
      const href = anchor?.getAttribute?.("href");
      if (!href || !handler.current?.(href)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    host.addEventListener("click", onClick, true);
    return () => host.removeEventListener?.("click", onClick, true);
  }, [enabled]);
  return hostRef;
}

function htmlFence(source: string): string {
  let longest = 3;
  let run = 0;
  for (let index = 0; index < source.length; index++) {
    if (source[index] === "`") {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  const marker = "`".repeat(longest + 1);
  return `${marker}html\n${source}\n${marker}`;
}
