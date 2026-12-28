import { t } from "./i18n";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal as RNModal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent, StyleProp, TextStyle, ViewStyle } from "react-native";
import { pickTextColor } from "./model";
import { useWorkbench } from "./context";

export type Tone = "default" | "accent" | "success" | "warning" | "danger" | "muted";

const LIGHT = {
  fg: "#09090b",
  muted: "#64636e",
  faint: "#81818b",
  shell: "#f3f3f4",
  canvas: "#fbfbfb",
  card: "#ffffff",
  fill: "#f4f4f5",
  fillHover: "#efeff1",
  fillStrong: "#e9e9eb",
  border: "#e4e4e7",
  line: "#ececef",
  primary: "#18181b",
  primaryFg: "#fafafa",
  brand: "#0070e3",
  success: "#1c882d",
  warning: "#dba400",
  danger: "#e40014",
  info: "#0074c9",
  high: "#ec6f00",
  shadow: "0 1px 2px rgba(15,23,42,0.04), 0 1px 1px rgba(15,23,42,0.03)",
  shadowLift: "0 8px 24px rgba(15,23,42,0.08), 0 2px 6px rgba(15,23,42,0.05)",
  scrim: "rgba(15,23,42,0.32)",
  scrollThumb: "rgba(0,0,0,0.10)",
  scrollThumbHover: "rgba(0,0,0,0.18)",
};

const DARK: typeof LIGHT = {
  fg: "#fafafa",
  muted: "#c8ccd8",
  faint: "#a0a4b2",
  shell: "#21252d",
  canvas: "#282c34",
  card: "#2f333d",
  fill: "#383c48",
  fillHover: "#292d34",
  fillStrong: "#31353c",
  border: "#3f4454",
  line: "#454b5b",
  primary: "#fafafa",
  primaryFg: "#282c34",
  brand: "#7aa2f7",
  success: "#3fb950",
  warning: "#e3b341",
  danger: "#ff7b72",
  info: "#58a6ff",
  high: "#f0883e",
  shadow: "0 1px 2px rgba(0,0,0,0.28), 0 1px 1px rgba(0,0,0,0.20)",
  shadowLift: "0 8px 24px rgba(0,0,0,0.42), 0 2px 6px rgba(0,0,0,0.30)",
  scrim: "rgba(16,18,24,0.62)",
  scrollThumb: "rgba(255,255,255,0.16)",
  scrollThumbHover: "rgba(255,255,255,0.26)",
};

function isDark(surface: string): boolean {
  const color = parseColor(surface);
  if (!color) return false;
  return (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255 < 0.5;
}

const CHROME_ID = "multica-chrome";
const CHROME_CSS = `
[data-testid="multica"] * { scrollbar-width: thin; }
[data-testid="multica"] ::-webkit-scrollbar { width: 10px; height: 10px; }
[data-testid="multica"] ::-webkit-scrollbar-track { background: transparent; }
[data-testid="multica"] ::-webkit-scrollbar-corner { background: transparent; }
[data-testid="multica"] ::-webkit-scrollbar-thumb {
  border: 3px solid transparent; background-clip: content-box; border-radius: 999px;
}
`;

type Rgba = { r: number; g: number; b: number; a: number };

function parseColor(input: string | undefined | null): Rgba | null {
  if (!input) return null;
  const value = input.trim();
  let match = /^#([0-9a-f]{3,4})$/i.exec(value);
  if (match) {
    const hex = match[1]!;
    return {
      r: parseInt(hex[0]! + hex[0]!, 16),
      g: parseInt(hex[1]! + hex[1]!, 16),
      b: parseInt(hex[2]! + hex[2]!, 16),
      a: hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1,
    };
  }
  match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  if (match) {
    const hex = match[1]!;
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: match[2] ? parseInt(match[2], 16) / 255 : 1,
    };
  }
  match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(value);
  if (match) {
    const alpha = match[4]?.endsWith("%")
      ? parseFloat(match[4]) / 100
      : match[4]
        ? parseFloat(match[4])
        : 1;
    return {
      r: Math.round(parseFloat(match[1]!)),
      g: Math.round(parseFloat(match[2]!)),
      b: Math.round(parseFloat(match[3]!)),
      a: Number.isFinite(alpha) ? alpha : 1,
    };
  }
  return null;
}

