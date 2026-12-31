import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { PLUGIN_VERSION } from "../shared/version.ts";
import { API_ROUTES, routeMatches } from "../shared/routes.ts";
import { resources } from "../client/i18n/i18n-resources.ts";

const root = resolve(import.meta.dirname, "..");
const read = path => readFileSync(join(root, path), "utf8");
const json = path => JSON.parse(read(path));
const manifest = json("paseo-plugin.json");
const lock = json("package-lock.json");
assert.equal(manifest.id, "multica");
assert.ok(manifest.requirements.paseo);
for (const version of [json("package.json").version, lock.version, lock.packages[""].version]) {
  assert.equal(PLUGIN_VERSION, version);
}
const chinese = manifest.translations["zh-CN"];
assert.ok(chinese.name.trim() && chinese.description.trim());
assert.ok(manifest.media.length && manifest.media.every(path => path.startsWith("assets/screenshots/en/")));
assert.deepEqual(chinese.media, manifest.media.map(path => path.replace("/en/", "/zh/")));
for (const path of [manifest.icon, ...manifest.media, ...chinese.media, "index.client.tsx", "index.server.ts"]) {
  assert.ok(!path.startsWith("/") && !path.includes("\\") && !path.split("/").includes("..") && existsSync(join(root, path)));
}
for (const path of ["OVERVIEW.md", "OVERVIEW.zh-CN.md"]) {
  assert.ok(read(path).trim());
  assert.doesNotMatch(read(path), /\bpaseo plugin add\b|\bnpm (?:install|i)\b/i);
}
assert.equal(new Set(API_ROUTES.map(([method, path]) => method + path.replace(/\{[^}]+\}/g, "{}"))).size, API_ROUTES.length);
const zh = json("tools/i18n-zh.json");
const en = json("tools/i18n-en.json");
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
const slots = value => (value.match(/\{\{[\w.-]+\}\}/g) ?? []).sort();
for (const key of Object.keys(zh)) {
  assert.deepEqual(slots(en[key]), slots(zh[key]), key);
  for (const [locale, catalog] of [["en", en], ["zh-CN", zh]]) {
    assert.equal(key.split(".").reduce((table, name) => table?.[name], resources[locale]), catalog[key], key);
  }
}
const inboxPage = read("client/features/workbench/Inbox.tsx");
assert.ok(/<FlatList\b/.test(inboxPage) && !/\bfiltered\.map\(/.test(inboxPage),
  "The single-response inbox must virtualize its rows instead of mounting every notification");
const sources = ["index.client.tsx", ...readdirSync(join(root, "client"), { recursive: true })
  .filter(file => /\.tsx?$/.test(file) && !file.endsWith("i18n-resources.ts")).map(file => join("client", file))];
const missing = new Set();
for (const file of sources) {
  const source = read(file);
  assert.doesNotMatch(source, /from ["'](?:node:|@getpaseo\/plugin\/server|[^"']*\/server\/)/);
  for (const [, key] of source.matchAll(/\b(?:t|messages\.message)\("([\w.-]+)"\s*[,)]/g)) {
    if (!Object.hasOwn(zh, key)) missing.add(key);
  }
  for (const [, method, path] of source.matchAll(/method:\s*"(GET|POST|PATCH|DELETE|PUT)",\s*path:\s*"(\/api\/[^"]+)"\s*[,}]/g)) {
    assert.ok(routeMatches(method, path), method + " " + path);
  }
}
assert.deepEqual([...missing], []);
