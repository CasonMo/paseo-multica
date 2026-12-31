import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as settle } from "node:timers/promises";
import "./resolve-ts.mjs";

const baseUrl = "https://example.com/demo";
const fixtureKey = "example".repeat(2);
const workspace = { id: "demo-space", name: "Example", slug: "sample" };
const other = { id: "other-space", name: "Other", slug: "other" };
const handlers = new Map();
const replies = new Map();
let workspaceHeader = null;
let fetchFailure;

function expectFetch(path, response, method = "GET", origin = baseUrl) {
  const key = method + " " + origin + path;
  assert.ok(!replies.has(key));
  const exchange = { response, body: null };
  replies.set(key, exchange);
  return exchange;
}

async function fakeFetch(url, init) {
  const key = init.method + " " + url;
  const exchange = replies.get(key);
  try {
    assert.ok(exchange, "Unexpected upstream request");
    assert.equal(init.redirect, "error");
    const headers = new Headers(init.headers);
    assert.ok(headers.get("authorization") === "Bearer " + fixtureKey);
    const probing = init.method === "GET" && (url.endsWith("/api/me") || url.endsWith("/api/workspaces"));
    assert.equal(headers.get("x-workspace-id"), probing ? null : workspaceHeader);
  } catch (error) {
    fetchFailure ??= error;
    throw error;
  }
  replies.delete(key);
  exchange.body = init.body;
  if (exchange.response instanceof Error) throw exchange.response;
  return exchange.response;
}

function probe(userId, workspaces) {
  expectFetch("/api/me", Response.json({ id: userId, name: "Example", email: "demo@example.com" }));
  expectFetch("/api/workspaces", workspaces ?? Response.json([workspace, other]));
}

function delayedResponse() {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  return { response, send: body => finish(Response.json(body)) };
}

async function rpc(name, input = {}) {
  const { contract, handler } = handlers.get(name);
  const output = await handler(contract.input.parse(input));
  assert.ok(!JSON.stringify(output).includes(fixtureKey));
  return contract.output.parse(output);
}

async function connections() {
  const initial = await rpc("connections.list");
  assert.equal(initial.servers[0].tokenConfigured, false);
  assert.equal((await rpc("workbench.bootstrap")).error, "err.no_token");
  const draft = { name: " Example ", baseUrl: "example.com/demo/api/", token: fixtureKey };
  for (const { fields, message } of [
    { fields: { name: " " }, message: "err.name_required" },
    { fields: { baseUrl: "file:///invalid" }, message: "err.invalid_url" },
    { fields: { token: "short" }, message: "err.invalid_token" },
  ]) {
    await assert.rejects(rpc("connections.save", { ...draft, ...fields }), { message });
  }
  const saved = await rpc("connections.save", draft);
  assert.equal((await stat(saved.storePath)).mode & 0o777, 0o600);
  const server = saved.servers.find(item => item.id !== initial.activeServerId);
  assert.equal(server.baseUrl, baseUrl);
  assert.equal(server.name, "Example");
  assert.ok(server.tokenConfigured && server.tokenMasked.includes("…"));
  const id = server.id;
  const changed = { id, name: server.name, baseUrl: "https://other.example.com" };
  await assert.rejects(rpc("connections.save", changed), { message: "err.destination_key_required" });
  assert.equal((await rpc("connections.test", changed)).error, "err.destination_key_required");
  assert.equal((await rpc("connections.activate", { id })).activeServerId, id);
  probe("demo-user");
  assert.equal((await rpc("connections.test", { id })).ok, true);

  expectFetch("/api/me", Response.json({ error: fixtureKey }, { status: 401 }));
  const failure = await rpc("workbench.bootstrap");
  assert.equal(failure.error, "err.http_status 401");
  assert.equal(failure.user, null);
  probe("demo-user", Response.json({}, { status: 503 }));
  const missing = await rpc("workbench.bootstrap");
  assert.equal(missing.error, "err.http_status 503");
  assert.equal(missing.user, null);
  probe("demo-user");
  const boot = await rpc("workbench.bootstrap");
  assert.equal(boot.error, null);
  assert.equal(boot.user.id, "demo-user");
  assert.equal(boot.server.id, id);
  assert.equal(boot.server.workspaceId, workspace.id);
  assert.equal(boot.server.workspaceSlug, workspace.slug);
  workspaceHeader = workspace.id;
  return { serverId: id, userId: boot.user.id, workspaceId: workspace.id, connectionVersion: boot.server.updatedAt };
}

