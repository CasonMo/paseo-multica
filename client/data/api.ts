import { localizeError, t } from "../i18n/i18n";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { beginQuery, cacheFor, readQuery, useResourceVersion } from "./cache";
import { affectedResources, pageInfo, pageRequest, RefreshQueue } from "./queries";
import { refreshInboxBadge } from "./badge";
import { asList } from "../../shared/list";
export { asList };
import { apiRequestRpc } from "../../shared/contracts/rpc";
import type { z } from "zod";
import type { apiRequestInput, SessionScope } from "../../shared/contracts/rpc";

type ApiRequestInput = z.infer<typeof apiRequestInput>;

export interface ApiResponse {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
  code?: string;
  durationMs: number;
  nextCursor?: string;
}

export type ApiFn = (input: ApiRequestInput) => Promise<ApiResponse>;

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

export function useApi(scope: SessionScope | null): ApiFn {
  const rpc = useRpc(apiRequestRpc);
  const current = useRef(rpc);
  current.current = rpc;
  const api: ApiFn = useCallback(async (input: ApiRequestInput): Promise<ApiResponse> => {
    try {
      if (!scope || (input.serverId && input.serverId !== scope.serverId) ||
          (input.workspaceId && input.workspaceId !== scope.workspaceId)) {
        return { ok: false, status: 0, durationMs: 0, error: t("Data.scope") };
      }
      const result = await current.current({ ...input, ...scope });
      if (result.ok && input.method !== "GET" && !/\/(query|facets|rows|groups|preview-trigger|trigger-preview|render|models|logs)$/.test(input.path)) {
        const affected = affectedResources(input.path);
        cacheFor(api).invalidate(affected);
        if (affected.includes("inbox")) refreshInboxBadge();
      }
      const fallback = result.status === 429 ? t("Data.rate") :
        result.status === 401 || result.status === 403 ? t("Data.denied") :
        result.status === 405 || result.status === 501 ? t("Data.unsupported") : localizeError(result.error);
      return { ...result, error: fallback ?? undefined };
    } catch (cause) {
      const stale = cause instanceof Error && cause.message.includes("err.scope");
      return { ok: false, status: 0, durationMs: 0, error: t(stale ? "Data.scope" : "Data.disconnected") };
    }
  }, [scope]);
  return api;
}

export interface QueryResult<T> {
  data: T | null;
  error: string | null;
  status: number | null;
  loading: boolean;
  refreshing: boolean;
  lastUpdated: number | null;
  refresh: () => void;
  setData: (data: T | null) => void;
}

export interface QueryOptions<T> {
  query?: QueryParams;
  enabled?: boolean;
  pollMs?: number;
  select?: (data: unknown) => T;
  serverId?: string;
  workspaceId?: string;
}

/**
 * GET helper with manual refresh, optional polling and stale-response protection.
 * `key` should change whenever the caller wants a fresh request.
 */
