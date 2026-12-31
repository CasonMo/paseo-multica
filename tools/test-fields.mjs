import assert from "node:assert/strict";
import "./resolve-ts.mjs";
import { changedPreferences } from "../client/features/settings/notifications.ts";

assert.deepEqual(changedPreferences({ comments: "all" }, {
  comments: "all", system_notifications: "invalid", auto_archive_on_assignee: "all", others_issues: "key_updates",
  auto_archive_prompt: "muted", after_auto_archive: "next", mentions: "muted",
}), { auto_archive_on_assignee: "all", others_issues: "key_updates", mentions: "muted" });
assert.deepEqual(changedPreferences({}, { others_issues: "muted", comments: "key_updates" }), {});

const { actionTargets, archiveRequest, blank, definitionBody, readCatalog, reorder } = await import("../client/features/settings/issueSettingsModel.ts");
const { parsePropertyDraft, validDateOnly, validHttpUrl } = await import("../client/features/issues/detail/propertyDraft.ts");

const read = (kind, data) => readCatalog(kind, data, "workspace-demo", "viewer-demo");
const choice = { id: "option-demo", name: "Alpha", color: "#a0b1c2" };
const property = {
  id: "property-demo", type: "select", name: "Size", config: { options: [choice] }, archived: false,
};
const [field] = read("property", { properties: [property] });
assert.deepEqual(archiveRequest(field), { method: "PATCH", path: "/api/properties/property-demo", body: { archived: true } });
assert.deepEqual(archiveRequest({ ...field, archived: true }).body, { archived: false });
assert.equal(definitionBody({ ...field, type: "number" }, field), "Data.invalid");
assert.equal("config" in definitionBody({ ...field, name: "Effort" }, field), false);
const changed = { ...choice, name: " Small " };
const added = { name: "Medium", color: "ABCDEF" };
assert.deepEqual(definitionBody({ ...field, options: [changed, added] }, field), {
  name: "Size", description: "", icon: "",
  config: { options: [{ ...choice, name: "Small" }, { name: "Medium", color: "#abcdef" }] },
});
assert.deepEqual(definitionBody({ ...blank("property"), type: "multi_actor", name: "Reviewers", icon: "star" }),
  { name: "Reviewers", description: "", type: "multi_actor", icon: "star" });
assert.equal(definitionBody({ ...field, name: "Due Date" }), "Fields.reserved");
assert.equal(definitionBody({ ...field, name: "Bad\nname" }), "Fields.nameError");
assert.equal(definitionBody({ ...field, options: [choice, { ...added, name: "ALPHA " }] }), "Fields.optionName");
assert.equal(definitionBody({ ...field, options: [{ ...choice, color: "red" }] }), "Fields.invalidColor");
assert.equal(definitionBody({ ...field, options: [] }), "Fields.optionCount");
assert.equal(definitionBody({ ...field, options: Array(201).fill(choice) }), "Fields.optionCount");
assert.throws(() => read("property", { properties: [{ ...property, id: "../bad" }] }));
assert.throws(() => read("property", { properties: [{ ...property, workspace_id: "other-demo" }] }));
assert.throws(() => read("property", { properties: [property, property] }));
assert.throws(() => read("property", { properties: [{ ...property, config: { options: [added] } }] }));

const status = (key, category, is_system, archived_at = null) => ({
  id: "status-" + key, name: key, key, category, is_system, archived_at, color: "#123456", parks_agent: false,
});
const statuses = read("status", { statuses: [
  status("backlog", "backlog", true), status("todo", "todo", true), status("in_progress", "in_progress", true),
  status("retired", "in_progress", false, "2025-01-01"), status("checking", "in_progress", false),
  status("in_review", "in_review", true), status("blocked", "blocked", true), status("rejected", "cancelled", false),
] });
assert.deepEqual(statuses.map(item => item.category),
  ["unstarted", "unstarted", "started", "started", "started", "started", "started", "closed"]);
const checking = statuses[4];
assert.equal(archiveRequest(statuses[0]), null);
assert.equal(archiveRequest(statuses[3]), null);
assert.deepEqual(archiveRequest(checking), { method: "DELETE", path: "/api/issue-statuses/status-checking" });
assert.equal(definitionBody({ ...checking, category: "done" }, checking), "Data.invalid");
assert.deepEqual(reorder(statuses, checking, -1), {
  category: "started", include_system: true, ids: ["status-checking", "status-in_progress", "status-in_review", "status-blocked"],
});
assert.equal(reorder(statuses, statuses[3], 1), undefined);
assert.equal(reorder(statuses, statuses[6], 1), undefined);
assert.deepEqual(definitionBody({ ...checking, parks_agent: true }, checking),
  { name: "checking", description: "", icon: "", color: "#123456", parks_agent: true });
