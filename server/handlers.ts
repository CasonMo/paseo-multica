import { Buffer } from "node:buffer";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import {
  apiRequestRpc,
  attachmentUploadRpc,
  bootstrapRpc,
  connectionTestOutput,
  connectionsActivateRpc,
  connectionsListRpc,
  connectionsRemoveRpc,
  connectionsSaveRpc,
  connectionsTestRpc,
  inboxBadgeRpc,
  issueCommentCountsRpc,
  issueInsightsRpc,
  preferencesSaveRpc,
  workspaceSelectRpc,
  taskLogRpc,
} from "../shared/contracts";
import { parseCommentCount } from "./comment-count";
import { normalizeBaseUrl, probeConnection, requestMultica, uploadMulticaFile } from "./multica";
import {
  activateConnection,
  readConnections,
  removeConnection,
  resolveServer,
  saveConnection,
  savePreferences,
  selectWorkspace,
  updateWorkspaceMeta,
  type ResolvedServer,
} from "./store";

/**
 * 评论内容裁剪预算：单条 20k、合计约 500k 字符。
 * - 20,000 字符可完整保留 1.1–1.3 万字的确认卡评论；
 * - 200 条评论最坏从 20M 字符压到约 500k，避免 8s 轮询压垮桥接；
 * - 单条上限（20k）低于客户端 HTML_PREVIEW_MAX_SOURCE（200,000）：评论内嵌的 html
 *   代码块先受 20k 评论上限约束；预览上限主要兜底需求描述/文档等未被评论裁剪的内容。
 */
const COMMENT_CONTENT_LIMIT = 20_000;
const COMMENTS_CONTENT_BUDGET = 500_000;

