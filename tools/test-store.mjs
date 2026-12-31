import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./resolve-ts.mjs";

const home = await mkdtemp(join(tmpdir(), "workbench-"));
const environment = process.env;
try {
  process.env = { PASEO_HOME: home };
  const { connectionsStorePath, readConnections, savePreferences } = await import("../server/connections/store.ts");
  await mkdir(join(home, "multica"));
  const file = connectionsStorePath();
  for (const invalid of ["{", '{"servers":[{}]}', '{"version":2,"servers":[]}']) {
    await writeFile(file, invalid);
    await assert.rejects(savePreferences({ allowInternal: true }), { message: "err.store" });
    assert.equal(await readFile(file, "utf8"), invalid);
  }
  await writeFile(file, '{"version":1,"servers":[],"activeServerId":null}');
  const empty = await readConnections();
  assert.equal(empty.servers.length, 0);
  assert.equal(empty.activeServerId, null);

  const baseUrl = "https://example.com";
  const servers = [{ id: "first", baseUrl }, { id: "second", baseUrl }];
  await writeFile(file, JSON.stringify({ version: 1, servers, activeServerId: "second", allowInternal: true }));
  const store = await import("../server/connections/store.ts?legacy");
  const migrated = await store.readConnections();
  assert.deepEqual(migrated.servers.map(server => server.allowInternal), [false, true]);
  const first = await store.activateConnection("first");
  assert.equal(first.allowInternal, false);
  const other = await store.saveConnection({ name: "New", baseUrl });
  assert.equal(other.servers.at(-1).allowInternal, false);
  assert.equal((await store.resolveServer("first")).allowInternal, false);
  assert.equal((await store.resolveServer("second")).allowInternal, true);
  await assert.rejects(store.savePreferences({ allowInternal: true }), /err.scope/);
  const prefs = { serverId: "first", connectionVersion: first.servers[0].updatedAt, allowInternal: true };
  assert.equal((await store.savePreferences(prefs)).allowInternal, true);
  const replaced = await store.saveConnection({ id: "first", name: "Example", baseUrl: "https://new.example.com",
    token: "example".repeat(2), workspaceId: "old" });
  assert.equal(replaced.servers[0].allowInternal, false);
  assert.equal(replaced.servers[0].workspaceId, null);
  await assert.rejects(store.savePreferences(prefs), /err.scope/);
  const restored = await import("../server/connections/store.ts?persisted");
  assert.deepEqual((await restored.readConnections()).servers.map(server => server.allowInternal), [false, true, false]);
} finally {
  process.env = environment;
  await rm(home, { force: true, recursive: true });
}
