import { t, errorMessage, useI18n, bindTranslation, useLocaleOverride, messagesFor } from "./i18n";
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import {
  bootstrapRpc,
  connectionsListRpc,
  workspaceSelectRpc,
  type ConnectionsView,
  type RemoteUser,
  type RemoteWorkspace,
  type ServerView,
  type UiDensity,
} from "../../shared/contracts";
import { asList, isDocumentHidden, useApi, useQuery, type ApiFn } from "./api";
import type { IssueStatusEntry } from "./model";

// Shared across all mounted panels in the same client: coalesce identical
// startup RPCs before they hit the Paseo websocket.
type BootstrapView = {
  server: ServerView | null;
  user: RemoteUser | null;
  workspaces: RemoteWorkspace[];
  error: string | null;
  fetchedAt: string;
};
let sharedConnectionsInflight: Promise<ConnectionsView> | null = null;
let sharedBootstrapInflight: Promise<BootstrapView> | null = null;

export type PageKey =
  | "overview"
  | "issues"
  | "issue"
  | "docs"
  | "projects"
  | "inbox"
  | "labels"
  | "workflows"
  | "team"
  | "chat"
  | "autopilot"
  | "settings";

export interface WorkbenchValue {
  theme: PluginTheme;
  compact: boolean;
  /** 插件面板实测宽度；两侧栏与详情右栏按它收窄，保证主内容优先。 */
  width: number;
  narrow: boolean;
  stacked: boolean;
  /** 左侧导航（图标栏文字 + 二级侧栏）是否收起，持久化到本机。 */
  navCollapsed: boolean;
  toggleNav: () => void;
  api: ApiFn;
  toast: ReturnType<typeof useToast>;
  page: PageKey;
  params: Record<string, string>;
  navigate: (page: PageKey, params?: Record<string, string>) => void;
  connections: ConnectionsView | null;
  server: ServerView | null;
  servers: ServerView[];
  user: RemoteUser | null;
  workspaces: RemoteWorkspace[];
  workspaceId: string;
  bootstrapError: string | null;
  loading: boolean;
  reloadConnections: () => Promise<void>;
  reloadBootstrap: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  statuses: IssueStatusEntry[];
  statusesLoading: boolean;
  locale: string;
  bump: number;
  invalidate: () => void;
  /** Hide the "Unassigned" placeholder/option across cards, lists and selectors. */
  hideUnassigned: boolean;
  /** Hide the Multica project name on issue cards (useful when the panel is already scoped to one project). */
  hideCardProject: boolean;
  /** Hide all "create issue" (+ New / per-column plus) buttons on the board. */
  hideNewButton: boolean;
  /** Open the issue detail in a modal over the board instead of replacing the board. */
  issuePopup: boolean;
  /** Show issue priority as a colored dot on cards. */
  priorityDots: boolean;
  /** UI density: default (unchanged), compact or dense. */
  density: UiDensity;
  /** Sign MCP-authored comments as "Agent" in red instead of the member name. */
  mcpAuthorAsAgent: boolean;
  /** Hide the avatar next to MCP-authored comments. */
  hideMcpAvatar: boolean;
  /** Maximum text lines for issue titles on cards (0 = unlimited). */
  titleLines: number;
}

const WorkbenchContext = createContext<WorkbenchValue | null>(null);

const NAV_KEY = "multica.navCollapsed";
type LocalStore = { getItem(key: string): string | null; setItem(key: string, value: string): void };
function localStore(): LocalStore | null {
  return (globalThis as { localStorage?: LocalStore }).localStorage ?? null;
}
function readNavCollapsed(): boolean {
  try {
    return localStore()?.getItem(NAV_KEY) === "1";
  } catch {
    return false;
  }
}
function writeNavCollapsed(value: boolean) {
  try {
    localStore()?.setItem(NAV_KEY, value ? "1" : "0");
  } catch {
    //  _native/隐私模式下写不进去就只保留本次会话状态
  }
}

export function useWorkbench(): WorkbenchValue {
  const value = useContext(WorkbenchContext);
  if (!value) throw new Error("useWorkbench must be used inside WorkbenchProvider");
  return value;
}