async function requests(scope) {
  for (const field of Object.keys(scope)) {
    const incomplete = { ...scope, [field]: undefined };
    await assert.rejects(rpc("multica.request", { ...incomplete, method: "POST", path: "/api/issues" }), /err.scope|expected/i);
    await assert.rejects(rpc("multica.upload_attachment", {
      ...incomplete, filename: "demo.txt", contentType: "text/plain", dataBase64: "YQ==",
    }), /err.scope|expected/i);
  }
  await assert.rejects(rpc("multica.request", {
    ...scope, method: "DELETE", path: "/api/workspaces/other-space/members/demo",
  }), /err.scope/);
  const list = { ...scope, method: "GET", path: "/api/issues", query: { limit: 2, offset: 0 } };
  for (const mismatch of [{ workspaceId: other.id }, { userId: "unknown" }, { connectionVersion: "old" }]) {
    await assert.rejects(rpc("multica.request", { ...list, ...mismatch }), { message: "err.scope" });
  }
  await assert.rejects(rpc("workbench.issue_insights", { ...scope, issueId: "../invalid" }), { name: "ZodError" });
  for (const [method, path, error] of [
    ["GET", "/api/issues/%2e%2e", "err.bad_path"],
    ["POST", "/api/tokens?demo=true", "err.blocked_route"],
    ["POST", "/api/daemon/claim", "err.internal_disabled"],
  ]) {
    assert.equal((await rpc("multica.request", { ...scope, method, path, allowInternal: true })).error, error);
  }
  expectFetch("/api/issues?limit=2&offset=0", Response.json([{ content: fixtureKey, token: "hidden" }], {
    headers: { "X-Agent-Tasks-Next-Cursor": "demo-next" },
  }));
  const result = await rpc("multica.request", list);
  assert.deepEqual(result.data, [{ content: "…", content_redacted: true }]);
  assert.equal(result.nextCursor, "demo-next");
  expectFetch("/api/issues?limit=2&offset=0", Response.json([{ has_signing_secret: true, webhook_path: "example" }], {
    headers: { "X-Agent-Tasks-Next-Cursor": fixtureKey },
  }));
  const guarded = await rpc("multica.request", list);
  assert.equal(guarded.nextCursor, undefined);
  assert.deepEqual(guarded.data, [{ has_signing_secret: true }]);
  const rotate = "/api/autopilots/demo/triggers/demo/rotate-webhook-token";
  assert.equal((await rpc("multica.request", { ...scope, method: "POST", path: rotate })).error, "err.blocked_route");
  const sent = expectFetch("/api/issues", Response.json({ error: fixtureKey, code: "rate_limited" }, { status: 429 }), "POST");
  const failed = await rpc("multica.request", { ...scope, method: "POST", path: "/api/issues", body: { title: "Example" } });
  assert.deepEqual(JSON.parse(sent.body), { title: "Example" });
  assert.equal(failed.error, "err.http_status 429");
  assert.equal(failed.code, "rate_limited");
}

