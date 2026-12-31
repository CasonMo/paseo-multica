import assert from "node:assert/strict";
import "./resolve-ts.mjs";
import { RefreshQueue, QueryCache, pageRequest, pageInfo, queryKey, affectedResources } from "../client/data/queries.ts";

const cache = new QueryCache();
let calls = 0;
let resolveOld;
const load = () => {
  calls++;
  return new Promise(resolve => { resolveOld = resolve; });
};
const key = queryKey("/api/issues", {limit: 20, offset: 0});
assert.equal(key, queryKey("/api/issues", {offset: 0, limit: 20}));
const old = cache.read("issues", key, load);
const same = cache.read("issues", key, load);
assert.equal(calls, 1);
let changed = 0;
const release = cache.listen("issues", () => changed++);
cache.invalidate(["docs"]);
assert.equal(changed, 0);
cache.invalidate(["issues"]);
assert.equal(changed, 1);
const fresh = { ok: true, data: [2] };
assert.equal(await cache.read("issues", key, async () => fresh), fresh);
resolveOld({ ok: true, data: [1] });
assert.equal(await same, await old);
assert.equal(await cache.read("issues", key, async () => assert.fail()), fresh);
const other = new QueryCache();
assert.notEqual(await other.read("issues", key, async () => ({ok:true})), fresh);
release();
cache.invalidate();
assert.equal(changed, 1);
assert.ok(affectedResources("/api/doc-folders/demo").includes("docs"));
assert.ok(affectedResources("/api/comments/demo").includes("issues"));
assert.ok(!affectedResources("inbox").includes("docs"));
assert.deepEqual(pageRequest("/api/inbox", 30, 0, undefined), {});
assert.deepEqual(pageRequest("/api/issues", 30, 30, undefined), {limit:30,offset:30});
assert.deepEqual(pageRequest("/api/agents/demo/tasks", 20, 20, "demo"), {limit:20,before:"demo"});
assert.equal(pageInfo({data:[1,2],nextCursor:"next"}, 2, 2).hasMore, true);
assert.equal(pageInfo({data:[1,2]}, 2, 2).hasMore, false);
assert.equal(pageInfo({data:{total:99}}, 2, 0).hasMore, false);
assert.equal(pageInfo({data:{total:99}}, 25, 25).hasMore, true);
for (const cursor of [1, 0, false, {}, " ", "x".repeat(4097)]) {
  const info = pageInfo({ data: { total: 99, next_cursor: cursor } }, 20, 10);
  assert.equal(info.hasMore, false);
  assert.equal(info.cursor, undefined);
  assert.equal(info.paused, true);
}
const missing = pageInfo({ data: { total: 40 } }, 20, 20, new Set(), 1, "/api/agents/demo/tasks");
assert.equal(missing.paused, true);
assert.equal(missing.hasMore, false);
const seen = new Set();
for (const cursor of ["first", "second"]) {
  const info = pageInfo({ nextCursor: cursor }, 20, 10, seen);
  assert.equal(info.hasMore, true);
  seen.add(info.cursor);
}
for (const cursor of seen) {
  const info = pageInfo({ data: { next_cursor: cursor } }, 30, 10, seen);
  assert.equal(info.hasMore, false);
  assert.equal(info.paused, true);
}
assert.equal(pageInfo({ data: { total: 101 } }, 100, 1, new Set(), 100).paused, true);
assert.equal(pageInfo({ nextCursor: "another" }, 100, 1, seen, 100).hasMore, false);
assert.equal(pageInfo({ data: { total: 100 } }, 100, 1, new Set(), 100).paused, false);
const queue = new RefreshQueue();
const firstPage = Promise.withResolvers();
let reads = 0;
const refresh = () => queue.run(async () => {
  if (++reads === 1) await firstPage.promise;
});
const inFlight = refresh();
await Promise.all(Array.from({length: 8}, refresh));
assert.equal(reads, 1);
firstPage.resolve();
await inFlight;
assert.equal(reads, 2);
const final = refresh();
void refresh();
queue.clear();
await final;
assert.equal(reads, 3);
const actions = [];
const more = queue.run(async () => { actions.push("more"); });
void queue.run(async () => { actions.push("refresh"); });
await more;
assert.deepEqual(actions, ["more", "refresh"]);

const { beginQuery, cacheFor, readQuery } = await import("../client/data/cache.ts");
const slow = Promise.withResolvers();
let requests = 0;
const api = async () => ++requests === 1 ? slow.promise : { ok: false, status: 503 };
const wrapped = input => api(input);
const sequence = { current: 0 };
const path = "/api/issues/table/rows";
const versions = cacheFor(api);
let visible = "initial";
let failed = false;
const reload = () => queue.run(async () => {
  const current = beginQuery(api, path, sequence);
  const result = await readQuery(wrapped, path, {}, undefined, undefined, false, api);
  if (!current()) return;
  if (result.ok) visible = result.data;
  else failed = true;
});
const unsubscribe = versions.listen("issues", reload);
const pending = reload();
visible = "edited";
versions.invalidate(affectedResources("/api/comments/demo"));
versions.invalidate(affectedResources("/api/issues/demo"));
slow.resolve({ ok: true, data: "outdated" });
await pending;
unsubscribe();
assert.equal(requests, 2);
assert.equal(failed, true);
assert.equal(visible, "edited");
console.log("resource cache and pagination passed");
