import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { t } from "../i18n/i18n";
import { IconBtn, useUi } from "../ui/bits";
import { useWorkbench, type PageKey } from "./context";
import { DocsNav } from "../features/docs/DocsNav";
import { useQuery } from "../data/api";
import { initials } from "../data/model";

type Destination = [PageKey, string, string, Record<string, string>?];
type TipNode = { getAttribute?(name: string): string | null; setAttribute?(name: string, value: string): void };

function tooltipLabel(label: string) {
  return (node: unknown) => {
    const el = node as TipNode | null;
    if (el?.getAttribute?.("title") === label) return;
    el?.setAttribute?.("title", label);
  };
}

const sections: [string, Destination[]][] = [
  ["", [
    ["home", "Desk.home", "PanelsTopLeft"],
    ["inbox", "Nav.27", "Inbox"],
    ["issues", "Nav.21", "CircleUser", { view: "mine" }],
  ]],
  ["Desk.space", [
    ["issues", "Desk.issues", "ListTodo"],
    ["projects", "Nav.3", "FolderKanban"],
    ["docs", "Docs.1", "BookOpen"],
    ["chat", "Nav.5", "MessagesSquare"],
  ]],
  ["Nav.4", [
    ["team", "AgentDetail.23", "Bot", { tab: "agents" }],
    ["team", "Nav.36", "UsersRound", { tab: "squads" }],
    ["team", "AgentDetail.16", "Server", { tab: "runtimes" }],
    ["team", "AgentDetail.2", "Blocks", { tab: "skills" }],
  ]],
  ["Desk.manage", [
    ["autopilot", "Nav.6", "Zap"],
    ["workflows", "Nav.7", "Workflow"],
    ["labels", "AgentDetail.5", "Tags"],
    ["overview", "Desk.analytics", "ChartNoAxesCombined"],
    ["settings", "Nav.15", "Settings"],
  ]],
];

