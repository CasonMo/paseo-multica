import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { safeResponse, validPath } from "./safety";
import { PLUGIN_VERSION } from "../../shared/version";
import { Buffer, File } from "node:buffer";
import type { ApiRequestOutput, RemoteAttachment } from "../../shared/contracts/rpc";
import { OFFICIAL_BASE_URL, remoteUserSchema, remoteWorkspaceSchema } from "../../shared/contracts/rpc";
import { findRoute, isBlockedRoute, isInternalRoute, routeMatches } from "../../shared/routes";
import type { ResolvedServer } from "../connections/store";

const REQUEST_TIMEOUT_MS = 30_000;

async function readArchive(response: Response) {
  const max = 10 * 1024 * 1024;
  if (!response.body || Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel();
    return null;
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > max) return null;
    parts.push(chunk);
  }
  const buffer = Buffer.concat(parts);
  return size > 4 && buffer.readUInt32LE(0) === 0x04034b50 ? buffer.toString("base64") : null;
}

export function normalizeBaseUrl(raw: string): string {
  let value = raw.trim();
  if (!value) return OFFICIAL_BASE_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) throw new Error("err.invalid_url");
  if (!/^https?:\/\//i.test(value)) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(value);
    value = `${local ? "http" : "https"}://${value}`;
  }
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error("err.invalid_url");
    const host = url.hostname.toLowerCase();
    if (host === "multica.ai" || host === "app.multica.ai" || host === "www.multica.ai") {
      return OFFICIAL_BASE_URL;
    }
    let pathname = url.pathname.replace(/\/+$/, "");
    pathname = pathname.replace(/\/api$/i, "");
    return `${url.protocol}//${url.host}${pathname}`;
  } catch {
    throw new Error("err.invalid_url");
  }
}

interface RequestOptions {
  server: ResolvedServer;
  method: string;
  path: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  timeoutMs?: number;
  workspaceId?: string | null;
}

