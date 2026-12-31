import assert from "node:assert/strict";
import "./resolve-ts.mjs";
import { mock } from "node:test";
import { setImmediate as settle } from "node:timers/promises";

const { multicaEvents } = await import("../shared/contracts/live.ts");
const { localRuntimeRpc } = await import("../shared/contracts/local.ts");
const { createRealtime } = await import("../server/transport/realtime.ts");
const { createLocalRuntime } = await import("../server/transport/cli.ts");
const { verifyScope } = await import("../server/transport/scope.ts");

const target = { serverId: "demo-server", workspaceId: "demo-workspace", userId: "demo-user" };
const server = {
  id: target.serverId, workspaceId: target.workspaceId, updatedAt: "demo-revision",
  baseUrl: "https://example.com/prefix", token: "<token>",
};
const lookup = async () => ({ ...server });
const probe = async () => ({ ok: true, user: { id: target.userId }, workspaces: [{ id: target.workspaceId }] });
const verify = input => verifyScope(input, lookup, probe);
const task = { ...target, taskId: "demo-task" };

for (const mismatch of [{ serverId: "unknown" }, { workspaceId: "other" }, { userId: "other" }, { connectionVersion: "old" }]) {
  assert.equal(await verify({ ...target, ...mismatch }), null);
}
assert.equal(await verifyScope(target, lookup, async () => ({ ...await probe(), workspaces: [] })), null);
assert.equal(await verifyScope(target, async () => ({ ...server, baseUrl: "https://example.com/?bad" }), probe), null);
assert.equal(multicaEvents.input.safeParse({ ...target, taskId: "../bad" }).success, false);
assert.equal(multicaEvents.event.safeParse({ type: "invalidate", payload: {} }).success, false);

function observer() {
  const controller = new AbortController();
  const events = [];
  return {
    events, signal: controller.signal, abort: () => controller.abort(),
    async push(event) { events.push(multicaEvents.event.parse(event)); },
  };
}