export function Navigation({ onWorkspacePicker, onCreate }: { onWorkspacePicker(): void; onCreate(): void }) {
  const ctx = useWorkbench();
  const { page, params, navigate, workspaces, workspaceId, navCollapsed, compact, narrow, server, api, live } = ctx;
  const ui = useUi(ctx.theme, compact);
  const [menu, setMenu] = useState(false);
  const [narrowOpen, setNarrowOpen] = useState(false);
  const collapsed = !compact && (narrow ? !narrowOpen : navCollapsed);
  const narrowOverlay = !compact && narrow && narrowOpen;
  const toggleRef = useRef<ComponentRef<typeof View>>(null);
  const workspace = workspaces.find(entry => entry.id === workspaceId);
  const closeNarrow = () => {
    setNarrowOpen(false);
    const node = toggleRef.current as unknown as { focus?: () => void } | null;
    node?.focus?.();
  };
  useEffect(() => {
    if (!narrow) setNarrowOpen(false);
  }, [narrow]);
  useEffect(() => {
    if (!narrowOverlay) return;
    type Doc = {
      addEventListener(type: string, fn: (event: { key?: string }) => void): void;
      removeEventListener(type: string, fn: (event: { key?: string }) => void): void;
    };
    const doc = (globalThis as { document?: Doc }).document;
    if (!doc) return;
    const onKey = (event: { key?: string }) => {
      if (event.key === "Escape") closeNarrow();
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [narrowOverlay]);
  const unread = useQuery(api, server?.tokenConfigured && workspaceId && ctx.user ? "/api/inbox/unread-count" : null, {
    pollMs: live ? 60000 : 20000,
    select: data => Number(typeof data === "number" ? data : (data as {count?: number})?.count ?? 0),
  });

  const pick = () => { setMenu(false); if (narrow) setNarrowOpen(false); onWorkspacePicker(); };
  const link = ([target, label, icon, args]: Destination, bottom = false) => {
    const selected = (page === target || (page === "issue" && target === "issues")) &&
      (target !== "team" || (params.tab ?? "agents") === args?.tab) &&
      (target !== "issues" || (params.view === "mine") === (args?.view === "mine"));
    const count = target === "inbox" ? unread.data ?? 0 : 0;
    return (
      <Pressable key={label} accessibilityRole="button" accessibilityLabel={t(label)}
        accessibilityState={{ selected }} aria-selected={selected} ref={tooltipLabel(t(label))}
        onPress={() => { setMenu(false); if (narrow) setNarrowOpen(false); navigate(target, args); }}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.navItem, { minHeight: compact ? 44 : 36 },
          selected && ui.s.navActive,
          hovered && !selected && { backgroundColor: ui.c.fillHover },
          pressed && ui.s.pressed,
          (collapsed || bottom) && { justifyContent: "center", paddingHorizontal: 5 },
          bottom && { flex: 1, flexDirection: "column", gap: 3 },
        ]}>
        <Icon name={icon} size={bottom ? 18 : 16} color={selected ? ui.c.accent : ui.c.muted} />
        {!collapsed ? <Text numberOfLines={1} style={[ui.s.navText, { fontSize: bottom ? 11 : 13 }, selected && ui.s.navTextActive]}>{t(label)}</Text> : null}
        {count > 0 ? <View style={{ position: "absolute", right: 3, top: 3, backgroundColor: ui.c.primary,
          paddingHorizontal: 4, borderRadius: 7 }}>
          <Text style={{ color: ui.c.primaryFg, fontSize: 10 }}>{count > 99 ? "99+" : count}</Text>
        </View> : null}
      </Pressable>
    );
  };

  const links = (
    <ScrollView style={compact ? { maxHeight: 410 } : { flex: 1 }} contentContainerStyle={{ paddingHorizontal: 7, paddingBottom: 12, gap: 2 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("Nav.9")} ref={tooltipLabel(t("Nav.9"))} onPress={pick}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.navItem,
          { marginVertical: 8, paddingHorizontal: collapsed ? 5 : 7, backgroundColor: ui.c.fill },
          hovered && { backgroundColor: ui.c.fillHover },
          pressed && ui.s.pressed,
        ]}>
        <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center", backgroundColor: ui.c.primary, borderRadius: 7 }}>
          <Text style={{ fontSize: 11, fontWeight: "700", color: ui.c.primaryFg }}>{initials(workspace?.name ?? "M")}</Text>
        </View>
        {!collapsed ? <><Text numberOfLines={1} style={[ui.s.h3, ui.s.grow]}>{workspace?.name ?? "Multica"}</Text>
          <Icon name="ChevronsUpDown" size={13} color={ui.c.muted} /></> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("Nav.10")}
        ref={tooltipLabel(t("Nav.10"))}
        onPress={() => { setMenu(false); if (narrow) setNarrowOpen(false); onCreate(); }}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.navItem,
          { minHeight: compact ? 44 : 36, marginBottom: 8, paddingHorizontal: collapsed ? 5 : 9,
            backgroundColor: ui.c.fill, borderWidth: 1, borderColor: ui.c.border, justifyContent: collapsed ? "center" : "flex-start" },
          hovered && { backgroundColor: ui.c.fillHover },
          pressed && ui.s.pressed,
        ]}
      >
        <Icon name="Plus" size={16} color={ui.c.accent} />
        {!collapsed ? <Text numberOfLines={1} style={[ui.s.navText, { fontWeight: "600" }]}>{t("Nav.10")}</Text> : null}
      </Pressable>
      {sections.map(([heading, items]) => (
        <View key={heading} style={{ gap: 2 }}>
          {heading ? collapsed ? <View style={[ui.s.divider, { marginVertical: 7 }]} /> :
            <Text style={[ui.s.tiny, { marginLeft: 12, marginTop: 18, marginBottom: 5, fontWeight: "600" }]}>{t(heading)}</Text> : null}
          {items.map(item => link(item))}
        </View>
      ))}
    </ScrollView>
  );
  if (compact) return (
    <View style={[ui.s.row, { padding: 4, paddingBottom: 7, backgroundColor: ui.c.surface1, borderTopWidth: 1, borderColor: ui.c.border }]}>
      {link(sections[0][1][0], true)}
      {link(sections[1][1][0], true)}
      {link(sections[0][1][1], true)}
      {link(sections[1][1][3], true)}
      <Pressable accessibilityRole="button" accessibilityLabel={t("Nav.10")} onPress={() => { setMenu(false); onCreate(); }}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          { flex: 1, gap: 3, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
          hovered && { backgroundColor: ui.c.fillHover },
          pressed && ui.s.pressed,
        ]}>
        <Icon name="Plus" size={18} color={ui.c.accent} /><Text style={ui.s.tiny}>{t("Nav.10")}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t("Desk.more")} accessibilityState={{ expanded: menu }} onPress={() => setMenu(true)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          { flex: 1, gap: 3, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
          hovered && { backgroundColor: ui.c.fillHover },
          pressed && ui.s.pressed,
        ]}>
        <Icon name="Menu" size={18} color={ui.c.muted} /><Text style={ui.s.tiny}>{t("Desk.more")}</Text>
      </Pressable>
      <Modal open={menu} onOpenChange={setMenu} title="Multica"><Modal.Content>{links}</Modal.Content></Modal>
    </View>
  );
  return (
    <>
    {narrowOverlay ? (
      <Pressable accessibilityRole="button" accessibilityLabel={t("Nav.18")} onPress={closeNarrow}
        style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 29, backgroundColor: ui.c.scrim }} />
    ) : null}
    <View style={[
      { flexDirection: "row", backgroundColor: ui.c.surface1, borderRightWidth: 1, borderColor: ui.c.border },
      narrowOverlay && { position: "absolute", left: 0, top: 0, bottom: 0, zIndex: 30, boxShadow: ui.c.shadowLift },
    ]}>
      <View style={{ width: collapsed ? 48 : 178 }}>
        {links}
        <View style={[ui.s.row, { padding: 7, justifyContent: "center", borderTopWidth: 1, borderColor: ui.c.line }]}>
          {!collapsed ? <Text numberOfLines={1} style={[ui.s.grow, ui.s.tiny, { marginLeft: 9 }]}>{ctx.user?.name ?? "Multica"}</Text> : null}
          <IconBtn ui={ui} focusRef={toggleRef} icon={collapsed ? "PanelLeftOpen" : "PanelLeftClose"} label={t("Desk.collapse")}
            onPress={() => { if (narrow) setNarrowOpen((value) => !value); else ctx.toggleNav(); }} />
        </View>
      </View>
      {page === "docs" && !ctx.stacked && !navCollapsed && (params.id || params.folderId) ? (
        <ScrollView style={{ width: 215, borderLeftWidth: 1, borderColor: ui.c.line }} contentContainerStyle={{ padding: 9 }}>
          <DocsNav />
        </ScrollView>
      ) : null}
    </View>
    </>
  );
}
