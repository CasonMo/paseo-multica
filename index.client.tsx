import { localStore } from "./client/platform/storage";
import { t, messages } from "./client/i18n/i18n";
import { resources } from "./client/i18n/i18n-resources";
import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { MULTICA_LOGO_SVG } from "./client/ui/Logo";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import { WorkbenchProvider, useWorkbench, type PageKey } from "./client/app/context";
import { useInboxBadgeVersion } from "./client/data/badge";
import { Shell } from "./client/app/Shell";
import { SettingsPage } from "./client/features/settings/Settings";
import { inboxBadgeRpc } from "./shared/contracts/rpc";

import { locationFor, routeFrom, screenKey, type Route } from "./client/app/navigation";

const SCREEN_ID = "multica";
const SETTINGS_ID = "multica-connections";

function readLastScreen(scopeKey: string): Record<string, string> | null {
  try {
    const raw = localStore()?.getItem(screenKey(scopeKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}
function writeLastScreen(scopeKey: string, params: Record<string, string>) {
  try {
    localStore()?.setItem(screenKey(scopeKey), JSON.stringify(params));
  } catch {
    //  写不进去就退回到默认概览
  }
}

function ScopedShell({ detail, previous, setPrevious, restore, close }: {
  detail: string | null;
  previous: string | null;
  setPrevious(scope: string): void;
  restore(next: Route): void;
  close(): void;
}) {
  const { page, params, user, workspaceId, scopeKey } = useWorkbench();
  const ready = Boolean(user && workspaceId);
  const changed = previous !== null && previous !== scopeKey;
  const resuming = params.resume === "1";
  useEffect(() => {
    if (!ready) return;
    if (scopeKey !== previous) setPrevious(scopeKey);
    if (resuming || changed) {
      close();
      restore(resuming ? routeFrom(readLastScreen(scopeKey) ?? {}) : { page: page === "settings" ? "settings" : "home", params: {} });
      return;
    }
    writeLastScreen(scopeKey, locationFor({ page, params }));
  }, [ready, scopeKey, previous, resuming, changed, page, params, setPrevious, restore, close]);
  if (ready && (resuming || changed)) return null;
  return <Shell detail={detail} onClose={close} />;
}

function WorkbenchScreen({ theme, layout, params }: PluginScreenProps) {
  const [route, setRoute] = useState(() => routeFrom(params));
  const [detail, setDetail] = useState<string | null>(null);
  const lastParams = useRef(params);
  const [scope, setScope] = useState<string | null>(null);

  useEffect(() => {
    if (lastParams.current === params) return;
    lastParams.current = params;
    setDetail(null);
    setRoute(routeFrom(params));
  }, [params]);

  const navigate = (page: PageKey, next: Route["params"] = {}, options: { full?: boolean } = {}) => {
    if (page === "issue" && next.id && route.page !== "issue" && !next.create && !options.full) {
      setDetail(next.id);
      return;
    }
    setDetail(null);
    setRoute({ page, params: next });
  };

  return (
    <WorkbenchProvider
      theme={theme}
      compact={layout.compact}
      page={route.page}
      params={route.params}
      navigate={navigate}
    >
      <ScopedShell detail={detail} previous={scope} setPrevious={setScope} restore={setRoute} close={() => setDetail(null)} />
    </WorkbenchProvider>
  );
}

function ConnectionsScreen({ theme, layout }: PluginSurfaceProps) {
  return (
    <WorkbenchProvider theme={theme} compact={layout.compact} page="settings" params={{}} navigate={() => {}}>
      <SettingsPage />
    </WorkbenchProvider>
  );
}

function WorkbenchSidebarRow({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const fetchBadge = useRpc(inboxBadgeRpc);
  const fetchRef = useRef(fetchBadge);
  fetchRef.current = fetchBadge;
  const version = useInboxBadgeVersion();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const result = await fetchRef.current({});
        if (alive) setUnread(result.count);
      } catch {
        // 取数失败时保留上一次的计数，避免徽章闪烁；下一轮轮询会自愈。
      }
    };
    void load();
    const timer = setInterval(() => void load(), 20000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [version]);

  const open = currentScreen?.screenId === SCREEN_ID;
  const trailing =
    unread > 0 ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("index.client.1", { a: unread })}
        onPress={() => openScreen({ screenId: SCREEN_ID, params: { page: "inbox" } })}
        style={({ pressed }) => [
          {
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 5,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.accent,
          },
          pressed && { opacity: 0.7 },
        ]}
      >
        <Text style={{ color: theme.colors.accentForeground, fontSize: 10, fontWeight: "600" }}>
          {unread > 99 ? "99+" : unread}
        </Text>
      </Pressable>
    ) : undefined;

  return (
    <SidebarRow
      icon={{ svg: MULTICA_LOGO_SVG }}
      label={unread > 0 ? t("index.client.2", { a: unread > 99 ? "99+" : unread }) : "Multica"}
      active={open}
      trailing={trailing}
      onPress={() => {
        openScreen({
          screenId: SCREEN_ID,
          params: { page: "resume" },
        });
      }}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addScreen({ id: SCREEN_ID, title: "Multica", Component: WorkbenchScreen }),
    client.addSettingsScreen({
      id: SETTINGS_ID,
      title: messages.message("index.client.3"),
      icon: { svg: MULTICA_LOGO_SVG },
      Component: ConnectionsScreen,
    }),
    client.addSidebarHeaderItem({
      id: "multica-sidebar",
      title: "Multica",
      Component: WorkbenchSidebarRow,
    }),
    client.addCommandCenterItem({
      id: "multica-open",
      title: messages.message("index.client.4"),
      icon: { svg: MULTICA_LOGO_SVG },
      keywords: ["multica", "workbench", "工作台", "issuance", "issue", "任务", "智能体", "agent"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-issues",
      title: messages.message("index.client.8"),
      icon: "ListTodo",
      keywords: ["multica", "issue", resources.en.Labels["17"], resources["zh-CN"].Labels["17"], resources.en.AgentDetail["3"], resources["zh-CN"].AgentDetail["3"]],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID, params: { page: "issues" } });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-chat",
      title: messages.message("index.client.11"),
      icon: "MessagesSquare",
      keywords: ["multica", "chat", resources.en.Nav["5"], resources["zh-CN"].Nav["5"], resources.en.Chat["5"], resources["zh-CN"].Chat["5"], resources.en.AgentDetail["23"], resources["zh-CN"].AgentDetail["23"]],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID, params: { page: "chat" } });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-docs",
      title: messages.message("index.client.docs"),
      icon: "BookOpen",
      keywords: ["multica", "docs", "knowledge", resources.en.Docs["1"], resources["zh-CN"].Docs["1"], "文档", "知识库"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID, params: { page: "docs" } });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-automation",
      title: messages.message("index.client.15"),
      icon: "Bot",
      keywords: ["multica", "autopilot", resources.en.Nav["6"], resources["zh-CN"].Nav["6"], resources.en.Automation["6"], resources["zh-CN"].Automation["6"]],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID, params: { page: "autopilot" } });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-api",
      title: messages.message("index.client.18"),
      icon: "Terminal",
      keywords: ["multica", "api", "接口", "调试", "debug", "routes"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID, params: { page: "settings", tab: "api" } });
      },
    }),
    client.addCommandCenterItem({
      id: "multica-settings",
      title: messages.message("index.client.21"),
      icon: "Settings2",
      keywords: ["multica", "settings", "设置", "connections", "连接", "server", "服务器", "api key"],
      context: "global",
      onSelect({ openSettings }) {
        openSettings(SETTINGS_ID);
      },
    }),
  ];

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