export function useQuery<T = unknown>(
  api: ApiFn,
  path: string | null,
  options: QueryOptions<T> = {},
  key?: string,
): QueryResult<T> {
  const { query, enabled = true, pollMs, select, serverId, workspaceId } = options;
  const queryKey = JSON.stringify(query ?? {});
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path) && enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const seq = useRef(0);
  const version = useResourceVersion(api, enabled ? path : null);
  const selectRef = useRef(select);
  selectRef.current = select;
  const identity = JSON.stringify([path, queryKey, key, serverId, workspaceId, enabled]);
  const prior = useRef(identity);
  const queue = useMemo(() => new RefreshQueue(), [identity, api]);

  const run = useCallback(async (fresh: boolean) => {
    if (!path || !enabled) return;
    const current = beginQuery(api, path, seq);
    if (fresh) setRefreshing(true);
    try {
      const result = await readQuery(api, path, JSON.parse(queryKey), serverId, workspaceId, fresh);
      if (!current()) return;
      setStatus(result.status || null);
      if (result.ok) {
        const next = selectRef.current ? selectRef.current(result.data) : result.data as T;
        setData(next);
        setLastUpdated(Date.now());
        setError(null);
      } else {
        if ([401, 403, 404].includes(result.status)) setData(null);
        setError(result.error ?? t("api.1", { a: result.status }));
      }
    } catch {
      if (current()) setError(t("Data.invalid"));
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, path, enabled, queryKey, serverId, workspaceId]);

  useEffect(() => {
    if (prior.current !== identity) {
      prior.current = identity;
      setData(null);
      setError(null);
      setStatus(null);
      setLastUpdated(null);
      setLoading(Boolean(path) && enabled);
    }
    if (!enabled || !path) { setLoading(false); setRefreshing(false); }
    return () => { seq.current++; queue.clear(); };
  }, [queue, identity, enabled, path]);

  const enqueue = useCallback((fresh: boolean) => queue.run(() => run(fresh)), [queue, run]);
  useEffect(() => { void enqueue(false); }, [version, enqueue]);

  useEffect(() => {
    if (!pollMs || !path || !enabled) return;
    const timer = setInterval(() => void enqueue(true), pollMs);
    return () => clearInterval(timer);
  }, [pollMs, path, enabled, enqueue]);

  const refresh = useCallback(() => void enqueue(true), [enqueue]);

  return { data: identity === prior.current ? data : null, error, status, loading, refreshing, lastUpdated, refresh, setData };
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
}

