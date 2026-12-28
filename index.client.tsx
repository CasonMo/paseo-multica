import { t, messages } from "./client/workbench/i18n";
import { resources } from "./client/workbench/i18n-resources";
import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
  PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { MULTICA_LOGO_SVG } from "./client/workbench/Logo";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import { WorkbenchProvider, type PageKey } from "./client/workbench/context";
import { useInboxBadgeVersion } from "./client/workbench/badge";
import { Shell } from "./client/workbench/Shell";
import { SettingsPage } from "./client/workbench/pages/Settings";
import { MulticaBoardPanel } from "./client/workbench/WorkspaceBoardPanel";
import { inboxBadgeRpc } from "./shared/contracts";

const SCREEN_ID = "multica";
const SETTINGS_ID = "multica-connections";

const PAGE_KEYS: PageKey[] = [
  "overview",
  "issues",
  "issue",
  "docs",
  "projects",
  "inbox",
  "labels",
  "workflows",
  "team",
  "chat",
  "autopilot",
  "settings",
];

// 深链/历史参数可能用导航语义名（automation），内部页键为 autopilot
const PAGE_ALIASES: Record<string, PageKey> = { automation: "autopilot" };

function asPage(value: string | undefined): PageKey | null {
  if (!value) return null;
  if ((PAGE_KEYS as string[]).includes(value)) return value as PageKey;
  return PAGE_ALIASES[value] ?? null;
}

const LAST_SCREEN_KEY = "multica.lastScreen";
type LocalStore = { getItem(key: string): string | null; setItem(key: string, value: string): void };
function localStore(): LocalStore | null {
  return (globalThis as { localStorage?: LocalStore }).localStorage ?? null;
}
function readLastScreen(): Record<string, string> | null {
  try {
    const raw = localStore()?.getItem(LAST_SCREEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}
function writeLastScreen(params: Record<string, string>) {
  try {
    localStore()?.setItem(LAST_SCREEN_KEY, JSON.stringify(params));
  } catch {
    //  写不进去就退回到默认概览
  }
}

function WorkbenchScreen({ theme, layout, params }: PluginScreenProps) {
  const [page, setPage] = useState<PageKey>(asPage(params.page) ?? "overview");
  const [pageParams, setPageParams] = useState<Record<string, string>>(params);
  const lastParams = useRef(params);

  useEffect(() => {
    if (lastParams.current === params) return;
    lastParams.current = params;
    const next = asPage(params.page);
    if (next) {
      setPage(next);
      setPageParams(params);
    }
  }, [params]);

  const navigate = (next: PageKey, nextParams: Record<string, string> = {}) => {
    setPage(next);
    setPageParams(nextParams);
  };

  useEffect(() => {
    writeLastScreen({ page, ...pageParams });
  }, [page, pageParams]);

  return (
    <WorkbenchProvider
      theme={theme}
      compact={layout.compact}
      page={page}
      params={pageParams}
      navigate={navigate}
    >
      <Shell />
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
          params: open ? currentScreen.params : (readLastScreen() ?? { page: "overview" }),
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
    client.addWorkspacePanel({
      id: "multica-board",
      title: "Multica",
      icon: { svg: MULTICA_LOGO_SVG },
      locations: ["workspace", "explorer"],
      Component: MulticaBoardPanel,
    }),
    client.addCommandCenterItem({
      id: "multica-board-panel",
      title: messages.message("index.client.25"),
      icon: { svg: MULTICA_LOGO_SVG },
      keywords: ["multica", "board", "issues", "kanban", "доска", "задачи"],
      context: "workspace",
      onSelect({ openPanel }) {
        openPanel("multica-board");
      },
    }),
    client.addSlashCommand({
      name: "multica-board",
      description: messages.message("index.client.26"),
      argumentHint: "",
      context: "workspace",
      onSubmit({ openPanel }) {
        openPanel("multica-board");
      },
    }),
  ];

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
