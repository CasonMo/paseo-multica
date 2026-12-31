import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import os from "node:os";
import type { ConnectionsView, SaveConnectionInput, ServerView } from "../../shared/contracts/rpc";
import { OFFICIAL_BASE_URL } from "../../shared/contracts/rpc";
import { normalizeBaseUrl } from "../transport/http";

interface StoredServer {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  workspaceId: string | null;
  workspaceSlug: string | null;
  allowInternal: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredState {
  version: 1;
  activeServerId: string | null;
  coCreateDismissed: boolean;
  servers: StoredServer[];
}

const storeDir = path.join(process.env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo"), "multica");
const storeFile = path.join(storeDir, "connections.json");

let cached: Promise<StoredState> | null = null;
let writing: Promise<unknown> = Promise.resolve();

function officialName() {
  return "Multica";
}

function environmentName() {
  return "Environment server";
}

function newId() {
  return `srv_${randomBytes(5).toString("hex")}`;
}

function maskToken(token: string) {
  if (!token) return "";
  const prefix = token.startsWith("mul_") ? "mul_" : token.slice(0, 2);
  if (token.length <= 12) return `${prefix}…`;
  return `${prefix}…${token.slice(-4)}`;
}

function seedState(): StoredState {
  const envToken = process.env.MULTICA_API_TOKEN?.trim() || "";
  const envBase = process.env.MULTICA_BASE_URL?.trim();
  const baseUrl = normalizeBaseUrl(envBase || OFFICIAL_BASE_URL);
  const now = new Date().toISOString();
  const server: StoredServer = {
    id: newId(),
    name: envBase ? environmentName() : officialName(),
    baseUrl,
    token: envToken,
    allowInternal: false,
    workspaceId: process.env.MULTICA_WORKSPACE_ID?.trim() || null,
    workspaceSlug: process.env.MULTICA_WORKSPACE_SLUG?.trim() || null,
    createdAt: now,
    updatedAt: now,
  };
  return { version: 1, activeServerId: server.id, coCreateDismissed: false, servers: [server] };
}

function coerceState(raw: unknown): StoredState {
  if (!raw || typeof raw !== "object") throw new Error("err.store");
  const input = raw as Partial<StoredState> & { allowInternal?: boolean };
  if (input.version !== undefined && input.version !== 1) throw new Error("err.store");
  const servers = Array.isArray(input.servers)
    ? input.servers
        .filter((item): item is StoredServer => !!item && typeof item === "object" && typeof (item as StoredServer).baseUrl === "string")
        .map((item) => ({
          id: typeof item.id === "string" && item.id ? item.id : newId(),
          name: typeof item.name === "string" && item.name ? item.name : officialName(),
          baseUrl: normalizeBaseUrl(item.baseUrl),
          allowInternal: item.allowInternal === true || (item.allowInternal === undefined &&
            input.allowInternal === true && !!item.id && item.id === input.activeServerId),
          token: typeof item.token === "string" ? item.token : "",
          workspaceId: typeof item.workspaceId === "string" ? item.workspaceId : null,
          workspaceSlug: typeof item.workspaceSlug === "string" ? item.workspaceSlug : null,
          createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
        }))
    : [];
  if (!Array.isArray(input.servers) || servers.length !== input.servers.length) throw new Error("err.store");
  if (new Set(servers.map(server => server.id)).size !== servers.length) throw new Error("err.store");
  if (!servers.length) return { version: 1, activeServerId: null, coCreateDismissed: input.coCreateDismissed === true, servers: [] };
  const activeServerId =
    typeof input.activeServerId === "string" && servers.some((server) => server.id === input.activeServerId)
      ? input.activeServerId
      : servers[0].id;
  return { version: 1, activeServerId, coCreateDismissed: input.coCreateDismissed === true, servers };
}

function load(): Promise<StoredState> {
  cached ??= readFile(storeFile, "utf8")
    .then(text => coerceState(JSON.parse(text)))
    .catch(cause => {
      if (cause?.code === "ENOENT") return seedState();
      cached = null;
      throw new Error("err.store");
    });
  return cached;
}

function nextVersion(before: string) {
  return new Date(Math.max(Date.now(), (Date.parse(before) || 0) + 1)).toISOString();
}

async function persist(state: StoredState) {
  const tmp = `${storeFile}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await mkdir(storeDir, { recursive: true, mode: 0o700 });
    await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600, flag: "wx" });
    await rename(tmp, storeFile);
    cached = Promise.resolve(state);
  } catch {
    await rm(tmp, { force: true }).catch(() => {});
    throw new Error("err.store");
  }
}

function mutate<T>(fn: (state: StoredState) => T | Promise<T>): Promise<T> {
  const task = writing.then(async () => {
    const state = structuredClone(await load());
    const result = await fn(state);
    await persist(state);
    return result;
  });
  writing = task.catch(() => undefined);
  return task;
}

function toView(server: StoredServer): ServerView {
  return {
    id: server.id,
    name: server.name,
    baseUrl: server.baseUrl,
    workspaceId: server.workspaceId,
    workspaceSlug: server.workspaceSlug,
    tokenConfigured: server.token.length > 0,
    tokenMasked: maskToken(server.token),
    isOfficial: server.baseUrl === OFFICIAL_BASE_URL,
    allowInternal: server.allowInternal,
    updatedAt: server.updatedAt,
  };
}

function view(state: StoredState): ConnectionsView {
  return {
    activeServerId: state.activeServerId,
    servers: state.servers.map(toView),
    allowInternal: state.servers.find(server => server.id === state.activeServerId)?.allowInternal ?? false,
    coCreateDismissed: state.coCreateDismissed,
    storePath: storeFile,
  };
}

export async function readConnections(): Promise<ConnectionsView> {
  return view(await load());
}

export interface ResolvedServer {
  updatedAt: string;
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  workspaceId: string | null;
  workspaceSlug: string | null;
  allowInternal: boolean;
}

export async function resolveServer(serverId?: string): Promise<ResolvedServer> {
  const state = await load();
  const target =
    serverId ? state.servers.find((server) => server.id === serverId) :
    state.servers.find((server) => server.id === state.activeServerId) ??
    state.servers[0];
  if (!target) throw new Error("err.no_server");
  return {
    id: target.id,
    updatedAt: target.updatedAt,
    name: target.name,
    baseUrl: target.baseUrl,
    token: target.token,
    workspaceId: target.workspaceId,
    workspaceSlug: target.workspaceSlug,
    allowInternal: target.allowInternal,
  };
}

export async function saveConnection(input: SaveConnectionInput, verifiedWorkspaceId?: string): Promise<ConnectionsView> {
  return mutate((state) => {
    const now = new Date().toISOString();
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    const existing = input.id ? state.servers.find((server) => server.id === input.id) : undefined;
    if (input.id && !existing) throw new Error("err.no_server");
    if (existing) {
      if (input.connectionVersion && existing.updatedAt !== input.connectionVersion) throw new Error("err.scope");
      const nextToken = typeof input.token === "string" ? input.token.trim() : "";
      if (baseUrl !== existing.baseUrl && !nextToken) {
        throw new Error("err.destination_key_required");
      }
      existing.name = input.name.trim() || existing.name;
      if (existing.baseUrl !== baseUrl || (nextToken && nextToken !== existing.token)) {
        existing.allowInternal = false;
        existing.workspaceId = null;
        existing.workspaceSlug = null;
      }
      existing.baseUrl = baseUrl;
      if (nextToken) existing.token = nextToken;
      if (verifiedWorkspaceId && verifiedWorkspaceId !== existing.workspaceId) {
        existing.workspaceId = verifiedWorkspaceId;
        existing.workspaceSlug = null;
      }
      existing.updatedAt = nextVersion(existing.updatedAt);
    } else {
      const server: StoredServer = {
        id: newId(),
        name: input.name.trim() || new URL(baseUrl).host,
        baseUrl,
        token: (input.token ?? "").trim(),
        workspaceId: verifiedWorkspaceId ?? null,
        allowInternal: false,
        workspaceSlug: null,
        createdAt: now,
        updatedAt: now,
      };
      state.servers.push(server);
      if (!state.activeServerId) state.activeServerId = server.id;
    }
    if (!state.activeServerId) state.activeServerId = state.servers[0]?.id ?? null;
    return view(state);
  });
}

export async function removeConnection(id: string): Promise<ConnectionsView> {
  return mutate((state) => {
    state.servers = state.servers.filter((server) => server.id !== id);
    if (state.activeServerId === id) state.activeServerId = state.servers[0]?.id ?? null;
    return view(state);
  });
}

export async function activateConnection(id: string): Promise<ConnectionsView> {
  return mutate((state) => {
    if (!state.servers.some((server) => server.id === id)) throw new Error("err.no_server");
    state.activeServerId = id;
    return view(state);
  });
}

export async function selectWorkspace(serverId: string, workspaceId: string | null, version: string): Promise<ConnectionsView> {
  return mutate((state) => {
    const server = state.servers.find((item) => item.id === serverId);
    if (!server) throw new Error("err.no_server");
    if (server.updatedAt !== version) throw new Error("err.scope");
    server.workspaceId = workspaceId;
    server.workspaceSlug = null;
    server.updatedAt = nextVersion(server.updatedAt);
    return view(state);
  });
}

export async function updateWorkspaceMeta(serverId: string, workspaceId: string | null, slug: string | null, version: string): Promise<void> {
  await mutate((state) => {
    const server = state.servers.find((item) => item.id === serverId);
    if (server && server.updatedAt === version) {
      server.workspaceId = workspaceId;
      server.workspaceSlug = slug;
    }
  });
}

export async function savePreferences(input: { serverId?: string; connectionVersion?: string; allowInternal?: boolean; coCreateDismissed?: boolean }): Promise<ConnectionsView> {
  return mutate((state) => {
    if (typeof input.allowInternal === "boolean") {
      const server = state.servers.find(item => item.id === input.serverId);
      if (!server || server.id !== state.activeServerId || server.updatedAt !== input.connectionVersion) throw new Error("err.scope");
      server.allowInternal = input.allowInternal;
    }
    if (typeof input.coCreateDismissed === "boolean") state.coCreateDismissed = input.coCreateDismissed;
    return view(state);
  });
}

export function connectionsStorePath() {
  return storeFile;
}