function buildUrl(server: ResolvedServer, path: string, query?: Record<string, string | number | boolean>) {
  const url = new URL(`${server.baseUrl}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function authHeaders(server: ResolvedServer, workspaceId?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": `paseo-multica/${PLUGIN_VERSION}`,
  };
  if (server.token) headers.Authorization = `Bearer ${server.token}`;
  if (workspaceId) headers["X-Workspace-ID"] = workspaceId;
  return headers;
}

const revisionKey = randomBytes(32);
const variable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,255}$/);
const variables = z.record(variable, z.string());
const change = z.object({ revision: z.string().length(64), custom_env: z.record(variable, z.string().max(65536).refine(value => value !== "****").nullable()) });

const saving = new Set<string>();
const conflict = { ok: false, status: 409, error: "err.http_status 409", durationMs: 0 };

export async function requestMultica(options: RequestOptions): Promise<ApiRequestOutput> {
  const path = options.path.split("?")[0];
  if (!/^\/api\/agents\/[^/?]+\/env$/.test(path) || !validPath(options.path)) return sendRequest(options);
  const key = JSON.stringify([options.server.id, options.server.workspaceId, decodeURIComponent(path)]);
  if (options.method !== "PUT") return environmentRequest(options);
  if (saving.has(key)) return conflict;
  saving.add(key);
  try {
    return await environmentRequest(options);
  } finally {
    saving.delete(key);
  }
}

async function environmentRequest(options: RequestOptions): Promise<ApiRequestOutput> {
  const editing = options.method === "PUT";
  const input = change.safeParse(options.body);
  const denied = { ok: false, status: 403, error: "err.blocked_route", durationMs: 0 };
  if (editing ? !input.success : options.method !== "GET") return denied;
  const current = await sendRequest({ ...options, method: "GET", body: undefined }, "environment");
  if (!current.ok) return current;
  const parsed = z.object({ custom_env: variables }).safeParse(current.data);
  if (!parsed.success) return denied;
  const env = parsed.data.custom_env;
  const names = Object.keys(env).sort();
  const revision = createHmac("sha256", revisionKey)
    .update(JSON.stringify([options.server.id, options.server.updatedAt, options.path, names.map(name => [name, env[name]])]))
    .digest("hex");
  if (!editing || !input.success) return { ...current, data: { names, revision } };
  if (input.data.revision !== revision) return conflict;
  const next: Record<string, string> = Object.create(null);
  for (const [name, value] of Object.entries(input.data.custom_env)) {
    if (value === null && !Object.hasOwn(env, name)) return denied;
    next[name] = value ?? "****";
  }
  const result = await sendRequest({ ...options, body: { custom_env: next } });
  return { ...result, data: undefined };
}

export async function checkDocCollaboration(server: ResolvedServer, docId: string) {
  const result = await sendRequest({
    server, method: "POST", path: `/api/docs/${docId}/collab-ticket`, body: { state: false }, timeoutMs: 8000,
  }, "collaboration");
  if (result.ok && typeof result.data === "boolean") return result.data ? "enabled" : "disabled";
  if (result.status === 409 && result.code === "doc_too_large_for_live") return "too_large";
  if (result.status === 401 || result.status === 403) return "denied";
  if ([404, 405, 501].includes(result.status)) return "unavailable";
  return "unknown";
}

async function sendRequest(options: RequestOptions, mode: "api" | "environment" | "collaboration" = "api"): Promise<ApiRequestOutput> {
  const started = Date.now();
  const { server, method, path } = options;
  const upper = method.toUpperCase();
  // 路由白名单按端点匹配，query 不属于路由；内嵌 query 的 path 需剥离后再校验
  const routePath = path.split("?")[0];

  if (!path.startsWith("/api/")) {
    return { ok: false, status: 0, error: "err.invalid_path", code: "invalid_path", durationMs: 0 };
  }
  if (!validPath(path)) {
    return { ok: false, status: 0, error: "err.bad_path", code: "invalid_path", durationMs: 0 };
  }
  const checkCollaboration = mode === "collaboration" && upper === "POST" && /^\/api\/docs\/[\w-]+\/collab-ticket$/.test(routePath);
  if (isBlockedRoute(routePath) && !checkCollaboration) {
    return { ok: false, status: 0, error: "err.blocked_route", code: "blocked_route", durationMs: 0 };
  }
  if (!routeMatches(upper, routePath)) {
    return {
      ok: false,
      status: 0,
      error: `err.route_not_found ${upper}`,
      code: "unknown_route",
      durationMs: 0,
    };
  }
  if (isInternalRoute(routePath) && !server.allowInternal) {
    return {
      ok: false,
      status: 0,
      error: "err.internal_disabled",
      code: "internal_route",
      durationMs: 0,
    };
  }
  if (!server.token) {
    return { ok: false, status: 0, error: "err.no_token", code: "no_token", durationMs: 0 };
  }

  const headers = authHeaders(server, options.workspaceId === undefined ? server.workspaceId : options.workspaceId);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const init: RequestInit = { method: upper, headers, signal: controller.signal, redirect: "error" };
  if (options.body !== undefined && upper !== "GET") {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(buildUrl(server, path, options.query), init);
    if (response.ok && upper === "POST" && /^\/api\/squads\/[^/]+\/export$/.test(routePath)) {
      const archive = await readArchive(response);
      if (!archive) return { ok: false, status: 0, error: "err.invalid_archive", durationMs: Date.now() - started };
      return { ok: true, status: response.status, data: { dataBase64: archive }, durationMs: Date.now() - started };
    }
    const text = await response.text();
    let data: unknown = text;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    } else {
      data = null;
    }
    if (response.ok) {
      if (checkCollaboration) {
        const enabled = (data as { enabled?: unknown } | null)?.enabled;
        return { ok: true, status: response.status, data: typeof enabled === "boolean" ? enabled : null, durationMs: Date.now() - started };
      }
      const cursor = response.headers.get("X-Agent-Tasks-Next-Cursor");
      const nextCursor = cursor && cursor.length <= 4096 && safeResponse(cursor, server.token) === cursor ? cursor : undefined;
      const execution = /\/(?:tasks\/[^/]+\/messages|task-runs|active-task|agent-task-snapshot|logs)$/.test(routePath);
      const payload = mode === "environment" ? data : safeResponse(data, server.token, execution);
      const commentsTruncated = response.headers.get("X-Comments-Truncated") === "true";
      return { ok: true, status: response.status, data: payload, nextCursor, durationMs: Date.now() - started,
        ...(commentsTruncated && { commentsTruncated }) };
    }
    const payload = (data && typeof data === "object" ? data : {}) as { error?: unknown; code?: unknown; message?: unknown };
    const code = typeof payload.code === "string" && safeResponse(payload.code, server.token) === payload.code && /^[a-z0-9_.-]{1,80}$/i.test(payload.code) ? payload.code : undefined;
    return {
      ok: false, status: response.status, error: `err.http_status ${response.status}`,
      code, durationMs: Date.now() - started,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const friendly = controller.signal.aborted || /timeout|aborted/i.test(message) ? "err.timeout" : "err.unreachable";
    return { ok: false, status: 0, error: friendly, code: "network_error", durationMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export interface UploadFileResult {
  ok: boolean;
  status: number;
  attachment?: RemoteAttachment;
  error?: string;
  code?: string;
}

export async function uploadMulticaFile(options: {
  server: ResolvedServer;
  file: { filename: string; contentType: string; bytes: Uint8Array };
  workspaceId?: string | null;
  timeoutMs?: number;
}): Promise<UploadFileResult> {
  const { server, file } = options;
  if (!routeMatches("POST", "/api/upload-file")) {
    return { ok: false, status: 0, error: "err.route_not_found POST /api/upload-file", code: "unknown_route" };
  }
  if (!server.token) {
    return { ok: false, status: 0, error: "err.no_token", code: "no_token" };
  }

  const form = new FormData();
  const contentType = file.contentType || "application/octet-stream";
  form.append("file", new File([new Uint8Array(file.bytes)], file.filename, { type: contentType }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  try {
    const response = await fetch(buildUrl(server, "/api/upload-file"), {
      method: "POST",
      redirect: "error",
      headers: authHeaders(server, options.workspaceId ?? server.workspaceId),
      body: form,
      signal: controller.signal,
    });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    if (!response.ok) {
      return { ok: false, status: response.status, error: `err.http_status ${response.status}` };
    }
    data = safeResponse(data, server.token);
    const raw = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const pick = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : null);
    const attachment: RemoteAttachment = {
      id: pick("id") ?? "",
      filename: pick("filename") ?? file.filename,
      url: pick("url"),
      downloadUrl: pick("download_url") ?? pick("attachment_download_url"),
      markdownUrl: pick("markdown_url"),
    };
    if (!attachment.id) {
      return { ok: false, status: response.status, error: "err.attachment_invalid", code: "attachment_invalid" };
    }
    return { ok: true, status: response.status, attachment };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const friendly = controller.signal.aborted || /timeout|aborted/i.test(message) ? "err.timeout" : "err.unreachable";
    return { ok: false, status: 0, error: friendly, code: "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export interface ProbeResult {
  ok: boolean;
  error?: string;
  user?: { id: string; name: string; email: string; avatar_url?: string | null } | null;
  workspaces?: Array<{ id: string; name: string; slug: string; issue_prefix?: string; description?: string | null; avatar_url?: string | null }>;
}

export async function probeConnection(server: ResolvedServer): Promise<ProbeResult> {
  const me = await requestMultica({ server, method: "GET", workspaceId: null, path: "/api/me" });
  if (!me.ok) return { ok: false, error: me.error ?? `HTTP ${me.status}` };
  const workspaces = await requestMultica({ server, method: "GET", workspaceId: null, path: "/api/workspaces" });
  if (!workspaces.ok) return { ok: false, error: workspaces.error ?? "err.connect_failed" };
  const user = remoteUserSchema.safeParse(me.data);
  const spaces = remoteWorkspaceSchema.array().safeParse(workspaces.data);
  if (!user.success || !spaces.success || !user.data.id || spaces.data.some(item => !item.id)) {
    return { ok: false, error: "err.connect_failed" };
  }
  return { ok: true, user: user.data, workspaces: spaces.data };
}

/** Resolve a route's templated path into a concrete one. */
export function fillRoutePath(template: string, values: Record<string, string>): string {
  return template.replace(/\{([^/]+)\}/g, (_match, key: string) => encodeURIComponent(values[key] ?? `{${key}}`));
}

export function describeRoute(method: string, path: string): string {
  const match = findRoute(method, path);
  return match ? `${match[0]} ${match[1]}` : `${method} ${path}`;
}
