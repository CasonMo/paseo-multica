import { dedupeItemsById, itemIdOf } from "./pagination";
import { localizeError, t } from "./i18n";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequestRpc } from "../../shared/contracts";
import type { z } from "zod";
import type { apiRequestInput } from "../../shared/contracts";

type ApiRequestInput = z.infer<typeof apiRequestInput>;

export interface ApiResponse {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
  code?: string;
  durationMs: number;
}

export type ApiFn = (input: ApiRequestInput) => Promise<ApiResponse>;

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function rowSignature(item: unknown): string {
  if (item && typeof item === "object") {
    const row = item as Record<string, unknown>;
    if (typeof row.identifier === "string" && "status" in row && "updated_at" in row) {
      // Issue cards/list rows: compare every visible field (not the description).
      return JSON.stringify([
        row.id,
        row.identifier,
        row.title,
        row.status,
        row.status_name,
        row.status_category,
        row.priority,
        row.assignee_type,
        row.assignee_id,
        row.project_id,
        row.parent_issue_id,
        row.due_date,
        row.start_date,
        row.stage,
        row.labels,
        row.updated_at,
      ]);
    }
    if (typeof row.id === "string" || typeof row.id === "number") {
      return JSON.stringify(row);
    }
  }
  return JSON.stringify(item);
}

function sameRows<T>(a: T[], b: T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (rowSignature(a[i]) !== rowSignature(b[i])) return false;
  }
  return true;
}

/** Pause background polling while the document/tab is hidden. */
export function isDocumentHidden(): boolean {
  const doc = (globalThis as { document?: { visibilityState?: string } }).document;
  return doc?.visibilityState === "hidden";
}

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

const apiGetInflight = new Map<string, Promise<ApiResponse>>();
const apiIds = new WeakMap<object, number>();
let nextApiId = 0;
function apiIdOf(api: ApiFn): number {
  let id = apiIds.get(api as unknown as object);
  if (id === undefined) {
    id = ++nextApiId;
    apiIds.set(api as unknown as object, id);
  }
  return id;
}