/** offset 分页 + 瀑布流：一次只取一页、串行防请求堆积；key/查询变化时重置回第一页。 */
export function usePagedQuery<T = Record<string, unknown>>(
  api: ApiFn,
  path: string | null,
  options: { query?: QueryParams; pageSize?: number; enabled?: boolean; serverId?: string; workspaceId?: string; filter?: (item: T) => boolean; autoExhaust?: boolean; maxPages?: number; source?: ApiFn; pollMs?: number } = {},
  key?: string,
  ...listKeys: string[]
): PagedResult<T> {
  const { query, pageSize = 30, enabled = true, serverId, workspaceId, filter, autoExhaust, maxPages = 0, source = api, pollMs } = options;
  const queryKey = JSON.stringify(query ?? {});
  const keysKey = listKeys.join("|");
  const version = useResourceVersion(source, enabled ? path : null);
  const [rawItems, setRawItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(path) && enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  type Page = { items: T[]; cursor?: string; seen?: Set<string>; more: boolean; paused?: boolean };
  const page = useRef<Page>({ items: [], more: false });
  const busy = useRef(false);
  const identity = JSON.stringify([path, queryKey, key, keysKey, serverId, workspaceId, enabled, pageSize]);
  const previous = useRef(identity);
  const queue = useMemo(() => new RefreshQueue(), [identity, api, source, autoExhaust]);

  const run = useCallback(async (reset: boolean, fresh = false) => {
    if (!path || !enabled || (!reset && (busy.current || !page.current.more))) return;
    const current = beginQuery(source, path, seq);
    busy.current = true;
    const target = reset ? page.current.items.length : 0;
    if (!reset) setLoadingMore(true);
    else if (!target) setLoading(true);
    let state: Page = reset ? { items: [], more: false } : page.current;
    const seen = state.seen ?? new Set<string>();
    let pages = 0;
    try {
      do {
        const pagination = pageRequest(path, pageSize, state.items.length, state.cursor);
        const result = await readQuery(api, path, { ...JSON.parse(queryKey), ...pagination }, serverId, workspaceId, fresh, source);
        if (!current()) return;
        if (!result.ok) {
          setError(result.error ?? t("api.1", { a: result.status }));
          if ([401, 403, 404].includes(result.status)) {
            page.current = { items: [], more: false };
            setRawItems([]);
            setTotal(0);
            setHasMore(false);
          }
          return;
        }
        const list = asList<T>(result.data, ...keysKey.split("|"));
        const items = state.items.concat(list);
        const info = pageInfo(result, items.length, list.length, seen, ++pages, path);
        if (info.cursor) seen.add(info.cursor);
        state = { items, cursor: info.cursor, seen, paused: info.paused, more: info.hasMore && Object.keys(pagination).length > 0 };
        if (state.more && items.length < target) continue;
        page.current = state;
        setRawItems(items);
        setTotal(info.total);
        setHasMore(state.more);
        setError(info.paused ? t("Data.paginationPaused") : null);
      } while (state.more && (autoExhaust || state.items.length < target) && (!maxPages || pages < maxPages));
    } catch {
      if (current()) setError(t("Data.invalid"));
    } finally {
      if (current()) {
        busy.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [api, path, enabled, queryKey, pageSize, serverId, workspaceId, autoExhaust, maxPages, keysKey, source]);

  useEffect(() => {
    if (identity !== previous.current) {
      previous.current = identity;
      page.current = { items: [], more: false };
      setRawItems([]);
      setTotal(0);
      setHasMore(false);
      setError(null);
    }
    if (!enabled || !path) setLoading(false);
    setLoadingMore(false);
    return () => { seq.current++; busy.current = false; queue.clear(); };
  }, [identity, queue, enabled, path]);

  const enqueue = useCallback((fresh: boolean) => queue.run(() => run(true, fresh)), [queue, run]);
  useEffect(() => { void enqueue(false); }, [version, enqueue]);
  const refresh = useCallback(() => void enqueue(true), [enqueue]);
  useEffect(() => {
    if (!pollMs || !path || !enabled) return;
    const timer = setInterval(() => { if (!page.current.paused) refresh(); }, pollMs);
    return () => clearInterval(timer);
  }, [pollMs, enabled, path, refresh]);

  const items = identity !== previous.current ? [] : filter ? rawItems.filter(filter) : rawItems;
  const loadMore = useCallback(() => { if (!busy.current) void queue.run(() => run(false)); }, [queue, run]);
  return { items, total: filter ? items.length : total, loading, loadingMore, error, hasMore, loadMore, refresh };
}

export interface RuntimeModel {
  id: string;
  label: string;
  default?: boolean;
}

/** 运行时模型列表：InitiateListModels 发起（常命中缓存立即返回），未完成时轮询 GetModelListRequest。 */
export function useRuntimeModels(api: ApiFn, runtimeId: string | null | undefined) {
  const [models, setModels] = useState<RuntimeModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [forRuntime, setForRuntime] = useState<string | null>(null);
  useEffect(() => {
    if (!runtimeId) {
      setModels([]);
      setForRuntime(null);
      setLoading(false);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    setModels([]);
    setForRuntime(runtimeId);
    setLoading(true);
    const apply = (d: Record<string, unknown> | null) => {
      if (!d) return false;
      if (d.supported === false) {
        setModels([]);
        setLoading(false);
        return true;
      }
      const list = Array.isArray(d.models) ? (d.models as RuntimeModel[]) : null;
      if (list && list.length > 0) {
        setModels(list);
        setLoading(false);
        return true;
      }
      if (d.status === "failed" || d.status === "error") {
        setModels([]);
        setLoading(false);
        return true;
      }
      return false;
    };
    const poll = async (requestId: string) => {
      const res = await api({ method: "GET", path: `/api/runtimes/${runtimeId}/models/${requestId}` });
      if (!alive) return;
      if (res.ok && apply(res.data as Record<string, unknown>)) return;
      if (res.status === 0) {
        setLoading(false);
        return;
      }
      timer = setTimeout(() => void poll(requestId), 1500);
    };
    const start = async () => {
      const init = await api({ method: "POST", path: `/api/runtimes/${runtimeId}/models`, body: {} });
      if (!alive) return;
      if (!init.ok) {
        setLoading(false);
        return;
      }
      const d = init.data as Record<string, unknown>;
      if (apply(d)) return;
      const requestId = typeof d.id === "string" ? d.id : null;
      if (requestId) void poll(requestId);
      else setLoading(false);
    };
    void start();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, runtimeId]);
  return { models, loading, runtimeId: forRuntime };
}

export function asRecord(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
}

export function num(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return fallback;
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : fallback;
}

export function bool(value: unknown): boolean {
  return value === true || value === "true" || value === 1;
}