function clampChannel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function toCss(color: Rgba): string {
  if (color.a < 1) return `rgba(${clampChannel(color.r)},${clampChannel(color.g)},${clampChannel(color.b)},${color.a})`;
  const hex = (n: number) => clampChannel(n).toString(16).padStart(2, "0");
  return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
}

/** Mix color `from` toward `to` by `amount` (0..1). Falls back to `from` when unparsable. */
function mixColor(from: string | undefined | null, to: string | undefined | null, amount: number, fallback: string): string {
  const a = parseColor(from);
  const b = parseColor(to);
  if (!a) return typeof from === "string" && from.trim() ? from : fallback;
  if (!b) return typeof to === "string" && to.trim() ? to : fallback;
  const w = Math.min(1, Math.max(0, amount));
  return toCss({
    r: a.r + (b.r - a.r) * w,
    g: a.g + (b.g - a.g) * w,
    b: a.b + (b.b - a.b) * w,
    a: a.a + (b.a - a.a) * w,
  });
}

function withAlpha(color: string | undefined | null, alpha: number, fallback: string): string {
  const parsed = parseColor(color);
  if (!parsed) return fallback;
  return toCss({ ...parsed, a: alpha });
}

function pickThemeColor(value: string | undefined | null, fallback: string): string {
  return parseColor(value) ? value!.trim() : fallback;
}

/** Derive the plugin palette from the host Paseo theme; static LIGHT/DARK stay as fallbacks only. */
function themeTokens(theme: PluginTheme): { tokens: typeof LIGHT; dark: boolean; accentFg: string } {
  const colors = theme.colors;
  const surface0 = pickThemeColor(colors.surface0, "#fbfbfb");
  const dark = isDark(surface0);
  const base = dark ? DARK : LIGHT;
  const surface1 = pickThemeColor(colors.surface1, base.card);
  const surface2 = pickThemeColor(colors.surface2, base.fill);
  const foreground = pickThemeColor(colors.foreground, base.fg);
  const foregroundMuted = pickThemeColor(colors.foregroundMuted, base.muted);
  const border = pickThemeColor(colors.border, base.border);
  const accent = pickThemeColor(colors.accent, base.brand);
  const accentFg = pickThemeColor(colors.accentForeground, base.primaryFg);
  const success = pickThemeColor(colors.statusSuccess, base.success);
  const warning = pickThemeColor(colors.statusWarning, base.warning);
  const danger = pickThemeColor(colors.statusDanger, base.danger);

  const tokens: typeof LIGHT = {
    ...base,
    fg: foreground,
    muted: foregroundMuted,
    faint: mixColor(foregroundMuted, surface0, 0.35, base.faint),
    shell: surface0,
    canvas: surface0,
    card: surface1,
    fill: surface2,
    fillHover: mixColor(surface2, foreground, dark ? 0.08 : 0.05, base.fillHover),
    fillStrong: mixColor(surface2, foreground, dark ? 0.16 : 0.1, base.fillStrong),
    border,
    line: mixColor(border, surface0, 0.4, base.line),
    primary: accent,
    primaryFg: accentFg,
    brand: accent,
    success,
    warning,
    danger,
    info: accent,
    high: mixColor(warning, danger, 0.35, base.high),
    shadow: dark ? DARK.shadow : LIGHT.shadow,
    shadowLift: dark ? DARK.shadowLift : LIGHT.shadowLift,
    scrim: dark ? DARK.scrim : LIGHT.scrim,
    scrollThumb: withAlpha(foreground, dark ? 0.22 : 0.16, base.scrollThumb),
    scrollThumbHover: withAlpha(foreground, dark ? 0.36 : 0.28, base.scrollThumbHover),
  };
  return { tokens, dark, accentFg };
}

type ChromeStyle = { textContent: string };
type ChromeDoc = {
  createElement(tag: "style"): ChromeStyle & { id: string };
  getElementById(id: string): ChromeStyle | null;
  head: { appendChild(node: unknown): void };
};