async function variables(scope) {
  const path = "/api/agents/demo/env";
  const config = { custom_env: { SAMPLE_TOKEN: fixtureKey, DEMO: "existing" } };
  const read = () => expectFetch(path, Response.json(config));
  read();
  const { data } = await rpc("multica.request", { ...scope, method: "GET", path });
  assert.deepEqual(data.names, ["DEMO", "SAMPLE_TOKEN"]);
  assert.ok(!JSON.stringify(data).includes("existing"));
  const body = { custom_env: { SAMPLE_TOKEN: null, NEW_ITEM: "new" }, revision: data.revision };
  const save = () => rpc("multica.request", { ...scope, method: "PUT", path, body });
  expectFetch(path, Response.json({ custom_env: { ...config.custom_env, DEMO: "other" } }));
  assert.equal((await save()).status, 409);
  read();
  const sent = expectFetch(path, Response.json(config), "PUT");
  const result = await Promise.all([save(), save()]);
  assert.deepEqual(result.map(entry => entry.status).sort(), [200, 409]);
  const written = JSON.parse(sent.body).custom_env;
  assert.equal((await rpc("multica.request", {
    ...scope, method: "PUT", path, body: { ...body, custom_env: { SAMPLE_TOKEN: "****" } },
  })).status, 403);
  assert.ok(written.SAMPLE_TOKEN === "****" && written.NEW_ITEM === "new" && !("DEMO" in written));
}

async function session(scope) {
  probe(scope.userId);
  const before = { ...scope, method: "GET", path: "/api/issues" };
  expectFetch(before.path, Response.json([]));
  assert.equal((await rpc("multica.request", before)).ok, true);
  const path = "/api/tasks/demo-task/messages";
  const marker = "example-private";
  const messages = [{ input: { command: "API_KEY=" + marker }, content: "Bearer " + marker,
    output: JSON.stringify({ password: marker }), error: "Authorization: " + marker }];
  expectFetch(path, Response.json(messages));
  const log = await rpc("workbench.task_log", { ...scope, taskId: "demo-task" });
  assert.equal(log.messages.length, 1);
  assert.ok(!JSON.stringify(log).includes(marker));
  expectFetch(path, Response.json(messages));
  const debug = await rpc("multica.request", { ...before, path });
  assert.ok(debug.ok && !JSON.stringify(debug).includes(marker));
  const nextUrl = "https://other.example.com";
  expectFetch("/api/me", Response.json({ id: "next-user", name: "Demo", email: "demo@example.com" }), "GET", nextUrl);
  expectFetch("/api/workspaces", Response.json([other]), "GET", nextUrl);
  const probeNext = await rpc("connections.test", {
    id: scope.serverId, baseUrl: nextUrl, token: fixtureKey, workspaceId: workspace.id,
  });
  assert.equal(probeNext.ok, true);
  assert.equal(probeNext.workspaces[0].id, other.id);
  probe("next-user", Response.json([other]));
  await assert.rejects(rpc("connections.save", { id: scope.serverId, name: "Demo", baseUrl, workspaceId: workspace.id, token: fixtureKey }), /err.scope/);
  await assert.rejects(rpc("connections.select_workspace", { serverId: scope.serverId, workspaceId: "not-a-member" }), /err.scope/);
  assert.equal((await rpc("connections.list")).servers.find(entry => entry.id === scope.serverId).workspaceId, workspace.id);
}

async function switchUser(scope) {
  expectFetch("/api/me", new Error("timeout"));
  assert.equal((await rpc("workbench.bootstrap")).error, "err.timeout");
  const path = "/api/tasks/demo-task/messages";
  const task = { ...scope, taskId: "demo-task" };
  expectFetch(path, new Error("timeout"));
  assert.deepEqual(await rpc("workbench.task_log", task), { messages: [], error: "err.timeout" });
  const delayed = delayedResponse();
  expectFetch(path, delayed.response);
  const first = rpc("workbench.task_log", task);
  const same = rpc("workbench.task_log", task);
  await settle();
  probe("second-user");
  const boot = await rpc("workbench.bootstrap");
  assert.equal(boot.user.id, "second-user");
  assert.equal(boot.server.updatedAt, scope.connectionVersion);
  await assert.rejects(rpc("workbench.task_log", task), { message: "err.scope" });
  await assert.rejects(rpc("multica.request", { ...scope, method: "GET", path: "/api/issues" }), { message: "err.scope" });
  const current = { ...scope, userId: boot.user.id };
  expectFetch(path, Response.json({ messages: [{ content: "new" }] }));
  const second = rpc("workbench.task_log", { ...current, taskId: task.taskId });
  await settle();
  delayed.send([{ content: "old" }]);
  assert.equal((await first).messages[0].content, "old");
  assert.deepEqual(await same, await first);
  assert.equal((await second).messages[0].content, "new");
  return current;
}

