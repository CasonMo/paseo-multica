import { localStore } from "../platform/storage";
import { t, errorMessage, localizeError, useI18n, bindTranslation, useLocaleOverride, messagesFor } from "../i18n/i18n";
import type { RpcOutput, PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { WorkspaceFeed } from "../data/live";
import { cacheFor } from "../data/cache";
import { refreshInboxBadge } from "../data/badge";
import { View } from "react-native";
import {
  bootstrapRpc,
  capabilitiesRpc,
  connectionsListRpc,
  workspaceSelectRpc,
  type ConnectionsView,
  type RemoteUser,
  type RemoteWorkspace,
  type ServerView,
  type SessionScope,
} from "../../shared/contracts/rpc";
import { asList, useApi, useQuery, type ApiFn } from "../data/api";
import type { IssueStatusEntry } from "../data/model";

import type { PageKey } from "./navigation";
export type { PageKey } from "./navigation";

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
  scopeKey: string;
  scope: SessionScope | null;
  live: boolean;
  offline: boolean;
  capabilities: RpcOutput<typeof capabilitiesRpc> | null;
  refresh: () => void;
  toast: ReturnType<typeof useToast>;
  page: PageKey;
  params: Record<string, string>;
  navigate: (page: PageKey, params?: Record<string, string>, options?: { full?: boolean }) => void;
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
}

const WorkbenchContext = createContext<WorkbenchValue | null>(null);

const NAV_KEY = "multica.navCollapsed";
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
  navigate: (page: PageKey, params?: Record<string, string>, options?: { full?: boolean }) => void;
  children: ReactNode;
}) {
  const [live, setLive] = useState(false);
  const [offline, setOffline] = useState(false);
  const latestBootstrap = useRef(0);
  const latestList = useRef(0);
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
  const getCapabilities = useRpc(capabilitiesRpc);
  const [detected, setDetected] = useState<{scope: string; data: RpcOutput<typeof capabilitiesRpc>} | null>(null);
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

  const reloadConnections = useCallback(async () => {
    try {
      const ticket = ++latestList.current;
      const next = await listRpc({});
      if (alive.current && latestList.current === ticket) setConnections(next);
    } catch (cause) {
      if (alive.current) {
        toast.error(t("context.1", { a: errorMessage(cause) }));
      }
    }
  }, [listRpc, toast]);

  const reloadBootstrap = useCallback(async () => {
    const ticket = ++latestBootstrap.current;
    setLoading(true);
    try {
      const next = await bootstrapRpcFn({});
      if (alive.current && ticket === latestBootstrap.current) setRemote(next);
    } catch (cause) {
      if (alive.current && ticket === latestBootstrap.current) {
        setRemote({
          server: null,
          user: null,
          workspaces: [],
          error: errorMessage(cause),
        });
      }
    } finally {
      if (alive.current && ticket === latestBootstrap.current) setLoading(false);
    }
  }, [bootstrapRpcFn]);

  useEffect(() => {
    void (async () => {
      await reloadConnections();
      await reloadBootstrap();
    })();
  }, [reloadConnections, reloadBootstrap]);

  const server = useMemo(() => {
    if (remote?.server) {
      const current = connections?.servers.find(item => item.id === remote.server?.id && item.updatedAt === remote.server.updatedAt);
      return current ? { ...remote.server, allowInternal: current.allowInternal } : remote.server;
    }
    if (!connections) return null;
    return connections.servers.find((item) => item.id === connections.activeServerId) ?? connections.servers[0] ?? null;
  }, [remote, connections]);

  const servers = connections?.servers ?? [];
  const workspaceId = server?.workspaceId ?? "";

  const userId = remote?.user?.id;
  const scopeKey = JSON.stringify([server?.id, server?.baseUrl, userId, workspaceId]);
  useEffect(() => {
    setOffline(false);
  }, [scopeKey]);
  const scope = useMemo<SessionScope | null>(() =>
    server?.tokenConfigured && userId && workspaceId && !remote?.error
      ? { serverId: server.id, workspaceId, userId, connectionVersion: server.updatedAt }
      : null, [server?.id, server?.updatedAt, server?.tokenConfigured, userId, workspaceId, remote?.error]);
  const api = useApi(scope);
  const ready = !!scope;
  useEffect(() => {
    if (!scope) return;
    let active = true;
    void getCapabilities(scope)
      .then(data => { if (active) setDetected({ scope: scopeKey + scope.connectionVersion, data }); })
      .catch(() => { if (active) setDetected(null); });
    return () => { active = false; };
  }, [scope, scopeKey, getCapabilities]);
  const refresh = useCallback(() => cacheFor(api).invalidate(), [api]);
  useEffect(() => {
    refreshInboxBadge();
  }, [scopeKey]);

  const selectWorkspace = useCallback(
    async (nextWorkspaceId: string) => {
      if (!server) return;
      try {
        const next = await selectRpc({ serverId: server.id, workspaceId: nextWorkspaceId, connectionVersion: server.updatedAt });
        if (alive.current) setConnections(next);
        await reloadBootstrap();
        await reloadConnections();
        navigate("home");
        const workspace = remote?.workspaces.find((item) => item.id === nextWorkspaceId);
        toast.show(t("context.2", { a: workspace?.name ?? t("context.3") }), { variant: "success" });
      } catch (cause) {
        toast.error(t("context.4", { a: errorMessage(cause) }));
      }
    },
    [server, selectRpc, reloadBootstrap, reloadConnections, navigate, remote, toast],
  );

  const statusQuery = useQuery<IssueStatusEntry[]>(
    api,
    "/api/issue-statuses",
    { enabled: ready, select: (data) => asList<IssueStatusEntry>(data, "statuses") },
    scopeKey,
  );

  const value: WorkbenchValue = {
    theme,
    compact: compact || (width > 0 && width < 620),
    live,
    offline,
    capabilities: ready && detected?.scope === scopeKey + server?.updatedAt ? detected.data : null,
    scopeKey,
    scope,
    refresh,
    width,
    narrow: width > 0 && width < 1020,
    stacked: compact || (width > 0 && width < 820),
    navCollapsed,
    toggleNav,
    api,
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
    bootstrapError: localizeError(remote?.error),
    loading,
    reloadConnections,
    reloadBootstrap,
    selectWorkspace,
    statuses: statusQuery.data ?? [],
    statusesLoading: statusQuery.loading,
  };

  return (
    <WorkbenchContext.Provider value={value}>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {scope && page !== "settings" ? (
          <WorkspaceFeed key={scopeKey + scope.connectionVersion} target={scope} api={api} setLive={setLive} setOffline={setOffline} />
        ) : null}
        <View key={scopeKey} style={{ flex: 1 }}>{children}</View>
      </View>
    </WorkbenchContext.Provider>
  );
}
