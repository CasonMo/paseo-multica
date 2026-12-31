import { createExecutionService, limitComments } from "../services/execution";
import { Buffer } from "node:buffer";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import {
  apiRequestRpc,
  capabilitiesRpc,
  attachmentUploadRpc,
  bootstrapRpc,
  connectionTestOutput,
  connectionsActivateRpc,
  connectionsListRpc,
  connectionsRemoveRpc,
  connectionsSaveRpc,
  connectionsTestRpc,
  docCollaborationRpc,
  inboxBadgeRpc,
  preferencesSaveRpc,
  sessionScope,
  workspaceSelectRpc,
} from "../../shared/contracts/rpc";
import { checkDocCollaboration, normalizeBaseUrl, probeConnection, requestMultica, uploadMulticaFile } from "../transport/http";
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
} from "../connections/store";

export function createHandlers() {
  const accounts = new Map<string, { userId: string; version: string; workspaces: Set<string> } | null>();
  const probes = new Map<string, ReturnType<typeof probeConnection>>();
  const resolveScope = async (input: RpcInput<typeof capabilitiesRpc>, write = false) => {
    if (write && !sessionScope.safeParse(input).success) throw new Error("err.scope");
    let server = await resolveServer(input.serverId);
    if ((input.connectionVersion && input.connectionVersion !== server.updatedAt) ||
        (input.workspaceId && input.workspaceId !== server.workspaceId)) throw new Error("err.scope");
    if (!input.userId) return server;
    if (!accounts.has(server.id) && sessionScope.safeParse(input).success) {
      const restored = await bootstrap({ serverId: server.id });
      if (restored.error) throw new Error(restored.error);
      server = await resolveServer(server.id);
    }
    const account = accounts.get(server.id);
    if (!account || account.userId !== input.userId || account.version !== server.updatedAt ||
        (input.connectionVersion && account.version !== input.connectionVersion) ||
        (input.workspaceId && (input.workspaceId !== server.workspaceId || !account.workspaces.has(input.workspaceId)))) {
      throw new Error("err.scope");
    }
    return server;
  };

  const capabilities = async (input: RpcInput<typeof capabilitiesRpc>): Promise<RpcOutput<typeof capabilitiesRpc>> => {
    const server = await resolveScope(input);
    const result = await requestMultica({ server, method: "GET", path: "/api/config", timeoutMs: 8000 });
    const data = result.data && typeof result.data === "object" ? result.data as Record<string, unknown> : {};
    const features: Record<string, boolean> = {};
    for (const name of ["issue_blockers_supported", "issue_create_properties_supported",
      "issue_auto_title_supported", "vcs_integration_available", "local_worktree_supported", "webhook_payload_conditions_supported"]) {
      if (typeof data[name] === "boolean") features[name] = data[name];
    }
    return {
      available: result.ok,
      version: typeof data.server_version === "string" ? data.server_version.slice(0, 60) : null,
      features,
    };
  };

  const docCollaboration = async (
    input: RpcInput<typeof docCollaborationRpc>,
  ): Promise<RpcOutput<typeof docCollaborationRpc>> => {
    if (!input.confirmed) throw new Error("err.scope");
    return checkDocCollaboration(await resolveScope(input, true), input.docId);
  };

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
    const stored = input.id ? await resolveServer(input.id) : null;
    if (stored && input.connectionVersion && stored.updatedAt !== input.connectionVersion) throw new Error("err.scope");
    if (stored && stored.baseUrl !== baseUrl && !token) throw new Error("err.destination_key_required");
    if (input.workspaceId) {
      const checked = await test({ id: input.id, baseUrl, token });
      if (!checked.ok) throw new Error(checked.error || "err.connect_failed");
      if (!checked.workspaces?.some(item => item.id === input.workspaceId)) throw new Error("err.scope");
    }
    const view = await saveConnection({ id: input.id, name, baseUrl, token: token || undefined,
      connectionVersion: stored?.updatedAt }, input.workspaceId ?? undefined);
    if (stored) accounts.delete(stored.id);
    return view;
  };

  const test = async (
    input: RpcInput<typeof connectionsTestRpc>,
  ): Promise<RpcOutput<typeof connectionsTestRpc>> => {
    const stored = input.id || !input.baseUrl?.trim() ? await resolveServer(input.id) : null;
    const baseUrl = normalizeBaseUrl(input.baseUrl?.trim() || stored?.baseUrl || "");
    if (stored && stored.baseUrl !== baseUrl && !input.token?.trim()) {
      return { ok: false, error: "err.destination_key_required" };
    }
    const token = input.token?.trim() || stored?.token;
    if (!token) return { ok: false, error: "err.no_token" };
    const result = await probeConnection({
      id: "probe", updatedAt: "", name: "probe", baseUrl, token,
      workspaceId: null, workspaceSlug: null, allowInternal: false,
    });
    return connectionTestOutput.parse(result);
  };

  const bootstrap = async (
    input: RpcInput<typeof bootstrapRpc>,
  ): Promise<RpcOutput<typeof bootstrapRpc>> => {
    const server = await resolveServer(input.serverId);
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
    const key = JSON.stringify([server.id, server.updatedAt]);
    const pending = probes.get(key) ?? probeConnection(server).finally(() => probes.delete(key));
    probes.set(key, pending);
    const probe = await pending;
    if (!probe.ok) {
      const view = await readConnections();
      if (!view.servers.some(item => item.id === server.id && item.updatedAt === server.updatedAt)) throw new Error("err.scope");
      if (probe.error === "err.http_status 401" || probe.error === "err.http_status 403") accounts.set(server.id, null);
      return {
        server: view.servers.find((item) => item.id === server.id) ?? null,
        user: null,
        workspaces: [],
        error: probe.error ?? "err.connect_failed",
        fetchedAt,
      };
    }
    const workspaces = probe.workspaces ?? [];
    const current = workspaces.find(workspace => workspace.id === server.workspaceId) ?? workspaces[0];
    if ((current?.id ?? null) !== server.workspaceId || (current?.slug ?? null) !== server.workspaceSlug) {
      await updateWorkspaceMeta(server.id, current?.id ?? null, current?.slug ?? null, server.updatedAt);
    }
    const view = await readConnections();
    const selected = view.servers.find((item) => item.id === server.id);
    if (!selected || selected.updatedAt !== server.updatedAt) throw new Error("err.scope");
    if (probe.user) accounts.set(server.id, {
      userId: probe.user.id, version: server.updatedAt, workspaces: new Set(workspaces.map(item => item.id)),
    });
    return {
      server: selected,
      user: probe.user ?? null,
      workspaces,
      error: null,
      fetchedAt,
    };
  };

  const request = async (
    input: RpcInput<typeof apiRequestRpc>,
  ): Promise<RpcOutput<typeof apiRequestRpc>> => {
    const write = input.method !== "GET";
    const server = await resolveScope(input, write);
    const path = input.path.split("?")[0];
    const workspace = /^\/api\/workspaces\/([^/]+)/.exec(path)?.[1];
    if (write && workspace && workspace !== input.workspaceId) throw new Error("err.scope");
    if (input.method === "POST" && path.startsWith("/api/tokens")) {
      return { ok: false, status: 403, error: "err.blocked_route", durationMs: 0 };
    }
    const result = await requestMultica({
      server, method: input.method, path: input.path, query: input.query, body: input.body,
    });
    if (result.ok && /^\/api\/issues\/[^/]+\/pinned-comments$/.test(path)) {
      return { ...result, data: limitComments(result.data) };
    }
    return result;
  };

  const uploadAttachment = async (
    input: RpcInput<typeof attachmentUploadRpc>,
  ): Promise<RpcOutput<typeof attachmentUploadRpc>> => {
    const server = await resolveScope(input, true);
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
      workspaceId: input.workspaceId,
    });
  };

  const selectWorkspaceHandler = async (
    input: RpcInput<typeof workspaceSelectRpc>,
  ): Promise<RpcOutput<typeof workspaceSelectRpc>> => {
    if (!accounts.has(input.serverId)) await bootstrap({ serverId: input.serverId });
    const account = accounts.get(input.serverId);
    if (!account || (input.connectionVersion && input.connectionVersion !== account.version) ||
        (input.workspaceId && !account.workspaces.has(input.workspaceId))) throw new Error("err.scope");
    const result = await selectWorkspace(input.serverId, input.workspaceId, account.version);
    accounts.delete(input.serverId);
    return result;
  };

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
  ): Promise<RpcOutput<typeof connectionsRemoveRpc>> => {
    const view = await removeConnection(input.id);
    accounts.delete(input.id);
    return view;
  };

  const activate = async (
    input: RpcInput<typeof connectionsActivateRpc>,
  ): Promise<RpcOutput<typeof connectionsActivateRpc>> => activateConnection(input.id);

  const listHandler = async (
    _input: RpcInput<typeof connectionsListRpc>,
  ): Promise<RpcOutput<typeof connectionsListRpc>> => list();

  return {
    list: listHandler,
    save,
    remove,
    activate,
    test,
    bootstrap,
    capabilities,
    docCollaboration,
    request,
    uploadAttachment,
    selectWorkspace: selectWorkspaceHandler,
    preferences,
    inboxBadge,
    ...createExecutionService(resolveScope),
  };
}