async function collaboration(scope) {
  const path = "/api/docs/demo-doc/collab-ticket";
  const args = { ...scope, docId: "demo-doc", confirmed: true };
  const check = input => rpc("workbench.doc_collaboration", input);
  await assert.rejects(check({ ...args, confirmed: false }), { name: "ZodError" });
  await assert.rejects(check({ ...args, docId: "../invalid" }), { name: "ZodError" });
  await assert.rejects(check({ ...args, workspaceId: "other" }), /err.scope/);
  assert.equal((await rpc("multica.request", { ...scope, method: "POST", path })).error, "err.blocked_route");
  for (const [body, status, expected] of [
    [{ enabled: true, token: fixtureKey, state: fixtureKey }, 200, "enabled"],
    [{ enabled: false }, 200, "disabled"], [{ enabled: "yes" }, 200, "unknown"],
    [{ code: "doc_too_large_for_live" }, 409, "too_large"],
    [{}, 403, "denied"], [{}, 404, "unavailable"], [{}, 503, "unknown"],
  ]) {
    const flight = expectFetch(path, Response.json(body, { status }), "POST");
    assert.equal(await check(args), expected);
    assert.deepEqual(JSON.parse(flight.body), { state: false });
  }
}

async function insights(scope) {
  const counts = issueIds => rpc("workbench.issue_comment_counts", { ...scope, issueIds });
  await assert.rejects(counts(["../invalid"]), { name: "ZodError" });
  await assert.rejects(counts(Array(5).fill("demo")), { name: "ZodError" });
  await assert.rejects(rpc("workbench.issue_comment_counts", { ...scope, userId: "other", issueIds: ["demo"] }), /err.scope/);
  const summary = id => "/api/issues/" + id + "/comments?roots_only=true&summary=true";
  expectFetch(summary("one"), Response.json([{ issue_id: "one", id: "root", reply_count: 3, content: "private" }]));
  expectFetch(summary("two"), Response.json({ total: 256, comments: [] }));
  expectFetch(summary("no-access"), new Response(null, { status: 403 }));
  assert.deepEqual(await counts(["one", "one", "two", "no-access"]), { one: 4, two: 256 });
  expectFetch(summary("empty"), Response.json([]));
  expectFetch(summary("cut"), Response.json([], { headers: { "X-Comments-Truncated": "true" } }));
  expectFetch(summary("bad"), Response.json([{ id: "demo", reply_count: -1 }]));
  expectFetch(summary("other"), Response.json([{ id: "demo", issue_id: "wrong" }]));
  assert.deepEqual(await counts(["empty", "cut", "bad", "other"]), { empty: 0 });
  const large = "/api/issues/many/";
  expectFetch(large + "task-runs?limit=200", Response.json([]));
  expectFetch(large + "usage", Response.json({}));
  expectFetch(large + "timeline?limit=200", Response.json([]));
  expectFetch(large + "comments?limit=200", Response.json([{ id: "last", actor_source: "mcp" }], {
    headers: { "X-Comments-Truncated": "true" },
  }));
  expectFetch(summary("many"), Response.json([{ id: "root", issue_id: "many", reply_count: 350 }]));
  const largeDetail = await rpc("workbench.issue_insights", { ...scope, issueId: "many" });
  assert.equal(largeDetail.commentTotal, 351);
  assert.equal(largeDetail.comments[0].actor_source, "mcp");
  const card = "界".repeat(13_000);
  const comments = [{ id: "demo-card", content: card }, ...Array.from({ length: 26 }, (_, index) => ({
    id: "demo-" + index, content: "x".repeat(20_001),
  }))];
  const path = "/api/issues/demo-issue/";
  expectFetch(path + "pinned-comments", Response.json({ comments }));
  const pinned = await rpc("multica.request", { ...scope, method: "GET", path: path + "pinned-comments" });
  assert.equal(pinned.data.reduce((sum, item) => sum + item.content.length, 0), 500_000);
  assert.equal(pinned.data[1].content.length, 20_000);
  assert.equal(pinned.data[1].body_truncated, true);
  assert.equal(pinned.data[0].body_truncated, undefined);
  for (const wrapper of ["items", "list", "results", "data"]) {
    expectFetch(path + "pinned-comments", Response.json({ [wrapper]: [comments[1]] }));
    const wrapped = await rpc("multica.request", { ...scope, method: "GET", path: path + "pinned-comments" });
    assert.equal(wrapped.data[0]?.content.length, 20_000, wrapper);
  }
  for (const status of [503, 200]) {
    expectFetch(path + "task-runs?limit=200", Response.json({ runs: [{ result: { output: card } }] }));
    expectFetch(path + "usage", Response.json({ total: 1 }, { status }));
    expectFetch(path + "timeline?limit=200", Response.json({ entries: [{ details: { handoff_note: card } }] }));
    expectFetch(path + "comments?limit=200", Response.json({ comments }));
    const detail = await rpc("workbench.issue_insights", { ...scope, issueId: "demo-issue" });
    assert.equal(detail.error, status === 200 ? null : "err.steps_read");
    assert.deepEqual(detail.usage, status === 200 ? { total: 1 } : {});
    assert.equal(detail.runs[0].result.output.length, 300);
    assert.equal(detail.timeline[0].details.handoff_note.length, 400);
    assert.ok(detail.comments[0].content === card);
    assert.equal(detail.commentTotal, comments.length);
    assert.equal(detail.comments[1].content.length, 20_000);
    assert.equal(detail.comments.reduce((sum, item) => sum + item.content.length, 0), 500_000);
    assert.equal(detail.comments.at(-2).content.length, 7_000);
    assert.deepEqual(detail.comments.at(-1), { id: "demo-25", content: "", body_truncated: true });
  }
}

