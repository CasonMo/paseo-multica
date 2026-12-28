import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { issueCommentCountsRpc } from "../../shared/contracts";
import { useWorkbench } from "./context";
import { isDocumentHidden } from "./api";

export function seenCommentKey(serverId: string | undefined, workspaceId: string | undefined, issueId: string): string {
  return `${serverId ?? ""}:${workspaceId ?? ""}:${issueId}`;
}

const SEEN_KEY = "multica.seenComments";

type LocalStore = { getItem(key: string): string | null; setItem(key: string, value: string): void };

function localStore(): LocalStore | null {
  return (globalThis as { localStorage?: LocalStore }).localStorage ?? null;
}

let seenMemory: Record<string, number> | null = null;

function loadSeen(): Record<string, number> {
  if (seenMemory) return seenMemory;
  try {
    const raw = localStore()?.getItem(SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, number> = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.max(0, Math.floor(value));
      }
      seenMemory = out;
      return out;
    }
  } catch {
    // ignore corrupted storage
  }
  seenMemory = {};
  return seenMemory;
}

/** Last known comment count for a scoped issue key when its detail was last opened. */
export function readSeenCommentCount(key: string): number | null {
  const value = loadSeen()[key];
  return typeof value === "number" ? value : null;
}

export function markCommentsSeen(key: string, count: number): void {
  const seen = loadSeen();
  const next = Math.max(0, Math.floor(count));
  if (seen[key] === next) return;
  seen[key] = next;
  try {
    localStore()?.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    // storage unavailable: memory map still covers this session
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Shared across hook instances (columns, split panels, detail) so identical ids
// are not refetched within the daemon TTL window.
const countCache = new Map<string, { count: number; at: number }>();
const COUNT_CACHE_TTL_MS = 4500;
const COUNT_CACHE_MAX = 4000;
const putCountCache = (key: string, count: number, at: number) => {
  countCache.delete(key);
  countCache.set(key, { count, at });
  while (countCache.size > COUNT_CACHE_MAX) {
    const oldest = countCache.keys().next().value;
    if (oldest === undefined) break;
    countCache.delete(oldest);
  }
};
const countsInflight = new Map<string, Promise<Record<string, number>>>();
const cacheKey = (serverId: string | undefined, workspaceId: string | undefined, issueId: string) =>
  `${serverId ?? ""}:${workspaceId ?? ""}:${issueId}`;

/** Fetch comment counts for a set of issues (daemon caches per issue briefly). */
export function useCommentCounts(issueIds: string[], version: number | string): Record<string, number> {
  const fetchCounts = useRpc(issueCommentCountsRpc);
  const fetchRef = useRef(fetchCounts);
  fetchRef.current = fetchCounts;
  const ctx = useWorkbench();
  const serverId = ctx.server?.id;
  const workspaceId = ctx.workspaceId;
  const key = [...new Set(issueIds)].sort().join(",");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const scopeRef = useRef("");
  const countsScopeRef = useRef("");
  const scopeSig = `${serverId ?? ""}:${workspaceId ?? ""}:${String(version)}`;

  useEffect(() => {
    const scopeChanged = scopeRef.current !== scopeSig;
    scopeRef.current = scopeSig;
    if (scopeChanged) {
      countsScopeRef.current = scopeSig;
      setCounts({});
    }
    if (!key) {
      setCounts((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    let alive = true;
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      const ids = key.split(",");
      const now = Date.now();
      const stale: string[] = [];
      const merged: Record<string, number> = {};
      for (const id of ids) {
        const ck = cacheKey(serverId, workspaceId, id);
        const cached = countCache.get(ck);
        if (cached && now - cached.at < COUNT_CACHE_TTL_MS) {
          merged[id] = cached.count;
          // refresh LRU order
          countCache.delete(ck);
          countCache.set(ck, cached);
        } else stale.push(id);
      }
      try {
        for (const part of chunk(stale, 200)) {
          const requestKey = `${serverId ?? ""}:${workspaceId ?? ""}:${part.join(",")}`;
          let pending = countsInflight.get(requestKey);
          if (!pending) {
            pending = fetchRef.current({
              issueIds: part,
              serverId,
              workspaceId: workspaceId || undefined,
            }).then((result) => ({ ...(result.counts ?? {}) }));
            countsInflight.set(requestKey, pending);
            const cleanup = () => countsInflight.delete(requestKey);
            void pending.then(cleanup, cleanup);
          }
          const got = await pending;
          const stamp = Date.now();
          for (const id of part) {
            if (typeof got[id] === "number") {
              merged[id] = got[id];
              putCountCache(cacheKey(serverId, workspaceId, id), got[id], stamp);
            } else {
              const fallback = countCache.get(cacheKey(serverId, workspaceId, id));
              if (fallback) merged[id] = fallback.count;
            }
          }
        }
        if (!alive) return;
        countsScopeRef.current = scopeSig;
        setCounts((prev) => {
          const prevKeys = Object.keys(prev);
          const nextKeys = Object.keys(merged);
          if (prevKeys.length === nextKeys.length && nextKeys.every((id) => prev[id] === merged[id])) return prev;
          return merged;
        });
      } catch {
        // keep previous counts; the next poll retries
      } finally {
        inFlight = false;
      }
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offset = Math.floor(Math.random() * 600);
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        if (!alive) return;
        if (!isDocumentHidden()) void load();
        schedule(4000 + Math.floor(Math.random() * 400));
      }, delay);
    };
    // Let the board paint first; counts can fill in shortly after.
    schedule(900 + offset);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [key, scopeSig, version, serverId, workspaceId]);

  return countsScopeRef.current === scopeSig ? counts : {};
}
