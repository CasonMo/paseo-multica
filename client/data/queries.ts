import type { ApiResponse, QueryParams } from "./api";

export function resourceOf(path: string) {
  return path.replace(/^\/api\//, "").split(/[/?]/)[0];
}

const related: Record<string, string[]> = {
  comments: ["issues", "inbox"],
  issues: ["inbox", "issue-views", "projects", "agent-task-snapshot", "working-agents"],
  "doc-folders": ["docs"],
  docs: ["inbox", "doc-folders"],
  tasks: ["issues", "inbox", "agent-task-snapshot", "working-agents", "agents", "dashboard"],
  agents: ["working-agents", "agent-task-snapshot"],
  properties: ["issues", "issue-views"],
  "issue-statuses": ["issues", "issue-workflows"],
  projects: ["issues"],
  "issue-views": ["issue-view-preferences"],
  "issue-view-preferences": ["issue-views"],
  labels: ["issues"],
  chat: ["agent-task-snapshot"],
};

export function affectedResources(path: string) {
  const resource = resourceOf(path);
  return [resource, ...(Object.hasOwn(related, resource) ? related[resource] : [])];
}

export function queryKey(path: string, query: QueryParams = {}) {
  return JSON.stringify([path, Object.keys(query).sort().map(name => [name, query[name]])]);
}

export class RefreshQueue {
  private active = false;
  private next?: () => Promise<void>;

  async run(load: () => Promise<void>) {
    if (this.active) {
      this.next = load;
      return;
    }
    this.active = true;
    try {
      let pending: typeof load | undefined = load;
      while (pending) {
        this.clear();
        await pending();
        pending = this.next;
      }
    } finally {
      this.active = false;
    }
  }

  clear() {
    this.next = undefined;
  }
}

interface Entry {
  resource: string;
  result: Promise<ApiResponse>;
  until: number;
}

export class QueryCache {
  private entries = new Map<string, Entry>();
  private revisions = new Map<string, number>();
  private listeners = new Map<string, Set<() => void>>();

  read(resource: string, key: string, request: () => Promise<ApiResponse>, fresh = false) {
    const entry = this.entries.get(key);
    if (entry && (entry.until === Infinity || (!fresh && entry.until > Date.now()))) return entry.result;
    const next = { resource, result: request(), until: Infinity };
    this.entries.set(key, next);
    const finish = (result?: ApiResponse) => {
      if (this.entries.get(key) !== next) return;
      if (!result?.ok || ["tokens", "me", "apps"].includes(resource)) this.entries.delete(key);
      else next.until = Date.now() + 4000;
      if (this.entries.size > 80) {
        for (const [cacheKey, item] of this.entries) {
          if (item.until !== Infinity) this.entries.delete(cacheKey);
          if (this.entries.size <= 64) break;
        }
      }
    };
    next.result.then(finish, () => finish());
    return next.result;
  }

  version(resource: string) {
    return this.revisions.get(resource) ?? 0;
  }

  listen(resource: string, callback: () => void) {
    const listeners = this.listeners.get(resource) ?? new Set();
    this.listeners.set(resource, listeners);
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (!listeners.size) this.listeners.delete(resource);
    };
  }

  invalidate(resources?: string[]) {
    const changed = new Set(resources ?? this.listeners.keys());
    for (const [key, entry] of this.entries) {
      if (resources && !changed.has(entry.resource)) continue;
      changed.add(entry.resource);
      this.entries.delete(key);
    }
    for (const resource of changed) {
      this.revisions.set(resource, this.version(resource) + 1);
      for (const notify of this.listeners.get(resource) ?? []) notify();
    }
  }
}

const cursorOnly = /^\/api\/agents\/[^/]+\/tasks$/;

export function pageRequest(path: string, limit: number, offset: number, cursor?: string) {
  if (/^\/api\/(inbox(?:\/snoozed|\/archived)?|chat\/sessions)$/.test(path)) return {};
  if (cursorOnly.test(path) || cursor) return cursor ? { limit, before: cursor } : { limit };
  return { limit, offset };
}

const maxPagesPerRun = 100;

export function pageInfo(
  result: Pick<ApiResponse, "data" | "nextCursor">, loaded: number, size: number, seen: ReadonlySet<string> = new Set(), pages = 1, path = "",
) {
  const envelope = result.data as { total?: unknown; next_cursor?: unknown } | null;
  const total = typeof envelope?.total === "number" && Number.isSafeInteger(envelope.total)
    ? Math.max(loaded, envelope.total) : loaded;
  const raw = result.nextCursor ?? envelope?.next_cursor;
  const cursor = typeof raw === "string" && raw.length <= 4096 && raw.trim() && !/[\x00-\x1f\x7f]/.test(raw)
    && !seen.has(raw) ? raw : undefined;
  const more = size > 0 && (cursor !== undefined || loaded < total);
  const paused = (raw != null && !cursor) || (more && (pages >= maxPagesPerRun || (!cursor && (seen.size > 0 || cursorOnly.test(path)))));
  return { total, hasMore: more && !paused, cursor: paused ? undefined : cursor, paused };
}