async function files(scope) {
  const limit = 10 * 1024 * 1024;
  const bytes = Buffer.alloc(limit + 1);
  bytes.write("PK\x03\x04");
  const full = bytes.subarray(0, limit);
  const encoded = full.toString("base64");
  const upload = dataBase64 => rpc("multica.upload_attachment", {
    ...scope, filename: "folder/demo.zip", contentType: "application/zip", dataBase64,
  });
  assert.equal((await upload("!")).error, "err.attachment_invalid");
  assert.equal((await upload(bytes.toString("base64"))).error, "err.attachment_too_large");
  const sent = expectFetch("/api/upload-file", Response.json({ id: "demo-file", download_url: "/file" }), "POST");
  const result = await upload(encoded);
  assert.equal(result.attachment.downloadUrl, "/file");
  const file = sent.body.get("file");
  assert.equal(file.name, "demo.zip");
  assert.equal(file.type, "application/zip");
  assert.equal(file.size, limit);
  assert.ok(Buffer.from(await file.arrayBuffer()).equals(full));

  const path = "/api/squads/demo-squad/export";
  const archive = async (body, headers = {}) => {
    expectFetch(path, new Response(body, { headers: { "content-type": "application/zip", ...headers } }), "POST");
    return rpc("multica.request", { ...scope, method: "POST", path, body: {} });
  };
  assert.ok((await archive(full)).data.dataBase64 === encoded);
  assert.equal((await archive(JSON.stringify({ dataBase64: encoded }), { "content-type": "application/json" })).error, "err.invalid_archive");
  assert.equal((await archive("not a zip")).error, "err.invalid_archive");
  assert.equal((await archive(full.subarray(0, 8), { "content-length": String(limit + 1) })).error, "err.invalid_archive");
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(full);
      controller.enqueue(bytes.subarray(limit));
      controller.close();
    },
  });
  assert.equal((await archive(stream, { "content-type": "application/octet-stream" })).error, "err.invalid_archive");
}

