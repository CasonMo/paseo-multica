import "./resolve-ts.mjs";
import assert from "node:assert/strict";
const { validPath, safeResponse } = await import("../server/transport/safety.ts");
import { isBlockedRoute, routeMatches, routeVisible } from "../shared/routes.ts";
for (const path of ["/api/a/..", "/api/docs/%2E%2e", "/api/x/%2f", "/api//docs", "/api/docs/%", "/api/x/%252f", "https://example.com"]) {
  assert.equal(validPath(path), false);
}
assert.equal(validPath("/api/issues/example/usage?limit=10"), true);
assert.equal(isBlockedRoute("/api/auth/refresh"), true);
assert.equal(routeMatches("GET", "/api/projects/example/progress"), true);
assert.equal(routeMatches("POST", "/api/comments/example/question-answer"), true);
assert.equal(routeMatches("GET", "/api/not-a-route"), false);
assert.deepEqual(safeResponse({list:[{token:"example",body:"example",token_count:70}],secret:"hidden"}, "example"), {list:[{body:"…",body_redacted:true,token_count:70}]});
assert.deepEqual(safeResponse({custom_env: { SAMPLE: "test" }, has_custom_env: true, custom_env_key_count: 1}, ""), {has_custom_env: true, custom_env_key_count: 1});
const doc = { content: "https://example.com/?example=1", title: "Sample" };
assert.deepEqual(safeResponse(doc, ""), doc);
assert.equal(safeResponse({ content: "example", content_redacted: false }, "example").content_redacted, true);
assert.ok(!JSON.stringify(safeResponse({ result: { output: "API_KEY=example" }, error: "Bearer example" }, "")).includes("example"));
assert.equal(routeVisible(["GET", "/api/agents/{id}/env"], true), false);
assert.equal(routeVisible(["POST", "/api/docs/{id}/collab-ticket"], true), false);
assert.equal(routeVisible(["POST", "/api/tokens/current/renew"], true), false);
assert.equal(routeVisible(["GET", "/api/tokens"]), true);
assert.equal(routeVisible(["POST", "/api/autopilots/{id}/triggers/{triggerId}/rotate-webhook-token"], true), false);
assert.equal(isBlockedRoute("/api/autopilots/example/triggers/second/rotate-webhook-token"), true);
console.log("transport guards passed");