assert.equal(definitionBody(statuses[0], statuses[0]), "TeamOps.forbidden");
assert.equal(definitionBody(statuses[3], statuses[3]), "TeamOps.forbidden");
assert.deepEqual(definitionBody({ ...blank("status"), name: "Resolved", category: "done", parks_agent: true }),
  { name: "Resolved", category: "done", color: "#3b82f6", icon: "", description: "" });
assert.equal(definitionBody({ ...checking, key: "Todo" }), "Fields.invalidKey");
assert.equal(definitionBody({ ...checking, key: "_bad" }), "Fields.invalidKey");
assert.equal(validDateOnly("2026-02-28"), true);
assert.equal(validDateOnly("2026-02-30"), false);
assert.equal(validHttpUrl("https://example.com/a"), true);
assert.equal(validHttpUrl("javascript:alert(1)"), false);
assert.deepEqual(parsePropertyDraft("text", "  hello "), { ok: true, value: "  hello " });
assert.deepEqual(parsePropertyDraft("text", "   "), { ok: true, value: undefined });
assert.deepEqual(parsePropertyDraft("number", "42.5"), { ok: true, value: 42.5 });
assert.deepEqual(parsePropertyDraft("number", "bad"), { ok: false, errorKey: "Detail.invalidNumber" });
assert.deepEqual(parsePropertyDraft("url", "https://example.com"), { ok: true, value: "https://example.com" });
assert.deepEqual(parsePropertyDraft("url", "ftp://example.com"), { ok: false, errorKey: "Detail.invalidUrl" });
assert.deepEqual(parsePropertyDraft("multi_text", "one\n one \ntwo"), { ok: true, value: ["one", "two"] });
assert.deepEqual(parsePropertyDraft("multi_url", "https://example.com\nbad"), { ok: false, errorKey: "Detail.invalidUrl" });
assert.deepEqual(parsePropertyDraft("select", "demo"), { ok: false, errorKey: "Detail.unsupportedProperty" });

const shared = { name: "Helper", id: "helper-demo", permission_mode: "public_to", invocation_targets: [{ target_type: "workspace" }] };
const targets = actionTargets([
  shared, { ...shared, id: "limited-demo", invocation_targets: [{ target_type: "member" }] },
  { ...shared, id: "inactive-demo", archived_at: "2025-01-01" },
], [
  { name: "Group", id: "group-demo", leader_id: shared.id },
  { name: "Inactive", id: "missing-demo", leader_id: "inactive-demo" },
]);
assert.deepEqual(targets.map(entry => [entry.value, entry.public]),
  [["agent:helper-demo", true], ["agent:limited-demo", false], ["squad:group-demo", true]]);
const action = {
  ...blank("action"), name: "Review", visibility: "public", target: "squad:group-demo", prompt: " Review this issue ",
};
assert.deepEqual(definitionBody(action, undefined, targets), {
  name: "Review", description: "", visibility: "public", assignee_type: "squad", assignee_id: "group-demo", prompt: "Review this issue",
});
assert.equal(definitionBody({ ...action, target: "agent:limited-demo" }, undefined, targets), "Fields.targetError");
assert.equal(definitionBody(action), "Fields.targetError");
for (const prompt of [" ", "{{issue.title}}", "mention://member/demo", "mention://agent/demo", "text".repeat(1001)]) {
  assert.equal(definitionBody({ ...action, prompt }), "Fields.promptError");
}
const personal = {
  id: "action-demo", name: "Review", description: "", assignee_type: "agent", assignee_id: shared.id, prompt: "Review",
  status: "archived", visibility: "private", created_by_id: "viewer-demo", target_public: true, target_missing: false,
};
const actions = read("action", { quick_actions: [personal, { ...personal, id: "other-action", created_by_id: "other-demo" }] });
assert.equal(actions.length, 1);
assert.equal(actions[0].archived, true);
assert.deepEqual(archiveRequest(actions[0]), { method: "PATCH", path: "/api/quick-actions/action-demo", body: { status: "active" } });
assert.deepEqual(archiveRequest({ ...actions[0], archived: false }).body, { status: "archived" });
assert.deepEqual(definitionBody({ ...actions[0], target: "" }, actions[0]), {
  name: "Review", description: "", visibility: "private", assignee_type: "", assignee_id: "", prompt: "Review",
});