async function removal(scope) {
  const id = scope.serverId;
  expectFetch("/api/me", Response.json({}, { status: 401 }));
  assert.equal((await rpc("workbench.bootstrap")).user, null);
  await assert.rejects(rpc("workbench.capabilities", scope), { message: "err.scope" });
  probe(scope.userId);
  await rpc("workbench.bootstrap");
  const outdated = Promise.withResolvers();
  probe("older-user", outdated.promise);
  const oldBoot = rpc("workbench.bootstrap");
  await settle();
  const switched = await rpc("connections.select_workspace", { serverId: id, workspaceId: other.id });
  await assert.rejects(rpc("workbench.capabilities", scope), { message: "err.scope" });
  workspaceHeader = other.id;
  probe(scope.userId);
  const selected = switched.servers.find(item => item.id === id);
  const newScope = { ...scope, workspaceId: other.id, connectionVersion: selected.updatedAt };
  expectFetch("/api/issues", Response.json({ id: "sample" }), "POST");
  assert.equal((await rpc("multica.request", { ...newScope, method: "POST", path: "/api/issues" })).ok, true);
  assert.equal((await rpc("connections.list")).servers.find(item => item.id === id).workspaceSlug, other.slug);
  outdated.resolve(Response.json([workspace]));
  await assert.rejects(oldBoot, { message: "err.scope" });
  expectFetch("/api/config", Response.json({ server_version: "demo", issue_batch_ops_supported: true, issue_blockers_supported: true }));
  const capabilities = await rpc("workbench.capabilities", newScope);
  assert.deepEqual(capabilities.features, { issue_blockers_supported: true });
  const batch = await rpc("multica.request", { ...newScope, method: "POST", path: "/api/issues/batch-update" });
  assert.equal(batch.code, "unknown_route");
  expectFetch("/api/issues/sample", Response.json({ id: "sample", title: "Edited" }), "PUT");
  const edited = await rpc("multica.request", { ...newScope, method: "PUT", path: "/api/issues/sample", body: { title: "Edited" } });
  assert.equal(edited.ok, true);
  const delayed = delayedResponse();
  probe(scope.userId, delayed.response);
  const pending = rpc("workbench.bootstrap", { serverId: id });
  await settle();
  const removed = await rpc("connections.remove", { id });
  delayed.send([workspace]);
  await assert.rejects(pending, { message: "err.scope" });
  assert.equal(removed.servers.length, 1);
  assert.equal(removed.activeServerId, removed.servers[0].id);
  assert.notEqual(removed.activeServerId, id);
  await rpc("connections.remove", { id }).catch(error => assert.equal(error.message, "err.no_server"));
  await assert.rejects(rpc("connections.activate", { id }), { message: "err.no_server" });
  await assert.rejects(rpc("connections.test", { id }), { message: "err.no_server" });
  await assert.rejects(rpc("connections.save", { id, name: "Example", baseUrl }), { message: "err.no_server" });
  await assert.rejects(rpc("workbench.bootstrap", { serverId: id }), { message: "err.no_server" });
  await assert.rejects(rpc("multica.request", { ...scope, method: "GET", path: "/api/issues" }), { message: "err.no_server" });
  assert.deepEqual(await rpc("connections.list"), removed);
}

const home = await mkdtemp(join(tmpdir(), "paseo-rpc-"));
const environment = process.env;
const fetch = globalThis.fetch;
let dispose;
try {
  process.env = { PASEO_HOME: home };
  globalThis.fetch = fakeFetch;
  const { connectionsStorePath } = await import("../server/connections/store.ts");
  assert.equal(connectionsStorePath(), join(home, "multica", "connections.json"));
  const { default: contribute } = await import("../index.server.ts");
  const host = Object.create(null);
  host.handle = (contract, handler) => handlers.set(contract.name, { contract, handler });
  dispose = contribute(host);
  const scope = await connections();
  dispose();
  dispose = contribute(host);
  await session(scope);
  await requests(scope);
  await variables(scope);
  const current = await switchUser(scope);
  await collaboration(current);
  await insights(current);
  await files(current);
  await removal(current);
  assert.equal(replies.size, 0);
} finally {
  process.env = environment;
  globalThis.fetch = fetch;
  dispose?.();
  await rm(home, { recursive: true, force: true });
  assert.ifError(fetchFailure);
}
console.log("RPC integration passed");