export function createHandlers() {
  const logInflight = new Map<string, Promise<RpcOutput<typeof taskLogRpc>>>();
  const list = async () => readConnections();

  const save = async (
    input: RpcInput<typeof connectionsSaveRpc>,
  ): Promise<RpcOutput<typeof connectionsSaveRpc>> => {
    const name = input.name.trim();
    if (!name) throw new Error("err.name_required");
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    if (!/^https?:\/\/[^/\s]+/i.test(baseUrl)) throw new Error("err.invalid_url");
    const token = input.token?.trim();
    if (token && !/^[A-Za-z0-9_\-.]{8,}$/.test(token)) throw new Error("err.invalid_token");
    // 目的地变更时禁止沿用旧 Key：旧凭据绝不能发往/留存到新服务器
    if (input.id) {
      const stored = (await readConnections()).servers.find((server) => server.id === input.id);
      if (stored && stored.baseUrl !== baseUrl && !token) {
        throw new Error("err.destination_key_required");
      }
    }
    return saveConnection({ ...input, name, baseUrl, token: token || undefined });
  };

  const test = async (
    input: RpcInput<typeof connectionsTestRpc>,
  ): Promise<RpcOutput<typeof connectionsTestRpc>> => {
    let baseUrl = input.baseUrl?.trim() ? normalizeBaseUrl(input.baseUrl) : "";
    let token = input.token?.trim() || "";
    let workspaceId: string | null = input.workspaceId?.trim() || null;
    if (input.id || !baseUrl) {
      const stored = await resolveServer(input.id);
      if (input.id && baseUrl && baseUrl !== stored.baseUrl && !token) {
        return { ok: false, error: "err.destination_key_required" };
      }
      baseUrl = baseUrl || stored.baseUrl;
      token = token || stored.token;
      workspaceId = workspaceId ?? stored.workspaceId;
    }
    if (!token) return { ok: false, error: "err.no_token" };
    const result = await probeConnection({
      id: "probe",
      name: "probe",
      baseUrl,
      token,
      workspaceId,
      workspaceSlug: null,
      allowInternal: false,
    });
    return connectionTestOutput.parse(result);
  };

  const bootstrapRun = async (
    input: RpcInput<typeof bootstrapRpc>,
    server: ResolvedServer,
  ): Promise<RpcOutput<typeof bootstrapRpc>> => {
    const fetchedAt = new Date().toISOString();
    if (!server.token) {
      const view = await readConnections();
      return {
        server: view.servers.find((item) => item.id === server.id) ?? null,
        user: null,
        workspaces: [],
        error: "err.no_token",
        fetchedAt,
      };
    }
    const probe = await probeConnection(server);
    if (!probe.ok) {
      const view = await readConnections();
      return {
        server: view.servers.find((item) => item.id === server.id) ?? null,
        user: null,
        workspaces: [],
        error: probe.error ?? "err.connect_failed",
        fetchedAt,
      };
    }
    const workspaces = probe.workspaces ?? [];
    if (workspaces.length > 0) {
      const expectedWorkspaceId = server.workspaceId;
      const current = workspaces.find((workspace) => workspace.id === expectedWorkspaceId);
      if (current) {
        if (current.slug !== server.workspaceSlug) {
          await updateWorkspaceMeta(server.id, current.id, current.slug, expectedWorkspaceId);
        }
      } else {
        const first = workspaces[0];
        await updateWorkspaceMeta(server.id, first.id, first.slug, expectedWorkspaceId);
      }
    }
    const view = await readConnections();
    return {
      server: view.servers.find((item) => item.id === server.id) ?? null,
      user: probe.user ?? null,
      workspaces,
      error: null,
      fetchedAt,
    };
  };

  const bootstrapInflight = new Map<string, Promise<RpcOutput<typeof bootstrapRpc>>>();
  const bootstrap = async (
    input: RpcInput<typeof bootstrapRpc>,
  ): Promise<RpcOutput<typeof bootstrapRpc>> => {
    // Resolve the actual server once and reuse it for both the coalescing key
    // and the bootstrap run, so an active-server switch cannot cross scopes.
    // Resolve once; a resolution error propagates as-is (no second lookup under
    // a different active connection and no fallback-key coalescing).
    const resolved = await resolveServer(input.serverId);
    const key = `${resolved.id}:${resolved.workspaceId ?? ""}`;
    const existing = bootstrapInflight.get(key);
    if (existing) return existing;
    const task = bootstrapRun(input, resolved);
    bootstrapInflight.set(key, task);
    const cleanup = () => bootstrapInflight.delete(key);
    void task.then(cleanup, cleanup);
    return task;
  };

  const requestInflight = new Map<string, Promise<RpcOutput<typeof apiRequestRpc>>>();
  const request = async (
    input: RpcInput<typeof apiRequestRpc>,
  ): Promise<RpcOutput<typeof apiRequestRpc>> => {
    const server = await resolveServer(input.serverId);
    const workspaceId = input.workspaceId === undefined ? server.workspaceId : input.workspaceId;
    const method = input.method.toUpperCase();
    const key =
      method === "GET"
        ? `${server.id}:${workspaceId ?? ""}:${input.path}:${JSON.stringify(input.query ?? {})}`
        : "";
    if (key) {
      const existing = requestInflight.get(key);
      if (existing) return existing;
    }
    const task = requestMultica({
      server,
      method: input.method,
      path: input.path,
      query: input.query,
      body: input.body,
      workspaceId,
      allowInternal: server.allowInternal,
    });
    if (key) {
      requestInflight.set(key, task);
      const cleanup = () => requestInflight.delete(key);
      void task.then(cleanup, cleanup);
    }
    return task;
  };

  const uploadAttachment = async (
    input: RpcInput<typeof attachmentUploadRpc>,
  ): Promise<RpcOutput<typeof attachmentUploadRpc>> => {
    const server = await resolveServer(input.serverId);
    const filename = input.filename.split(/[\\/]/).pop()?.trim().slice(0, 255) || "attachment";
    const contentType = input.contentType.trim() || "application/octet-stream";
    const bytes = Buffer.from(input.dataBase64, "base64");
    if (bytes.byteLength === 0) {
      return { ok: false, status: 0, error: "err.attachment_invalid", code: "attachment_invalid" };
    }
    if (bytes.byteLength > 10 * 1024 * 1024) {
      return { ok: false, status: 0, error: "err.attachment_too_large", code: "attachment_too_large" };
    }
    return uploadMulticaFile({
      server,
      file: { filename, contentType: contentType.slice(0, 200), bytes },
      workspaceId: input.workspaceId === undefined ? server.workspaceId : input.workspaceId,
    });
  };

  const selectWorkspaceHandler = async (
    input: RpcInput<typeof workspaceSelectRpc>,
  ): Promise<RpcOutput<typeof workspaceSelectRpc>> => selectWorkspace(input.serverId, input.workspaceId);

  const inboxBadge = async (): Promise<RpcOutput<typeof inboxBadgeRpc>> => {
    const fetchedAt = new Date().toISOString();
    let server: ResolvedServer;
    try {
      server = await resolveServer();
    } catch {
      return { count: 0, serverId: null, workspaceId: null, error: null, fetchedAt };
    }
    const base = { serverId: server.id, workspaceId: server.workspaceId, fetchedAt };
    if (!server.token) return { ...base, count: 0, error: null };
    const result = await requestMultica({
      server,
      method: "GET",
      path: "/api/inbox/unread-count",
      workspaceId: server.workspaceId,
      allowInternal: server.allowInternal,
    });
    if (!result.ok) return { ...base, count: 0, error: result.error ?? "err.inbox_read" };
    const payload = result.data && typeof result.data === "object" ? (result.data as Record<string, unknown>) : {};
    const raw = typeof result.data === "number" ? result.data : Number(payload.count ?? payload.unread ?? 0);
    const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
    return { ...base, count, error: null };
  };

  const preferences = async (
    input: RpcInput<typeof preferencesSaveRpc>,
  ): Promise<RpcOutput<typeof preferencesSaveRpc>> => savePreferences(input);

  const remove = async (
    input: RpcInput<typeof connectionsRemoveRpc>,
  ): Promise<RpcOutput<typeof connectionsRemoveRpc>> => removeConnection(input.id);

  const activate = async (
    input: RpcInput<typeof connectionsActivateRpc>,
  ): Promise<RpcOutput<typeof connectionsActivateRpc>> => activateConnection(input.id);

  let listInflight: Promise<RpcOutput<typeof connectionsListRpc>> | null = null;
  const listHandler = (
    _input: RpcInput<typeof connectionsListRpc>,
  ): Promise<RpcOutput<typeof connectionsListRpc>> => {
    if (listInflight) return listInflight;
    const task = list().finally(() => {
      if (listInflight === task) listInflight = null;
    });
    listInflight = task;
    return task;
  };

  const issueInsights = async (
    input: RpcInput<typeof issueInsightsRpc>,
  ): Promise<RpcOutput<typeof issueInsightsRpc>> => {
    const server = await resolveServer(input.serverId);
    const workspaceId = input.workspaceId === undefined ? server.workspaceId : input.workspaceId;
    type Part = { ok: boolean; data: unknown };
    const call = async (path: string): Promise<Part> => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeout = new Promise<Part>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, data: null }), 12000);
      });
      const fetch = requestMultica({ server, method: "GET", path, workspaceId, allowInternal: server.allowInternal, timeoutMs: 12000 })
        .then((r): Part => (r.ok ? { ok: true, data: r.data } : { ok: false, data: null }))
        .catch((): Part => ({ ok: false, data: null }));
      try {
        return await Promise.race([fetch, timeout]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    const [runsPart, usagePart, timelinePart, commentsPart] = await Promise.all([
      call(`/api/issues/${input.issueId}/task-runs?limit=200`),
      call(`/api/issues/${input.issueId}/usage`),
      call(`/api/issues/${input.issueId}/timeline?limit=200`),
      call(`/api/issues/${input.issueId}/comments?limit=200`),
    ]);
    const extractRows = (v: unknown, keys: string[]): { ok: boolean; rows: Record<string, unknown>[] } => {
      if (Array.isArray(v)) {
        return { ok: v.every((row) => !!row && typeof row === "object" && !Array.isArray(row)), rows: v as Record<string, unknown>[] };
      }
      if (v && typeof v === "object") {
        for (const key of keys) {
          const inner = (v as Record<string, unknown>)[key];
          if (Array.isArray(inner)) {
            return { ok: inner.every((row) => !!row && typeof row === "object" && !Array.isArray(row)), rows: inner as Record<string, unknown>[] };
          }
        }
      }
      return { ok: false, rows: [] };
    };
    const runsData = extractRows(runsPart.data, ["tasks", "runs"]);
    const timelineData = extractRows(timelinePart.data, ["timeline", "entries", "items"]);
    const commentsData = extractRows(commentsPart.data, ["comments", "items"]);
    const usageOk =
      usagePart.ok &&
      !!usagePart.data &&
      typeof usagePart.data === "object" &&
      !Array.isArray(usagePart.data);
    const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : v);
    const runs = runsData.rows.map((r) => ({ ...r, result: r.result && typeof r.result === "object" ? { ...r.result, output: clip((r.result as Record<string, unknown>).output, 300) } : r.result }));
    const timeline = timelineData.rows.map((e) => ({ ...e, details: e.details && typeof e.details === "object" ? { ...e.details, handoff_note: clip((e.details as Record<string, unknown>).handoff_note, 400) } : e.details }));
    let commentBudget = COMMENTS_CONTENT_BUDGET;
    const comments = commentsData.rows.map((c) => {
      if (typeof c.content !== "string") return { ...c };
      const content = c.content.slice(0, Math.min(COMMENT_CONTENT_LIMIT, commentBudget));
      commentBudget -= content.length;
      return { ...c, content };
    });
    const failed = {
      runs: !runsPart.ok || !runsData.ok,
      usage: !usagePart.ok || !usageOk,
      timeline: !timelinePart.ok || !timelineData.ok,
      comments: !commentsPart.ok || !commentsData.ok,
    };
    const failedAny = failed.runs || failed.usage || failed.timeline || failed.comments;
    return {
      runs,
      usage: usageOk ? (usagePart.data as Record<string, unknown>) : {},
      timeline,
      comments,
      failed,
      error: failedAny ? "err.insights_partial" : null,
    };
  };

  const taskLog = async (
    input: RpcInput<typeof taskLogRpc>,
  ): Promise<RpcOutput<typeof taskLogRpc>> => {
    const server = await resolveServer(input.serverId);
    const workspaceId = input.workspaceId === undefined ? server.workspaceId : input.workspaceId;
    const inflightKey = `${server.id}:${workspaceId ?? ""}:${input.taskId}`;
    // 运行中 messages 可能长轮询：同 task 的并发请求合并为一次上游 fetch，避免占满连接池
    const existing = logInflight.get(inflightKey);
    if (existing) return existing;
    const promise = (async (): Promise<RpcOutput<typeof taskLogRpc>> => {
      const result = await requestMultica({ server, method: "GET", path: `/api/tasks/${input.taskId}/messages`, workspaceId, allowInternal: server.allowInternal });
      const data = result.ok ? result.data : null;
      const raw = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).messages) ? (data as Record<string, unknown>).messages : [];
      const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);
      const messages = (raw as Record<string, unknown>[]).slice(-300).map((m) => {
        const input = (m.input ?? {}) as Record<string, unknown>;
        return {
          call_id: m.call_id,
          seq: m.seq,
          type: m.type,
          tool: m.tool,
          created_at: m.created_at,
          input: {
            command: clip(input.command, 1500),
            description: clip(input.description, 300),
            file_path: clip(input.file_path, 300),
            pattern: clip(input.pattern, 300),
          },
          output: clip(m.output, 1500),
          content: clip(m.content, 1500),
        };
      });
      return { messages: messages as Record<string, unknown>[], error: result.ok ? null : result.error ?? "err.steps_read" };
    })();
    logInflight.set(inflightKey, promise);
    const clear = () => logInflight.delete(inflightKey);
    promise.then(clear, clear);
    return promise;
  };

  // Client polls every 4s; keep TTL slightly above that so repeated polls (and
  // multiple panels) reuse cached counts without staleness. Keys include the
  // server/workspace because the same issue id never mixes across workspaces.
  const commentCountCache = new Map<string, { count: number; at: number }>();
  const commentCountRetryAt = new Map<string, number>();
  const commentCountInflight = new Map<string, Promise<number | null>>();
  const COMMENT_COUNT_TTL_MS = 5_000;
  const COMMENT_COUNT_RETRY_MS = 15_000;
  const COMMENT_COUNT_CACHE_MAX = 4_000;
  const COMMENT_COUNT_LIMIT = 2_000;
  const cacheKey = (serverId: string, workspaceId: string | null | undefined, issueId: string) =>
    `${serverId}:${workspaceId ?? ""}:${issueId}`;
  // One global outbound cap for comment-count fetches across all RPC calls.
  let commentFetchActive = 0;
  const commentFetchWaiters: Array<() => void> = [];
  const acquireCommentFetch = (): Promise<boolean> => {
    if (commentFetchActive < 4) {
      commentFetchActive++;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      commentFetchWaiters.push(() => {
        commentFetchActive++;
        resolve(true);
      });
    });
  };
  const markCommentRetry = (key: string) => {
    commentCountRetryAt.delete(key);
    commentCountRetryAt.set(key, Date.now() + COMMENT_COUNT_RETRY_MS);
    while (commentCountRetryAt.size > COMMENT_COUNT_CACHE_MAX) {
      const oldest = commentCountRetryAt.keys().next().value;
      if (oldest === undefined) break;
      commentCountRetryAt.delete(oldest);
    }
  };
  const releaseCommentFetch = () => {
    commentFetchActive--;
    commentFetchWaiters.shift()?.();
  };
  const commentCounts = async (
    input: RpcInput<typeof issueCommentCountsRpc>,
  ): Promise<RpcOutput<typeof issueCommentCountsRpc>> => {
    const server = await resolveServer(input.serverId);
    const workspaceId = input.workspaceId === undefined ? server.workspaceId : input.workspaceId;
    const counts: Record<string, number> = {};
    const missing: string[] = [];
    const seenIds = new Set<string>();
    const now = Date.now();
    for (const id of input.issueIds) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const key = cacheKey(server.id, workspaceId, id);
      const cached = commentCountCache.get(key);
      if (cached && now - cached.at < COMMENT_COUNT_TTL_MS) {
        // Touch for LRU-ish eviction order.
        commentCountCache.delete(key);
        commentCountCache.set(key, cached);
        counts[id] = cached.count;
      } else if ((commentCountRetryAt.get(key) ?? 0) > now) {
        if (cached) counts[id] = cached.count;
      } else {
        missing.push(id);
      }
    }
    const fetchOne = (id: string, key: string): Promise<number | null> => {
      const existing = commentCountInflight.get(key);
      if (existing) return existing;
      const task = (async (): Promise<number | null> => {
        await acquireCommentFetch();
        try {
          const result = await requestMultica({
            server,
            method: "GET",
            path: `/api/issues/${id}/comments`,
            query: { limit: COMMENT_COUNT_LIMIT, summary: true },
            workspaceId,
            allowInternal: server.allowInternal,
            timeoutMs: 8000,
          });
          if (!result.ok) {
            markCommentRetry(key);
            return null;
          }
          const count = parseCommentCount(result.data);
          if (count === null) {
            markCommentRetry(key);
            return null;
          }
          commentCountRetryAt.delete(key);
          return count;
        } catch {
          markCommentRetry(key);
          return null;
        } finally {
          releaseCommentFetch();
        }
      })();
      commentCountInflight.set(key, task);
      void task.finally(() => {
        if (commentCountInflight.get(key) === task) commentCountInflight.delete(key);
      });
      return task;
    };
    await Promise.all(
      missing.map(async (id) => {
        const key = cacheKey(server.id, workspaceId, id);
        const previous = commentCountCache.get(key);
        const count = await fetchOne(id, key);
        if (count === null) {
          // Do not cache transient failures as zero; keep the last known count
          // if we have one so cards don't flicker between counts.
          if (previous) counts[id] = previous.count;
          return;
        }
        counts[id] = count;
        commentCountCache.delete(key);
        commentCountCache.set(key, { count, at: Date.now() });
        if (commentCountCache.size > COMMENT_COUNT_CACHE_MAX) {
          const oldest = commentCountCache.keys().next().value;
          if (oldest !== undefined) commentCountCache.delete(oldest);
        }

      }),
    );
    return { counts };
  };

  return {
    list: listHandler,
    save,
    remove,
    activate,
    test,
    bootstrap,
    request,
    uploadAttachment,
    selectWorkspace: selectWorkspaceHandler,
    preferences,
    inboxBadge,
    issueInsights,
    issueCommentCounts: commentCounts,
    taskLog,
  };
}
