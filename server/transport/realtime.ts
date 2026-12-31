import type { PluginSubscriptionContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { LiveEvent, LiveInput } from "../../shared/contracts/live";
import { verifyScope } from "./scope";

type Listener = PluginSubscriptionContext<LiveEvent>;
type Resource = NonNullable<LiveEvent["resource"]>;
type Timer = ReturnType<typeof setTimeout>;

const resources: Record<string, Resource> = {
  issue: "issues", issue_metadata: "issues", issue_attachments: "issues", issue_unread: "issues",
  issue_labels: "issues", issue_properties: "issues", issue_reaction: "issues", comment: "issues",
  reaction: "issues", subscriber: "issues", activity: "issues", pull_request: "issues", environment: "issues",
  issue_status: "issue-statuses", issue_view: "issue-views", issue_view_preference: "issue-view-preferences",
  issue_workflow: "issue-workflows", wakeup: "issue-wakeups", agent: "agents", task: "tasks",
  inbox: "inbox", project: "projects", project_resource: "projects", label: "labels", property: "properties",
  doc: "docs", doc_comment: "docs", doc_folder: "doc-folders", chat: "chat", skill: "skills", squad: "squads",
  workspace: "workspaces", member: "workspaces", account: "me", invitation: "invitations", pin: "pins",
  autopilot: "autopilots", runtime: "runtimes", vcs_connection: "integrations",
};

const entity = z.object({ workspace_id: z.string().optional(), user_id: z.string().optional() });
const frameSchema = z.object({
  type: z.string().max(64),
  workspace_id: z.string().optional(),
  payload: entity.extend({
    scope: z.string().optional(),
    id: z.string().optional(),
    task_id: z.string().optional(),
    error: z.string().optional(),
    issue: entity.optional(),
    comment: entity.optional(),
    item: entity.optional(),
  }).optional(),
});

function parseFrame(data: unknown, input: LiveInput) {
  if (typeof data !== "string" || data.length > 1_048_576) return;
  try {
    const parsed = frameSchema.safeParse(JSON.parse(data));
    if (!parsed.success) return;
    const { type, payload } = parsed.data;
    if ([parsed.data, payload, payload?.issue, payload?.comment, payload?.item].some(
      item => item?.workspace_id !== undefined && item.workspace_id !== input.workspaceId,
    )) return;
    if (type.startsWith("inbox:") && [payload, payload?.item].some(
      item => item?.user_id !== undefined && item.user_id !== input.userId,
    )) return;
    return parsed.data;
  } catch {
    return;
  }
}

interface Group {
  listeners: Set<Listener>;
  status?: "connected" | "offline";
  retry?: Timer;
}

function channel(input: LiveInput, verify: typeof verifyScope, dial: (url: string) => WebSocket) {
  const groups = new Map<string, Group>();
  let socket: WebSocket | undefined;
  let ready = false;
  let attempts = 0;
  let timer: Timer | undefined;
  let flush: Timer | undefined;
  const pending = new Map<Group, Set<Resource>>();

  function push(listener: Listener, event: LiveEvent) {
    if (!listener.signal.aborted) void listener.push(event).catch(() => {});
  }

  function status(group: Group, type: "connected" | "offline") {
    if (group.status === type) return;
    group.status = type;
    for (const listener of group.listeners) push(listener, { type });
  }

  function invalidate(taskId: string, resource: Resource) {
    const group = groups.get(taskId);
    if (group?.status !== "connected") return;
    const dirty = pending.get(group) ?? new Set<Resource>();
    pending.set(group, dirty.add(resource));
    flush ??= setTimeout(() => {
      flush = undefined;
      for (const [id, target] of groups) {
        for (const name of pending.get(target) ?? []) {
          const event: LiveEvent = { type: "invalidate", resource: name };
          if (id) event.id = id;
          for (const listener of target.listeners) push(listener, event);
        }
      }
      pending.clear();
    }, 150);
  }

  function reset() {
    clearTimeout(timer);
    clearTimeout(flush);
    flush = undefined;
    pending.clear();
    for (const group of groups.values()) clearTimeout(group.retry);
    ready = false;
    const previous = socket;
    socket = undefined;
    previous?.close();
  }

  function offline(retry = true) {
    reset();
    for (const group of groups.values()) status(group, "offline");
    if (!retry || !groups.size) return;
    const delay = Math.min(30_000, 1000 * 2 ** attempts++);
    timer = setTimeout(connect, delay * (0.8 + Math.random() * 0.4));
  }

  function send(type: string, payload?: object) {
    try {
      socket?.send(JSON.stringify({ type, payload }));
    } catch {
      offline();
    }
  }

  function task(type: "subscribe" | "unsubscribe", id: string) {
    if (ready && id) send(type, { scope: "task", id });
  }

  function heartbeat() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = setTimeout(offline, 10_000);
      send("ping");
    }, 25_000);
  }

  function receive(data: unknown) {
    const frame = parseFrame(data, input);
    if (!frame) return;
    const { type, payload } = frame;
    if (!ready) {
      if (type !== "auth_ack") return;
      ready = true;
      attempts = 0;
      heartbeat();
      for (const [id, group] of groups) {
        if (id) task("subscribe", id);
        else status(group, "connected");
      }
      return;
    }
    if (type === "pong") return heartbeat();
    if (!payload) return;
    if (type === "subscribe_ack" || type === "subscribe_error") {
      const id = payload.id;
      const group = id && groups.get(id);
      if (!group || payload.scope !== "task") return;
      clearTimeout(group.retry);
      if (type === "subscribe_ack") {
        status(group, "connected");
        invalidate(id, "tasks");
      } else {
        status(group, "offline");
        if (payload.error === "lookup_failed") group.retry = setTimeout(() => task("subscribe", id), 3000);
      }
      return;
    }
    const [prefix] = type.split(":");
    if (!/^[a-z_]+:[a-z_-]+$/.test(type) || !Object.hasOwn(resources, prefix)) return;
    const resource = resources[prefix];
    if (resource === "tasks" && payload.task_id) invalidate(payload.task_id, resource);
    if (type !== "task:message") invalidate("", resource);
  }

  async function connect() {
    try {
      const scope = await verify(input);
      if (!groups.size) return;
      if (!scope) return offline(false);
      const url = new URL(`${scope.server.baseUrl}/ws`);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("workspace_id", input.workspaceId);
      url.searchParams.set("task_messages", "subscribed");
      const active = dial(url.toString());
      socket = active;
      timer = setTimeout(offline, 15_000);
      active.onopen = async () => {
        const valid = await scope.current();
        if (socket !== active) return;
        if (!valid) return offline();
        send("auth", { token: scope.server.token });
      };
      active.onmessage = async event => {
        const valid = await scope.current();
        if (socket !== active) return;
        if (!valid) return offline();
        receive(event.data);
      };
      active.onerror = active.onclose = () => {
        if (socket === active) offline();
      };
    } catch {
      offline();
    }
  }

  function add(id: string, listener: Listener) {
    let group = groups.get(id);
    if (!group) {
      group = { listeners: new Set() };
      groups.set(id, group);
      if (ready && !id) group.status = "connected";
      task("subscribe", id);
    }
    group.listeners.add(listener);
    if (group.status) push(listener, { type: group.status });
  }

  function remove(id: string, listener: Listener) {
    const group = groups.get(id);
    if (group?.listeners.delete(listener) && !group.listeners.size) {
      clearTimeout(group.retry);
      groups.delete(id);
      if (groups.size) task("unsubscribe", id);
      else reset();
    }
    return !groups.size;
  }

  return { add, remove, connect, dispose() { reset(); groups.clear(); } };
}

export function createRealtime(verify = verifyScope, dial = (url: string) => new WebSocket(url)) {
  const pool = new Map<string, ReturnType<typeof channel>>();
  function subscribe(input: LiveInput, listener: Listener) {
    if (listener.signal.aborted) return;
    const key = JSON.stringify([input.serverId, input.workspaceId, input.userId, input.connectionVersion]);
    const existing = pool.get(key);
    const connection = existing ?? channel(input, verify, dial);
    pool.set(key, connection);
    const id = input.taskId ?? "";
    connection.add(id, listener);
    listener.signal.addEventListener("abort", () => {
      if (connection.remove(id, listener) && pool.get(key) === connection) pool.delete(key);
    }, { once: true });
    if (!existing) void connection.connect();
  }
  return {
    subscribe,
    dispose() {
      for (const connection of pool.values()) connection.dispose();
      pool.clear();
    },
  };
}