/** The host leaves scrollbars and text font at the browser default; both read as "not Multica". */
export function injectChrome(dark: boolean, thumb?: string, thumbHover?: string) {
  const doc = (globalThis as { document?: ChromeDoc }).document;
  if (!doc) return;
  let style = doc.getElementById(CHROME_ID);
  if (!style) {
    const created = doc.createElement("style");
    created.id = CHROME_ID;
    doc.head.appendChild(created);
    style = created;
  }
  const t = dark ? DARK : LIGHT;
  const scrollThumb = thumb ?? t.scrollThumb;
  const scrollThumbHover = thumbHover ?? t.scrollThumbHover;
  style.textContent =
    CHROME_CSS +
    `[data-testid="multica"] * { scrollbar-color: ${scrollThumb} transparent; }
[data-testid="multica"] ::-webkit-scrollbar-thumb { background-color: ${scrollThumb}; }
[data-testid="multica"] ::-webkit-scrollbar-thumb:hover { background-color: ${scrollThumbHover}; }
[data-testid="multica"] pre { overflow-x: auto; max-width: 100%; }
[data-testid="multica"] table { display: block; overflow-x: auto; max-width: 100%; }
[data-testid="multica"] p, [data-testid="multica"] li, [data-testid="multica"] code { overflow-wrap: anywhere; }
`;
}

export function useUi(theme: PluginTheme, compact: boolean) {
  const density = useWorkbench().density;
  return useMemo(() => {
    const { tokens: t, dark, accentFg } = themeTokens(theme);
    const d = density === "dense" ? 2 : density === "compact" ? 1 : 0;
    const styles = StyleSheet.create({
      card: {
        backgroundColor: t.card,
        borderColor: t.border,
        borderWidth: 1,
        borderRadius: 12,
        boxShadow: t.shadow,
      },
      cardPad: { padding: d === 2 ? 8 : d === 1 ? 11 : compact ? 12 : 16 },
      panel: {
        backgroundColor: t.card,
        borderColor: t.border,
        borderWidth: 1,
        borderRadius: 12,
        overflow: "hidden",
        boxShadow: t.shadow,
      },
      menu: {
        backgroundColor: t.card,
        borderColor: t.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 6,
        boxShadow: t.shadowLift,
      },
      menuItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: d ? 7 : 10,
        minHeight: d ? 27 : 32,
        paddingHorizontal: d ? 6 : 8,
        paddingVertical: d ? 3 : 6,
        borderRadius: 6,
      },
      row: { flexDirection: "row", alignItems: "center" },
      rowTop: { flexDirection: "row", alignItems: "flex-start" },
      grow: { flex: 1, minWidth: 0 },
      gap4: { gap: 4 },
      gap6: { gap: 6 },
      gap8: { gap: 8 },
      gap12: { gap: 12 },
      gap16: { gap: 16 },
      title: { color: t.fg, fontSize: d === 2 ? 17 : d === 1 ? 18 : 20, fontWeight: "600", letterSpacing: -0.2 },
      h2: { color: t.fg, fontSize: d ? 13 : 14, fontWeight: "600" },
      h3: { color: t.fg, fontSize: d ? 12.5 : 13, fontWeight: "600" },
      sectionHead: { color: t.fg, fontSize: d ? 12.5 : 13, fontWeight: "500" },
      body: { color: t.fg, fontSize: d === 2 ? 13 : d === 1 ? 13.5 : 14, lineHeight: d === 2 ? 18 : d === 1 ? 19 : 20 },
      muted: { color: t.muted, fontSize: d === 2 ? 12 : d === 1 ? 12.5 : 13 },
      tiny: { color: t.muted, fontSize: d === 2 ? 11 : d === 1 ? 11.5 : 12 },
      idText: { color: t.muted, fontSize: d === 2 ? 11 : d === 1 ? 11.5 : 12 },
      mono: { color: t.fg, fontSize: 12, fontFamily: "Menlo" },
      label: { color: t.muted, fontSize: 12, fontWeight: "500" },
      press: { borderRadius: 8 },
      pressed: { opacity: 0.65 },
      divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.line },
      input: {
        backgroundColor: t.card,
        borderColor: t.border,
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: d ? 8 : 11,
        paddingVertical: d ? 5 : 8,
        color: t.fg,
        fontSize: d ? 13 : 14,
        minHeight: d === 2 ? 26 : d === 1 ? 28 : 32,
      },
      inputMulti: { minHeight: 110, textAlignVertical: "top", paddingTop: 10 },
      inputCode: { fontFamily: "Menlo", fontSize: 12 },
      chip: {
        flexDirection: "row",
        alignItems: "center",
        gap: d ? 4 : 6,
        paddingHorizontal: d ? 7 : 10,
        paddingVertical: d ? 3 : 5,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "transparent",
        backgroundColor: t.fill,
      },
      chipActive: { backgroundColor: t.card, borderColor: t.border, boxShadow: t.shadow },
      chipText: { color: t.muted, fontSize: d ? 12 : 13, fontWeight: "500" },
      chipTextActive: { color: t.fg, fontWeight: "600" },
      btn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: d ? 4 : 6,
        paddingHorizontal: d ? 7 : 10,
        paddingVertical: d ? 3 : 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.card,
        minHeight: d === 2 ? 26 : d === 1 ? 28 : 32,
      },
      btnPrimary: { backgroundColor: t.primary, borderColor: t.primary },
      btnDanger: { backgroundColor: "transparent", borderColor: t.danger },
      btnGhost: { backgroundColor: "transparent", borderColor: "transparent" },
      btnDisabled: { opacity: 0.45 },
      btnText: { color: t.fg, fontSize: d ? 12 : 13, fontWeight: "500" },
      btnTextPrimary: { color: t.primaryFg },
      btnTextDanger: { color: t.danger },
      iconBtn: { padding: 6, borderRadius: 6 },
      badge: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
      },
      badgeText: { fontSize: 12, fontWeight: "500" },
      dot: { width: 7, height: 7, borderRadius: 4 },
      avatar: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
      avatarText: { fontWeight: "600" },
      empty: { alignItems: "center", justifyContent: "center", paddingVertical: 36, gap: 8 },
      statValue: { color: t.fg, fontSize: 24, fontWeight: "600", letterSpacing: -0.4 },
      statLabel: { color: t.muted, fontSize: 12, fontWeight: "500" },
      listRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: d ? 7 : 10,
        minHeight: d ? 27 : 32,
        paddingVertical: d ? 3 : 6,
        paddingHorizontal: d ? 8 : 12,
        borderRadius: 6,
      },
      hoverSurface: { backgroundColor: t.fill },
      table: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.line },
      navItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: d ? 7 : 10,
        paddingHorizontal: d ? 8 : 12,
        paddingVertical: d ? 3 : 6,
        borderRadius: 8,
        minHeight: d ? 27 : 32,
      },
      navActive: { backgroundColor: t.fillStrong },
      navText: { color: t.muted, fontSize: 14, fontWeight: "400" },
      navTextActive: { color: t.fg, fontWeight: "500" },
      kbd: {
        borderWidth: 1,
        borderColor: t.border,
        borderRadius: 5,
        paddingHorizontal: 5,
        paddingVertical: 1,
      },
      code: {
        backgroundColor: t.fill,
        borderColor: t.line,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: 6,
        padding: 10,
        fontFamily: "Menlo",
        fontSize: 12,
        color: t.fg,
        overflowWrap: "anywhere",
      } as TextStyle,
      bar: { borderRadius: 3, backgroundColor: t.brand, opacity: 0.9 },
      barTrack: { flex: 1, justifyContent: "flex-end" },
    });

    const palette = {
      ...t,
      dark,
      accent: t.brand,
      accentFg,
      surface0: t.canvas,
      surface1: t.card,
      surface2: t.fill,
    };
    return { c: palette, s: styles, compact, density };
  }, [theme, compact, density]);
}