export function useApi(): ApiFn {
  const rpc = useRpc(apiRequestRpc) as unknown as ApiFn;
  // RPC 通道异常（如插件重载瞬间 Plugin is not available）转为 ok:false，避免调用方静默失败
  return useCallback(
    async (input: ApiRequestInput): Promise<ApiResponse> => {
      const method = input.method.toUpperCase();
      const inflightKey =
        method === "GET"
          ? `${apiIdOf(rpc)}:${input.serverId ?? ""}:${input.workspaceId ?? ""}:${input.path}:${JSON.stringify(input.query ?? {})}`
          : "";
      if (inflightKey) {
        const existing = apiGetInflight.get(inflightKey);
        if (existing) return existing;
      }
      const task = (async (): Promise<ApiResponse> => {
        try {
          const result = await rpc(input);
          return { ...result, error: localizeError(result.error) ?? undefined };
        } catch (cause) {
          return { ok: false, status: 0, durationMs: 0, error: localizeError(cause instanceof Error ? cause.message : String(cause)) ?? String(cause) };
        }
      })();
      if (inflightKey) {
        apiGetInflight.set(inflightKey, task);
        const cleanup = () => apiGetInflight.delete(inflightKey);
        void task.then(cleanup, cleanup);
      }
      return task;
    },
    [rpc],
  );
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
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const manualRefresh = useRef(false);
  const pendingReset = useRef(false);
  const dataRef = useRef<T | null>(null);
  const hasLoadedRef = useRef(false);
  const runRef = useRef<(isManual: boolean, force?: boolean) => Promise<void>>(async () => undefined);
  const selectRef = useRef(select);
  selectRef.current = select;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const scopeSig = `${path ?? ""}|${queryKey}|${serverId ?? ""}|${workspaceId ?? ""}|${enabled}`;
  const scopeRef = useRef(scopeSig);
  const apiScopeRef = useRef(api);
  const scopeToken = `${scopeSig}|${apiIdOf(api)}`;
  const [resultScope, setResultScope] = useState<string | null>(null);
  const liveScopeRef = useRef(scopeToken);
  liveScopeRef.current = scopeToken;

  const run = useCallback(
    async (isManual: boolean, force = false) => {
      if (!mounted.current || !path || !enabled) return;
      // 慢接口（如运行中 messages 长轮询）时跳过本轮自动轮询，避免请求堆积堵死 RPC 通道
      if (inFlight.current) {
        if (isManual || force) pendingReset.current = true;
        return;
      }
      inFlight.current = true;
      const ticket = ++seq.current;
      const ticketScope = scopeToken;
      if (isManual) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);
      try {
        const parsed = JSON.parse(queryKey) as QueryParams;
        const result = await api({
          method: "GET",
          path,
          query: parsed as ApiRequestInput["query"],
          serverId,
          workspaceId,
        });
        if (!mounted.current || ticket !== seq.current) return;
        setStatus(result.status || null);
        if (result.ok) {
          const next = selectRef.current ? selectRef.current(result.data) : (result.data as T);
          const changed = !hasLoadedRef.current || !sameJson(dataRef.current, next);
          if (changed) {
            dataRef.current = next;
            hasLoadedRef.current = true;
            setData(next);
            setLastUpdated(Date.now());
          }
          if (liveScopeRef.current === ticketScope) {
            setResultScope(ticketScope);
            setError(null);
          }
        } else {
          if (liveScopeRef.current === ticketScope) {
            setResultScope(ticketScope);
            setError(result.error ?? t("api.1", { a: result.status }));
          }
        }
      } catch (cause) {
        if (!mounted.current || ticket !== seq.current) return;
        if (liveScopeRef.current === ticketScope) {
          setResultScope(ticketScope);
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        inFlight.current = false;
        if (pendingReset.current) {
          pendingReset.current = false;
          if (mounted.current) void runRef.current(manualRefresh.current, true);
          manualRefresh.current = false;
        } else if (mounted.current && ticket === seq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, path, enabled, queryKey, serverId, workspaceId, scopeToken],
  );
  runRef.current = run;

  useEffect(() => {
    // Invalidate any older in-flight response immediately; clear state only
    // when the scope changed (not for a local invalidate/bump of the same scope).
    seq.current++;
    const scopeChanged = scopeRef.current !== scopeSig || apiScopeRef.current !== api;
    scopeRef.current = scopeSig;
    apiScopeRef.current = api;
    if (scopeChanged) {
      dataRef.current = null;
      hasLoadedRef.current = false;
      setData(null);
      setError(null);
      setStatus(null);
      setLastUpdated(null);
      setRefreshing(false);
    }
    if (!path || !enabled) {
      pendingReset.current = false;
      setLoading(false);
      return;
    }
    if (scopeChanged) setLoading(true);
    void run(manualRefresh.current, true);
    manualRefresh.current = false;
  }, [run, key, scopeSig]);

  useEffect(() => {
    if (!pollMs || !path || !enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offset = Math.floor(Math.random() * 500);
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        if (!alive) return;
        if (!isDocumentHidden()) void run(false);
        schedule(pollMs + Math.floor(Math.random() * 300));
      }, delay);
    };
    schedule(pollMs + offset);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [pollMs, path, enabled, run]);

  const refresh = useCallback(() => {
    manualRefresh.current = true;
    void run(true, true);
  }, [run]);

  const scopeValid = resultScope === scopeToken;
  return {
    data: scopeValid ? data : null,
    error: scopeValid ? error : null,
    status: scopeValid ? status : null,
    loading: scopeValid ? loading : Boolean(path) && enabled,
    refreshing: scopeValid ? refreshing : false,
    lastUpdated: scopeValid ? lastUpdated : null,
    refresh,
    setData,
  };
}

export interface PagedResult<T> {
  items: T[];
  resultKey: string | null;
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
  options: { query?: QueryParams; pageSize?: number; enabled?: boolean; serverId?: string; workspaceId?: string; filter?: (item: T) => boolean; autoExhaust?: boolean; pollMs?: number; initialDelayMs?: number } = {},
  key?: string,
  ...listKeys: string[]
): PagedResult<T> {
  const { query, pageSize = 30, enabled = true, serverId, workspaceId, filter, autoExhaust, pollMs, initialDelayMs = 0 } = options;
  const queryKey = JSON.stringify(query ?? {});
  const keysKey = listKeys.join("|");
  const keysRef = useRef(listKeys);
  keysRef.current = listKeys;
  const [rawItems, setRawItems] = useState<T[]>([]);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [resultScope, setResultScope] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(Boolean(path) && enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const inFlight = useRef(false);
  const pendingReset = useRef(false);
  const mounted = useRef(true);
  const itemsRef = useRef(rawItems);
  itemsRef.current = rawItems;
  const nextOffsetRef = useRef(0);
  const pagedScopeToken = `${path ?? ""}|${queryKey}|${serverId ?? ""}|${workspaceId ?? ""}|${enabled}|${apiIdOf(api)}`;
  const pagedScopeLiveRef = useRef(pagedScopeToken);
  pagedScopeLiveRef.current = pagedScopeToken;
  const exhaustTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  type RunMode = "reset" | "more" | "poll";
  const runRef = useRef<(mode: RunMode) => Promise<void>>(async () => undefined);

  const run = useCallback(
    async (mode: RunMode) => {
      if (!path || !enabled || inFlight.current) return;
      inFlight.current = true;
      const ticket = ++seq.current;
      const ticketScope = pagedScopeToken;
      if (mode === "reset") setLoading(true);
      else if (mode === "more") setLoadingMore(true);
      try {
        const parsed = JSON.parse(queryKey) as QueryParams;
        const fetchPage = (offset: number, limit: number) =>
          api({
            method: "GET",
            path,
            query: { ...parsed, limit, offset },
            serverId,
            workspaceId,
          });
        if (mode === "poll") {
          // Re-fetch the whole loaded range page by page so moved/deleted rows
          // disappear and the next loadMore offset stays server-aligned.
          const previous = itemsRef.current;
          // Refresh exactly the same number of loaded pages (bounded range).
          // New rows at the top push old tail rows to the next page, which
          // loadMore will fetch; deleted/moved rows disappear without reading
          // the whole collection.
          const targetPages = Math.max(1, Math.ceil(previous.length / pageSize));
          const prevIds = new Set(previous.map(itemIdOf).filter((id): id is string => Boolean(id)));
          const collected: T[] = [];
          let lastTotal: number | null = null;
          let lastFullPage = false;
          let errorMsg: string | null = null;
          let offset = 0;
          for (let page = 0; page < targetPages; page++) {
            const result = await fetchPage(offset, pageSize);
            if (!mounted.current || ticket !== seq.current) return;
            if (!result.ok) {
              errorMsg = result.error ?? t("api.1", { a: result.status });
              break;
            }
            const list = asList<T>(result.data, ...keysRef.current);
            const envelope =
              result.data && typeof result.data === "object" && !Array.isArray(result.data)
                ? (result.data as Record<string, unknown>)
                : {};
            const nextTotal = Number(envelope.total ?? NaN);
            if (Number.isFinite(nextTotal)) lastTotal = nextTotal;
            collected.push(...list);
            lastFullPage = list.length >= pageSize;
            if (list.length < pageSize) break;
            if (lastTotal !== null && offset + list.length >= lastTotal) break;
            offset += pageSize;
          }
          if (!errorMsg) {
            let merged = dedupeItemsById(collected);
            const headIds = new Set(merged.map(itemIdOf).filter((id): id is string => Boolean(id)));
            const missingPrev = [...prevIds].some((id) => !headIds.has(id));
            if (missingPrev && lastFullPage && (lastTotal === null || collected.length < lastTotal)) {
              const extra = await fetchPage(collected.length, pageSize);
              if (!mounted.current || ticket !== seq.current) return;
              if (!extra.ok) {
                errorMsg = extra.error ?? t("api.1", { a: extra.status });
              } else {
                const extraList = asList<T>(extra.data, ...keysRef.current);
                const recovered = extraList.filter((item) => {
                  const id = itemIdOf(item);
                  if (id === null) return false;
                  return prevIds.has(id) && !headIds.has(id);
                });
                if (recovered.length > 0) merged = dedupeItemsById([...merged, ...recovered]);
              }
            }
            if (errorMsg) {
              // Keep previous rows/offset when the recovery page failed so the
              // next poll can retry instead of truncating the loaded list.
              setError(errorMsg);
              setResultKey(key ?? null);
              if (pagedScopeLiveRef.current === ticketScope) setResultScope(ticketScope);
            } else {
              const fresh = merged;
              nextOffsetRef.current = collected.length;
              const same = sameRows(itemsRef.current, fresh);
              if (!same) {
                itemsRef.current = fresh;
                setRawItems(fresh);
              }
              const nextTotal = lastTotal ?? fresh.length + (lastFullPage ? 1 : 0);
              setTotal((prev) => (prev === nextTotal ? prev : nextTotal));
              setError(null);
              setResultKey(key ?? null);
              if (pagedScopeLiveRef.current === ticketScope) setResultScope(ticketScope);
              if (autoExhaust && lastFullPage && fresh.length > 0 && fresh.length < nextTotal) {
                if (exhaustTimerRef.current) clearTimeout(exhaustTimerRef.current);
                const startedTicket = ticket;
                exhaustTimerRef.current = setTimeout(() => {
                  if (mounted.current && seq.current === startedTicket) void runRef.current("more");
                }, 0);
              }
            }
          } else {
            setError(errorMsg);
            setResultKey(key ?? null);
            if (pagedScopeLiveRef.current === ticketScope) setResultScope(ticketScope);
          }
        } else {
          const result = await fetchPage(mode === "more" ? nextOffsetRef.current : 0, pageSize);
          if (!mounted.current || ticket !== seq.current) return;
          if (result.ok) {
            const list = asList<T>(result.data, ...keysRef.current);
            const envelope =
              result.data && typeof result.data === "object" && !Array.isArray(result.data)
                ? (result.data as Record<string, unknown>)
                : {};
            const nextTotal = Number(envelope.total ?? NaN);
            const prevUnique = itemsRef.current.length;
            const merged = mode === "more" ? dedupeItemsById([...itemsRef.current, ...list]) : dedupeItemsById(list);
            const progressed = mode !== "more" || merged.length > prevUnique;
            nextOffsetRef.current = mode === "more" ? nextOffsetRef.current + list.length : list.length;
            const same = sameRows(itemsRef.current, merged);
            if (!same) {
              itemsRef.current = merged;
              setRawItems(merged);
            }
            const serverTotal = Number.isFinite(nextTotal)
              ? nextTotal
              : merged.length + (list.length >= pageSize ? 1 : 0);
            setTotal((prev) => (prev === serverTotal ? prev : serverTotal));
            setError(null);
            setResultKey(key ?? null);
            if (pagedScopeLiveRef.current === ticketScope) setResultScope(ticketScope);
            // 计数场景：服务端无 OR 过滤时自动扫完全部页，得到完整客户端过滤计数
            if (autoExhaust && list.length > 0 && progressed && merged.length < serverTotal) {
              if (exhaustTimerRef.current) clearTimeout(exhaustTimerRef.current);
              const startedTicket = ticket;
              exhaustTimerRef.current = setTimeout(() => {
                if (mounted.current && seq.current === startedTicket) void runRef.current("more");
              }, 0);
            }
          } else {
            setError(result.error ?? t("api.1", { a: result.status }));
            setResultKey(key ?? null);
            if (pagedScopeLiveRef.current === ticketScope) setResultScope(ticketScope);
          }
        }
      } catch (cause) {
        if (mounted.current && ticket === seq.current) {
          setError(cause instanceof Error ? cause.message : String(cause));
          setResultKey(key ?? null);
        }
      } finally {
        inFlight.current = false;
        // 视图/查询在请求在途时变化：旧响应已作废，落地后立即补发重置请求，避免残留旧列表。
        // Use the latest run closure so the deferred reset uses the new query/path.
        if (pendingReset.current) {
          pendingReset.current = false;
          if (mounted.current) void runRef.current("reset");
        } else if (mounted.current && ticket === seq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [api, path, enabled, queryKey, pageSize, serverId, workspaceId, autoExhaust, key, pagedScopeToken],
  );
  runRef.current = run;

  useEffect(() => {
    seq.current++;
    pendingReset.current = false;
    nextOffsetRef.current = 0;
    setResultKey(null);
    if (!path || !enabled) {
      setLoading(false);
      setRawItems([]);
      itemsRef.current = [];
      setTotal(0);
      setError(null);
      return;
    }
    setRawItems([]);
    setTotal(0);
    setError(null);
    if (exhaustTimerRef.current) {
      clearTimeout(exhaustTimerRef.current);
      exhaustTimerRef.current = null;
    }
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    if (inFlight.current) {
      pendingReset.current = true;
      setLoading(true);
    } else if (initialDelayMs > 0) {
      setLoading(true);
      delayTimer = setTimeout(() => void run("reset"), initialDelayMs);
    } else {
      void run("reset");
    }
    return () => {
      if (delayTimer) clearTimeout(delayTimer);
    };
  }, [run, key, keysKey, initialDelayMs]);

  useEffect(() => {
    if (!pollMs || !path || !enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offset = Math.floor(Math.random() * 700);
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        if (!alive) return;
        if (!isDocumentHidden()) void runRef.current("poll");
        schedule(pollMs + Math.floor(Math.random() * 350));
      }, delay);
    };
    schedule(pollMs + offset);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [pollMs, path, enabled]);

  // 服务端不支持的过滤（如「我的工作」= 我 + 我拥有的智能体）在客户端对已扫描页过滤；
  // hasMore 仍按服务端总量推进，保证瀑布流继续扫描后续页
  const scopeValid = resultScope === pagedScopeToken;
  const visibleRaw = scopeValid ? rawItems : [];
  const items = filter ? visibleRaw.filter(filter) : visibleRaw;
  const hasMore = scopeValid && rawItems.length < total;
  const loadMore = useCallback(() => {
    if (hasMore) void run("more");
  }, [hasMore, run]);
  const refresh = useCallback(() => {
    if (inFlight.current) {
      pendingReset.current = true;
      setLoading(true);
    } else {
      void run("reset");
    }
  }, [run]);

  return {
    items,
    resultKey,
    total: scopeValid ? (filter ? items.length : total) : 0,
    loading: scopeValid ? loading : Boolean(path) && enabled,
    loadingMore: scopeValid ? loadingMore : false,
    error: scopeValid ? error : null,
    hasMore,
    loadMore,
    refresh,
  };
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
  useEffect(() => {
    if (!runtimeId) {
      setModels([]);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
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
  return { models, loading };
}

export function asList<T = Record<string, unknown>>(data: unknown, ...keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object") {
    for (const key of keys) {
      const value = (data as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value as T[];
    }
    for (const fallback of ["items", "list", "results", "data"]) {
      const value = (data as Record<string, unknown>)[fallback];
      if (Array.isArray(value)) return value as T[];
    }
  }
  return [];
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