export function WorkbenchProvider({
  theme,
  compact,
  page,
  params,
  navigate,
  children,
}: {
  theme: PluginTheme;
  compact: boolean;
  page: PageKey;
  params: Record<string, string>;
  navigate: (page: PageKey, params?: Record<string, string>) => void;
  children: ReactNode;
}) {
  const api = useApi();
  const override = useLocaleOverride();
  const { locale: hostLocale, t: translate } = useI18n(messagesFor(override));
  bindTranslation((key, args) => translate(key as never, args as never));
  const locale = override === "auto" ? hostLocale : override;
  const hostToast = useToast();
  // 成功提示默认 3 秒收起，避免「已标记为已读」一类 toast 长时间停留
  const toast = useMemo<ReturnType<typeof useToast>>(
    () => ({
      show: (message, options) => hostToast.show(message, { durationMs: 3000, ...options }),
      error: (message) => hostToast.error(message),
    }),
    [hostToast],
  );
  const listRpc = useRpc(connectionsListRpc);
  const bootstrapRpcFn = useRpc(bootstrapRpc);
  const selectRpc = useRpc(workspaceSelectRpc);

  const [connections, setConnections] = useState<ConnectionsView | null>(null);
  const [remote, setRemote] = useState<{
    server: ServerView | null;
    user: RemoteUser | null;
    workspaces: RemoteWorkspace[];
    error: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [bump, setBump] = useState(0);
  const [width, setWidth] = useState(0);
  const [navCollapsed, setNavCollapsed] = useState(() => readNavCollapsed());
  const alive = useRef(true);

  const toggleNav = useCallback(() => {
    setNavCollapsed((prev) => {
      const next = !prev;
      writeNavCollapsed(next);
      return next;
    });
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const connectionsSeq = useRef(0);
  const reloadConnections = useCallback(async (silent = false) => {
    const ticket = ++connectionsSeq.current;
    try {
      let pending = sharedConnectionsInflight;
      if (!pending) {
        pending = listRpc({});
        sharedConnectionsInflight = pending;
        const cleanup = () => {
          if (sharedConnectionsInflight === pending) sharedConnectionsInflight = null;
        };
        void pending.then(cleanup, cleanup);
      }
      const next = await pending;
      if (alive.current && ticket === connectionsSeq.current) {
        setConnections((prev) => {
          if (!prev) return next;
          try {
            return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
          } catch {
            return next;
          }
        });
      }
    } catch (cause) {
      // Polling failures stay quiet; only an explicit user action surfaces a toast.
      if (alive.current && !silent) {
        toast.error(t("context.1", { a: errorMessage(cause) }));
      }
    }
  }, [listRpc, toast]);

  const bootstrapSeq = useRef(0);
  const reloadBootstrap = useCallback(async () => {
    const ticket = ++bootstrapSeq.current;
    setLoading(true);
    try {
      let pending = sharedBootstrapInflight;
      if (!pending) {
        pending = bootstrapRpcFn({}) as Promise<BootstrapView>;
        sharedBootstrapInflight = pending;
        const cleanup = () => {
          if (sharedBootstrapInflight === pending) sharedBootstrapInflight = null;
        };
        void pending.then(cleanup, cleanup);
      }
      const next = await pending;
      if (alive.current && ticket === bootstrapSeq.current) setRemote(next);
    } catch (cause) {
      if (alive.current && ticket === bootstrapSeq.current) {
        setRemote({
          server: null,
          user: null,
          workspaces: [],
          error: errorMessage(cause),
        });
      }
    } finally {
      if (alive.current && ticket === bootstrapSeq.current) setLoading(false);
    }
  }, [bootstrapRpcFn]);

  useEffect(() => {
    // Load connections and bootstrap in parallel: the panel can start rendering
    // as soon as the local connections list arrives, without waiting for the
    // network bootstrap probe.
    void reloadConnections();
    void reloadBootstrap();
  }, [reloadConnections, reloadBootstrap]);

  // Preferences are stored daemon-side; poll so toggles (or a manual edit + plugin
  // reload) reach already-mounted panels without reopening them. Skip hidden tabs
  // and stagger multiple panels to avoid a synchronized RPC burst.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offset = Math.floor(Math.random() * 600);
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        if (!alive) return;
        if (!isDocumentHidden()) void reloadConnections(true);
        schedule(4000 + Math.floor(Math.random() * 400));
      }, delay);
    };
    schedule(3500 + offset);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [reloadConnections]);

  // The polled connection view is the source of truth for the active server and
  // workspace (bootstrap is a snapshot and can lag behind a settings change made
  // in another surface). Derive the server from connections when present.
  const server = useMemo(() => {
    if (connections) {
      return (
        connections.servers.find((item) => item.id === connections.activeServerId) ??
        connections.servers[0] ??
        null
      );
    }
    return remote?.server ?? null;
  }, [connections, remote]);

  const servers = connections?.servers ?? [];
  const workspaceId = server?.workspaceId ?? "";

  // Bind every API call made by this surface to the server/workspace it is
  // actually showing. Without this, a switch elsewhere (polled every 3 s) lets
  // an old panel read/write the new active workspace through the daemon default.
  const scopedApi = useCallback<ApiFn>(
    (input) =>
      api({
        ...input,
        serverId: input.serverId ?? server?.id,
        workspaceId: input.workspaceId ?? (workspaceId || undefined),
      }),
    [api, server?.id, workspaceId],
  );

  const invalidate = useCallback(() => setBump((value) => value + 1), []);
  const contextSig = `${server?.id ?? ""}:${server?.workspaceId ?? ""}`;
  const seenContext = useRef<string>("");

  // When another surface switches the active server/workspace, refresh bootstrap
  // and invalidate queries so already-open panels do not mix old members/statuses
  // with new issues.
  useEffect(() => {
    if (!connections) return;
    if (!seenContext.current) {
      seenContext.current = contextSig;
      return;
    }
    if (seenContext.current !== contextSig) {
      seenContext.current = contextSig;
      void reloadBootstrap();
      invalidate();
    }
  }, [connections, contextSig, reloadBootstrap, invalidate]);

  const selectWorkspace = useCallback(
    async (nextWorkspaceId: string) => {
      if (!server) return;
      try {
        const next = await selectRpc({ serverId: server.id, workspaceId: nextWorkspaceId });
        if (alive.current) {
          seenContext.current = `${server.id}:${nextWorkspaceId}`;
          setConnections(next);
        }
        await reloadBootstrap();
        await reloadConnections();
        invalidate();
        const workspace = remote?.workspaces.find((item) => item.id === nextWorkspaceId);
        toast.show(t("context.2", { a: workspace?.name ?? t("context.3") }), { variant: "success" });
      } catch (cause) {
        toast.error(t("context.4", { a: cause instanceof Error ? cause.message : String(cause) }));
      }
    },
    [server, selectRpc, reloadBootstrap, reloadConnections, invalidate, remote, toast],
  );

  const statusQuery = useQuery<IssueStatusEntry[]>(
    scopedApi,
    "/api/issue-statuses",
    { enabled: Boolean(server), select: (data) => asList<IssueStatusEntry>(data, "statuses"), pollMs: 10000 },
    `${server?.id ?? ""}:${server?.workspaceId ?? ""}:${bump}`,
  );

  const value: WorkbenchValue = {
    theme,
    compact,
    width,
    narrow: width > 0 && width < 1000,
    stacked: width > 0 && width < 820,
    navCollapsed,
    toggleNav,
    api: scopedApi,
    toast,
    page,
    params,
    navigate,
    locale,
    connections,
    server,
    servers,
    user: remote?.user ?? null,
    workspaces: remote?.workspaces ?? [],
    workspaceId,
    bootstrapError: remote?.error ?? null,
    loading,
    reloadConnections,
    reloadBootstrap,
    selectWorkspace,
    statuses: statusQuery.data ?? [],
    statusesLoading: statusQuery.loading,
    bump,
    invalidate,
    hideUnassigned: connections?.hideUnassigned === true,
    hideCardProject: connections?.hideCardProject === true,
    hideNewButton: connections?.hideNewButton === true,
    issuePopup: connections?.issuePopup === true,
    priorityDots: connections?.priorityDots === true,
    density: connections?.uiDensity ?? "default",
    mcpAuthorAsAgent: connections?.mcpAuthorAsAgent === true,
    hideMcpAvatar: connections?.hideMcpAvatar === true,
    titleLines: connections?.titleLines ?? 2,
  };

  return (
    <WorkbenchContext.Provider value={value}>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {children}
      </View>
    </WorkbenchContext.Provider>
  );
}