export type Ui = ReturnType<typeof useUi>;

export function Card({
  ui,
  children,
  style,
  padded = true,
}: {
  ui: Ui;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  return <View style={[ui.s.card, padded && ui.s.cardPad, style]}>{children}</View>;
}

export function Divider({ ui, style, color }: { ui: Ui; style?: StyleProp<ViewStyle>; color?: string }) {
  return <View style={[ui.s.divider, color ? { backgroundColor: color } : null, style]} />;
}

/** Centered overlay modal hosted in a React Native modal so it stays above another RNModal (e.g. the issue popup). */
export function OverlayModal({
  ui,
  open,
  onClose,
  title,
  icon,
  children,
  maxWidth = 520,
}: {
  ui: Ui;
  open: boolean;
  onClose(): void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  maxWidth?: number;
}) {
  if (!open) return null;
  return (
    <RNModal transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: ui.c.scrim, alignItems: "center", justifyContent: "center", padding: 16 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Execution.32")}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{
            width: "94%",
            maxWidth,
            maxHeight: "88%",
            backgroundColor: ui.c.card,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: ui.c.border,
            boxShadow: ui.c.shadowLift,
            overflow: "hidden",
          }}
        >
          <View
            style={[
              ui.s.row,
              {
                gap: 8,
                paddingHorizontal: 16,
                paddingVertical: 12,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: ui.c.line,
              },
            ]}
          >
            {icon}
            <Text style={[ui.s.h2, { flex: 1 }]}>{title}</Text>
            <IconBtn ui={ui} icon="X" label={t("Execution.32")} onPress={onClose} />
          </View>
          <View style={{ padding: 16, gap: 12 }}>{children}</View>
        </View>
      </View>
    </RNModal>
  );
}