async function realtimeCases() {
  const sockets = [];
  function dial(url) {
    const socket = {
      url, sent: [], closed: false,
      send(text) {
        const frame = JSON.parse(text);
        if (frame.type === "auth") {
          assert.ok(frame.payload.token === server.token);
          this.sent.push({ type: "auth" });
        } else this.sent.push(frame);
      },
      message(frame) { return this.onmessage({ data: JSON.stringify(frame) }); },
      close() { this.closed = true; },
    };
    sockets.push(socket);
    return socket;
  }
  const feed = createRealtime(verify, dial);
  const main = observer();
  const first = observer();
  const second = observer();
  const invalid = observer();
  const subscription = { type: "subscribe", payload: { scope: "task", id: task.taskId } };
  const message = { type: "task:message", payload: { task_id: task.taskId, content: "ignored" } };
  assert.equal(feed.subscribe(target, main), undefined);
  feed.subscribe(task, first);
  feed.subscribe(task, second);
  feed.subscribe({ ...target, userId: "wrong" }, invalid);
  await settle();
  assert.deepEqual(invalid.events, [{ type: "offline" }]);
  assert.equal(sockets.length, 1);
  const [socket] = sockets;
  assert.ok(socket.url === "wss://example.com/prefix/ws?workspace_id=demo-workspace&task_messages=subscribed");
  await socket.onopen();
  assert.deepEqual(socket.sent, [{ type: "auth" }]);
  await socket.message({ type: "issue:created", payload: {} });
  assert.equal(main.events.length, 0);
  await socket.message({ type: "auth_ack" });
  assert.deepEqual(socket.sent[1], subscription);
  assert.equal(socket.sent.length, 2);
  assert.deepEqual(main.events, [{ type: "connected" }]);
  assert.equal(first.events.length, 0);
  await socket.message({ type: "subscribe_error", payload: { ...subscription.payload, error: "lookup_failed" } });
  mock.timers.tick(3100);
  assert.deepEqual(socket.sent[2], subscription);
  await socket.message({ type: "subscribe_ack", payload: subscription.payload });
  mock.timers.tick(200);
  assert.deepEqual(first.events, [{ type: "offline" }, { type: "connected" }, { type: "invalidate", resource: "tasks", id: task.taskId }]);
  await socket.onmessage({ data: "bad" });
  await socket.message({ type: "inbox:new", payload: { item: { workspace_id: "other" } } });
  await socket.message({ type: "inbox:read", payload: { user_id: "other" } });
  await socket.message({ type: "invalid:trigger", payload: {} });
  await socket.message({ type: "issue:deleted", payload: { workspace_id: "other" } });
  await socket.message({ type: "task:message", payload: { task_id: "wrong" } });
  mock.timers.tick(200);
  assert.equal(main.events.length, 1);
  assert.equal(first.events.length, 3);
  for (const type of ["issue:created", "comment:updated", "inbox:new", "agent:status", "task:completed"]) {
    await socket.message({ type, payload: { workspace_id: target.workspaceId, text: "ignored" } });
  }
  await socket.message(message);
  await socket.message(message);
  mock.timers.tick(200);
  assert.deepEqual(main.events.slice(1), ["issues", "inbox", "agents", "tasks"].map(resource => ({ type: "invalidate", resource })));
  assert.deepEqual(first.events, second.events);
  assert.deepEqual(first.events.slice(3), [{ type: "invalidate", resource: "tasks", id: task.taskId }]);
  first.abort();
  assert.equal(socket.sent.length, 3);
  socket.onclose();
  assert.deepEqual(second.events.at(-1), { type: "offline" });
  mock.timers.tick(1500);
  await settle();
  const next = sockets[1];
  await next.onopen();
  await next.message({ type: "auth_ack" });
  assert.deepEqual(next.sent, [{ type: "auth" }, subscription]);
  assert.deepEqual(main.events.at(-1), { type: "connected" });
  second.abort();
  assert.deepEqual(next.sent.at(-1), { ...subscription, type: "unsubscribe" });
  mock.timers.tick(25_000);
  assert.deepEqual(next.sent.at(-1), { type: "ping" });
  await next.message({ type: "pong" });
  mock.timers.tick(11_000);
  assert.equal(next.closed, false);
  main.abort();
  assert.equal(next.closed, true);
  feed.subscribe(target, observer());
  feed.dispose();
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sockets.length, 2);

  const pending = Promise.withResolvers();
  const verifying = createRealtime(() => pending.promise, dial);
  const early = observer();
  verifying.subscribe(task, early);
  early.abort();
  pending.resolve(await verify(task));
  await settle();
  assert.equal(sockets.length, 2);
  assert.deepEqual(early.events, []);

  const reconnecting = createRealtime(verify, dial);
  const retry = observer();
  reconnecting.subscribe(target, retry);
  await settle();
  sockets[2].onerror();
  retry.abort();
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sockets.length, 3);
  assert.equal(sockets[2].closed, true);
  assert.deepEqual(retry.events, [{ type: "offline" }]);

  const checking = Promise.withResolvers();
  const opening = createRealtime(async () => ({ server, current: () => checking.promise }), dial);
  const closing = observer();
  opening.subscribe(target, closing);
  await settle();
  const connecting = sockets[3].onopen();
  closing.abort();
  checking.resolve(true);
  await connecting;
  mock.timers.tick(60_000);
  await settle();
  assert.equal(sockets.length, 4);
  assert.equal(sockets[3].closed, true);
  assert.deepEqual(sockets[3].sent, []);
}