export function Btn({
  ui,
  label,
  icon,
  onPress,
  tone = "ghost",
  disabled,
  busy,
  style,
}: {
  ui: Ui;
  label?: string;
  icon?: string;
  onPress(): void;
  tone?: "ghost" | "primary" | "danger";
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const textStyle: TextStyle[] = [ui.s.btnText];
  if (tone === "primary") textStyle.push(ui.s.btnTextPrimary);
  if (tone === "danger") textStyle.push(ui.s.btnTextDanger);
  const ink = tone === "primary" ? ui.c.primaryFg : tone === "danger" ? ui.c.danger : ui.c.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        ui.s.btn,
        tone === "primary" && ui.s.btnPrimary,
        tone === "danger" && ui.s.btnDanger,
        tone === "ghost" && ui.s.btnGhost,
        (disabled || busy) && ui.s.btnDisabled,
        pressed && ui.s.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={ink} />
      ) : icon ? (
        <Icon name={icon} size={15} color={ink} />
      ) : null}
      {label ? <Text style={textStyle}>{label}</Text> : null}
    </Pressable>
  );
}

export function IconBtn({
  ui,
  icon,
  onPress,
  label,
  color,
  size = 16,
  busy,
}: {
  ui: Ui;
  icon: string;
  onPress(): void;
  label: string;
  color?: string;
  size?: number;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [ui.s.iconBtn, pressed && ui.s.pressed]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={color ?? ui.c.muted} />
      ) : (
        <Icon name={icon} size={size} color={color ?? ui.c.muted} />
      )}
    </Pressable>
  );
}

export function Tag({
  ui,
  label,
  color,
  tone = "default",
  icon,
}: {
  ui: Ui;
  label: string;
  color?: string;
  tone?: Tone;
  icon?: string;
}) {
  const toneColor =
    color ??
    (tone === "accent"
      ? ui.c.accent
      : tone === "success"
        ? ui.c.success
        : tone === "warning"
          ? ui.c.warning
          : tone === "danger"
            ? ui.c.danger
            : tone === "muted"
              ? ui.c.muted
              : ui.c.fg);
  const ink = pickTextColor(toneColor);
  return (
    <View style={[ui.s.badge, { backgroundColor: toneColor }]}>
      {icon ? <Icon name={icon} size={11} color={ink} /> : null}
      <Text style={[ui.s.badgeText, { color: ink }]}>{label}</Text>
    </View>
  );
}