async function cliCases() {
  const input = { ...target, optIn: true, action: "status", connectionVersion: server.updatedAt };
  const legacy = { paseo: { observeEvents() {} } };
  const account = { id: "demo-owner", service: false, permissions: ["daemon.manage"] };
  const manager = { ...legacy, account, origin: { transport: "direct" } };
  const calls = [];
  const config = "server_url: " + server.baseUrl + "\nworkspace_id: " + target.workspaceId + "\ndisable_auto_update: true";
  const running = {
    status: "running", profile: "", server_url: server.baseUrl, daemon_id: "demo-daemon",
    os: process.platform === "win32" ? "windows" : process.platform,
    workspaces: [{ id: target.workspaceId, runtimes: ["demo-runtime"] }],
  };
  const output = {
    version: { version: "v0.19.1", commit: "ignored" }, config, profile: { id: target.userId },
    status: running, autostart: { profile: "", mechanism: "systemd", enabled: false },
    logs: "00:00:00.000 WRN ignored\n00:00:00.000 ERR ignored\n00:00:00.000 INF ignored\n",
    disk: "Total: 2.0 GiB across 1 workspace(s); 512 B reclaimable as artifacts (0.0%).\n",
  };
  const invoke = async command => {
    calls.push(command);
    if (command === "start") output.status = running;
    if (command === "stop") output.status = { status: "stopped" };
    if (command === "enable" || command === "disable") {
      output.autostart = { ...output.autostart, enabled: command === "enable", managed: true };
    }
    return typeof output[command] === "string" ? output[command] : JSON.stringify(output[command]);
  };
  const owner = { id: "demo-runtime", daemon_id: running.daemon_id, workspace_id: target.workspaceId, owner_id: target.userId };
  const request = async options => ({ ok: options.path === "/api/runtimes" && options.query.owner === "me", data: [owner] });
  const local = createLocalRuntime(invoke, verify, request);
  assert.deepEqual(localRuntimeRpc.permissions, ["daemon.manage"]);
  for (const context of [{}, { paseo: {} }, legacy, { ...legacy, account }, { ...manager, origin: { agentId: "demo-agent" } },
    { ...manager, account: { ...account, service: true } }, { ...manager, account: { ...account, permissions: ["daemon.read"] } }]) {
    assert.equal((await local(input, context)).reason, "permission");
    assert.equal((await local({ ...input, action: "stop", confirmed: true }, context)).reason, "permission");
  }
  for (const change of [{ optIn: false }, { action: "start" }, { action: "stop", confirmed: false }, { action: "install" },
    { action: "update", confirmed: true }, { args: ["--force"] }, { account }, { userId: "wrong" }]) {
    assert.equal((await local({ ...input, ...change }, manager)).ok, false);
  }
  assert.deepEqual(calls, []);
  const pending = local(input, manager);
  assert.equal((await local(input, manager)).reason, "busy");
  assert.deepEqual(await pending, {
    ok: true, status: "running", version: "v0.19.1", autostart: "disabled", updatesDisabled: true,
    disk: undefined, logs: undefined,
  });
  const logs = await local({ ...input, action: "logs" }, manager);
  assert.deepEqual(logs.logs, { lines: 3, warnings: 1, errors: 1 });
  assert.ok(!JSON.stringify(logs).includes("ignored"));
  assert.deepEqual((await local({ ...input, action: "disk" }, manager)).disk, { total: "2.0 GiB", artifacts: "512 B" });

  const change = action => local({ ...input, action, confirmed: true }, manager);
  for (const action of ["stop", "start", "restart", "enable", "disable"]) {
    assert.equal((await change(action)).ok, true);
    assert.equal(calls.filter(name => name === action).length, 1);
  }
  calls.length = 0;
  output.config = config.replace("true", "false");
  assert.equal((await change("enable")).ok, false);
  for (const bad of [config.replace("example.com", "invalid.example.com"), config.replace(target.workspaceId, "other"), "Profile: other\n" + config]) {
    output.config = bad;
    assert.equal((await change("stop")).reason, "profile");
  }
  output.config = config;
  output.profile = { id: "other" };
  assert.equal((await change("stop")).reason, "profile");
  output.profile = { id: target.userId };
  for (const conflict of [{ port_conflict: {} }, { profile_lock_held: true }, { profile: "other" }, { launched_by: "desktop" }, { daemon_id: "other" }]) {
    output.status = { ...running, ...conflict };
    assert.equal((await change("stop")).reason, "profile");
  }
  output.status = running;
  owner.owner_id = "other";
  assert.equal((await change("stop")).reason, "profile");
  assert.ok(!calls.includes("enable") && !calls.includes("stop"));
  const unavailable = createLocalRuntime(async () => { throw new Error("ignored"); }, verify, request);
  assert.deepEqual(await unavailable(input, manager), { ok: false, reason: "unavailable" });
}

mock.timers.enable({ apis: ["setTimeout"] });
try {
  await realtimeCases();
} finally {
  mock.timers.reset();
}
await cliCases();
console.log("transport: ok");