export function Dot({ color, size = 7 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

const AVATAR_PAIRS: [string, string][] = [
  ["#7aa2f7", "#56b6c2"],
  ["#3fb950", "#56b6c2"],
  ["#e3b341", "#f0883e"],
  ["#b48ead", "#7aa2f7"],
  ["#ff7b72", "#b48ead"],
  ["#56b6c2", "#3fb950"],
  ["#f0883e", "#e3b341"],
  ["#a8b0c2", "#8b93a7"],
];

function avatarSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mixHex(a: string, b: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const mix = (i: number) => Math.round((ch(a, i) + ch(b, i)) / 2).toString(16).padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

export function Avatar({
  name,
  url,
  size = 28,
  color,
  ui,
}: {
  name: string | null | undefined;
  url?: string | null;
  size?: number;
  color?: string;
  ui: Ui;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const label = (name ?? "?").trim() || "?";
  // Multica 用 "emoji:🦄" 协议下发头像；其余非 http/data 的值一律走字母头像兜底
  const emoji = url?.startsWith("emoji:") ? url.slice(6).trim() : null;
  const pair = AVATAR_PAIRS[avatarSeed(label || url || "?") % AVATAR_PAIRS.length];
  const imageUri = url && !emoji && !broken && /^(https?:|data:)/i.test(url) ? url : null;
  // 图片加载期间/失败时露出字母头像兜底，避免灰圈占位
  const gradient = !color && !emoji ? `linear-gradient(135deg, ${pair[0]} 0%, ${pair[1]} 100%)` : undefined;
  const glyph = Array.from(label)[0]?.toUpperCase() ?? "?";
  const glyphColor = color ? pickTextColor(color) : pickTextColor(mixHex(pair[0], pair[1]));
  return (
    <View
      style={[
        ui.s.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color ?? (emoji ? `${pair[0]}26` : pair[1]),
          borderWidth: emoji ? 1 : 0,
          borderColor: `${pair[0]}55`,
          backgroundImage: gradient,
          experimental_backgroundImage: gradient,
          overflow: "hidden",
        } as ViewStyle,
      ]}
    >
      {emoji ? (
        <Text style={{ fontSize: Math.max(10, size * 0.52), lineHeight: Math.max(12, size * 0.66) }}>{emoji}</Text>
      ) : (
        <>
          <Text style={[ui.s.avatarText, { color: glyphColor, fontSize: Math.max(9, size * 0.4) }]}>{glyph}</Text>
          {imageUri ? (
            <Image
              source={{ uri: imageUri }}
              style={{ position: "absolute", top: 0, left: 0, width: size, height: size }}
              onError={() => setBroken(true)}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

/** 下拉选择：面板内选项统一入口；选项多时带搜索，色点/图标/选中态齐全。 */
export function Select<T extends string>({
  ui,
  value,
  options,
  onChange,
  placeholder,
  disabled,
  searchable = true,
}: {
  ui: Ui;
  value: T | null | undefined;
  options: readonly { value: T; label: string; icon?: string; color?: string }[];
  onChange(value: T): void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef<View | null>(null);
  const dk = ui.density === "dense" ? 2 : ui.density === "compact" ? 1 : 0;
  const current = options.find((option) => option.value === value);
  const needle = q.trim().toLowerCase();
  const list = needle ? options.filter((option) => option.label.toLowerCase().includes(needle)) : options;
  useEffect(() => {
    if (!open) return;
    type Doc = {
      addEventListener(type: string, fn: (e: { key?: string; target?: unknown }) => void): void;
      removeEventListener(type: string, fn: (e: { key?: string; target?: unknown }) => void): void;
    };
    const doc = (globalThis as { document?: Doc }).document;
    if (!doc) return;
    const onDown = (e: { target?: unknown }) => {
      const box = boxRef.current as unknown as { contains?(node: unknown): boolean } | null;
      if (box?.contains && !box.contains(e.target)) setOpen(false);
    };
    const onKey = (e: { key?: string }) => {
      if (e.key === "Escape") setOpen(false);
    };
    doc.addEventListener("mousedown", onDown);
    doc.addEventListener("keydown", onKey);
    return () => {
      doc.removeEventListener("mousedown", onDown);
      doc.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <View ref={boxRef}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={current?.label ?? placeholder}
        accessibilityState={{ expanded: open }}
        disabled={disabled}
        onPress={() => {
          setOpen(!open);
          setQ("");
        }}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.row,
          {
            gap: dk ? 4 : 6,
            minHeight: dk === 2 ? 26 : dk === 1 ? 28 : 32,
            paddingHorizontal: dk ? 7 : 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: open ? ui.c.accent : ui.c.border,
            backgroundColor: ui.c.surface0,
          },
          hovered && !open && { borderColor: ui.c.faint },
          pressed && ui.s.pressed,
          disabled && { opacity: 0.5 },
        ]}
      >
        {current?.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: current.color }} /> : current?.icon ? <Icon name={current.icon} size={dk ? 12 : 13} color={ui.c.muted} /> : null}
        <Text numberOfLines={1} style={{ flex: 1, fontSize: dk ? 12 : 13, color: current ? ui.c.fg : ui.c.faint }}>
          {current?.label ?? placeholder ?? ""}
        </Text>
        <Icon name="ChevronDown" size={dk ? 12 : 13} color={ui.c.muted} />
      </Pressable>
      {open ? (
        // 宿主 RN-web 在可滚动 Modal 内绝对定位浮层的堆叠不可靠（选项被表单字段压住/穿透），
        // 展开面板改流内布局：不依赖任何祖先 stacking/overflow 上下文。
        <View
          style={{
            marginTop: 4,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: ui.c.border,
            backgroundColor: ui.c.card,
            boxShadow: ui.c.shadowLift,
            overflow: "hidden",
          }}
        >
            {searchable && options.length > 8 ? (
              <View style={[ui.s.row, { gap: 6, paddingHorizontal: dk ? 6 : 8, paddingVertical: dk ? 3 : 6, borderBottomWidth: 1, borderBottomColor: ui.c.line }]}>
                <Icon name="Search" size={12} color={ui.c.faint} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  autoFocus
                  placeholder={t("ApiExplorer.2")}
                  placeholderTextColor={ui.c.faint}
                  style={{ flex: 1, fontSize: 12, color: ui.c.fg, paddingVertical: dk ? 1 : 2 }}
                />
              </View>
            ) : null}
            <ScrollView style={{ maxHeight: dk ? 180 : 224 }}>
              {list.length === 0 ? <Text style={[ui.s.tiny, { padding: 10 }]}>{t("ApiExplorer.6")}</Text> : null}
              {list.map((option) => (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected: option.value === value }}
                  onPress={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    ui.s.row,
                    { gap: dk ? 4 : 6, paddingHorizontal: dk ? 7 : 10, paddingVertical: dk === 2 ? 3 : dk === 1 ? 5 : 7 },
                    hovered && { backgroundColor: ui.c.fillHover },
                    pressed && ui.s.pressed,
                    option.value === value && { backgroundColor: ui.c.fillStrong },
                  ]}
                >
                  {option.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: option.color }} /> : option.icon ? <Icon name={option.icon} size={dk ? 12 : 13} color={ui.c.muted} /> : null}
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: dk ? 12 : 12.5, color: ui.c.fg }}>
                    {option.label}
                  </Text>
                  {option.value === value ? <Icon name="Check" size={dk ? 12 : 13} color={ui.c.accent} /> : null}
                </Pressable>
              ))}
            </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

/** Enter 发送 / Shift+Enter 换行；中文输入法组合期间的 Enter 不触发发送。
 *  RN-web 不透传 onKeyDown，故用 callback ref 挂原生 keydown 监听。 */
export function enterToSend(submit: () => void) {
  type EnterNode = {
    addEventListener?: (type: string, fn: (e: { key: string; shiftKey: boolean; isComposing: boolean; preventDefault(): void }) => void) => void;
    __enterSubmit?: () => void;
    __enterHook?: boolean;
  };
  return {
    ref: (node: unknown) => {
      const el = node as EnterNode | null;
      if (!el || typeof el.addEventListener !== "function") return;
      el.__enterSubmit = submit;
      if (!el.__enterHook) {
        el.__enterHook = true;
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            el.__enterSubmit?.();
          }
        });
      }
    },
  } as object;
}

/** 瀑布流触底判定：距底 pad 内即预取下一页。 */
export function nearBottom(e: NativeSyntheticEvent<NativeScrollEvent>, pad = 260): boolean {
  const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
  return contentOffset.y + layoutMeasurement.height >= contentSize.height - pad;
}

export function LoadMore({
  ui,
  loaded,
  total,
  hasMore,
  loadingMore,
  loading,
  onLoadMore,
}: {
  ui: Ui;
  loaded: number;
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  loading?: boolean;
  onLoadMore(): void;
}) {
  if (loading && loaded === 0) return null;
  return (
    <View style={[ui.s.row, { justifyContent: "space-between", gap: 8, paddingHorizontal: 14, paddingVertical: 10 }]}>
      <Text style={ui.s.tiny}>{hasMore ? t("bits.1", { a: loaded, b: total }) : t("bits.2", { a: total })}</Text>
      {hasMore ? <Btn ui={ui} label={t("bits.3")} icon="ChevronDown" busy={loadingMore} onPress={onLoadMore} /> : null}
    </View>
  );
}

export function Field({
  ui,
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  multiline,
  code,
  autoFocus,
  hint,
  maxLength,
}: {
  ui: Ui;
  label?: string;
  value: string;
  onChangeText(value: string): void;
  placeholder?: string;
  secureTextEntry?: boolean;
  multiline?: boolean;
  code?: boolean;
  autoFocus?: boolean;
  hint?: string;
  maxLength?: number;
}) {
  return (
    <View style={ui.s.gap6}>
      {label ? <Text style={ui.s.label}>{label}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={ui.c.faint}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        maxLength={maxLength}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        style={[
          ui.s.input,
          multiline && ui.s.inputMulti,
          code && ui.s.inputCode,
        ]}
      />
      {hint ? <Text style={ui.s.tiny}>{hint}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({
  ui,
  options,
  value,
  onChange,
}: {
  ui: Ui;
  options: readonly { value: T; label: string; icon?: string }[];
  value: T;
  onChange(value: T): void;
}) {
  return (
    <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            accessibilityRole="button"
            key={option.value}
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            aria-selected={active}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [ui.s.chip, active && ui.s.chipActive, pressed && ui.s.pressed]}
          >
            {option.icon ? <Icon name={option.icon} size={12} color={active ? ui.c.fg : ui.c.muted} /> : null}
            <Text style={[ui.s.chipText, active && ui.s.chipTextActive]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Empty({
  ui,
  icon,
  title,
  description,
  action,
}: {
  ui: Ui;
  icon: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <View style={ui.s.empty}>
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: ui.c.fill,
        }}
      >
        <Icon name={icon} size={20} color={ui.c.muted} />
      </View>
      <Text style={[ui.s.h2, { textAlign: "center" }]}>{title}</Text>
      {description ? <Text style={[ui.s.muted, { textAlign: "center", maxWidth: 380 }]}>{description}</Text> : null}
      {action ? <View style={{ marginTop: 6 }}>{action}</View> : null}
    </View>
  );
}

export function LoadingRow({ ui, label = t("bits.4") }: { ui: Ui; label?: string }) {
  return (
    <View style={[ui.s.row, ui.s.gap8, { paddingVertical: 24, justifyContent: "center" }]}>
      <ActivityIndicator size="small" color={ui.c.muted} />
      <Text style={ui.s.muted}>{label}</Text>
    </View>
  );
}

export function ErrorNote({ ui, message, onRetry }: { ui: Ui; message: string; onRetry?: () => void }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderColor: `${ui.c.danger}55`,
        borderWidth: 1,
        backgroundColor: `${ui.c.danger}12`,
        borderRadius: 8,
        padding: 10,
      }}
    >
      <Icon name="AlertCircle" size={16} color={ui.c.danger} />
      <Text style={[ui.s.muted, { color: ui.c.danger, flex: 1 }]}>{message}</Text>
      {onRetry ? <Btn ui={ui} label={t("bits.5")} onPress={onRetry} /> : null}
    </View>
  );
}

export function Stat({
  ui,
  label,
  value,
  hint,
  icon,
  tone,
  onPress,
}: {
  ui: Ui;
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: string;
  tone?: string;
  onPress?: () => void;
}) {
  const body = (
    <Card ui={ui} style={{ flex: 1, minWidth: 120 }}>
      <View style={[ui.s.row, { justifyContent: "space-between" }]}>
        <Text style={ui.s.statLabel}>{label}</Text>
        {icon ? <Icon name={icon} size={14} color={tone ?? ui.c.muted} /> : null}
      </View>
      <Text style={[ui.s.statValue, { marginTop: 6, color: tone ?? ui.c.fg }]}>{value}</Text>
      {hint ? <Text style={ui.s.tiny}>{hint}</Text> : null}
    </Card>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [{ flex: 1 }, pressed && ui.s.pressed]}
    >
      {body}
    </Pressable>
  );
}

export function Bars({
  ui,
  points,
  height = 64,
  color,
}: {
  ui: Ui;
  points: { label: string; value: number }[];
  height?: number;
  color?: string;
}) {
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, height }}>
      {points.map((point, index) => (
        <View key={`${point.label}-${index}`} style={[ui.s.barTrack, { height }]}>
          <View
            style={[
              ui.s.bar,
              {
                height: Math.max(3, Math.round((point.value / max) * height)),
                backgroundColor: color ?? ui.c.accent,
              },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

export function SectionHeader({ ui, title, trailing }: { ui: Ui; title: string; trailing?: ReactNode }) {
  return (
    <View style={[ui.s.row, { justifyContent: "space-between", marginBottom: 8 }]}>
      <Text style={ui.s.h2}>{title}</Text>
      {trailing}
    </View>
  );
}

export function KV({ ui, k, v }: { ui: Ui; k: string; v: ReactNode }) {
  return (
    <View style={[ui.s.rowTop, { paddingVertical: 5, gap: 10 }]}>
      <Text style={[ui.s.muted, { width: 88 }]}>{k}</Text>
      {typeof v === "string" ? <Text style={[ui.s.body, { flex: 1 }]}>{v}</Text> : <View style={{ flex: 1 }}>{v}</View>}
    </View>
  );
}

export function ErrorBoundaryNote({ ui, error }: { ui: Ui; error: unknown }) {
  return (
    <View style={{ padding: 16 }}>
      <ErrorNote ui={ui} message={error instanceof Error ? error.message : String(error)} />
    </View>
  );
}
