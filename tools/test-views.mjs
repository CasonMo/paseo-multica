import assert from "node:assert/strict";
import { pageInfo, pageRequest } from "../client/data/queries.ts";
import {
  columnKeys, condition, defaults, group, laneField, localDay, modes, restoreView, routeScope, savedView, tableQuery,
  validDay, validValue, viewDefinition,
} from "../client/features/issues/views/view.ts";
import {
  groupRows, issuePage, propertyValues, rowsRequest, timeline,
} from "../client/features/issues/views/issues.ts";
import { listPredicate, listQuery } from "../client/features/issues/views/fallback.ts";
import "./resolve-ts.mjs";
const { boardTitleLines, commentDelta, isAssigneeField, markSeen, moveRequest, saveTitleLines } = await import("../client/features/issues/views/board.ts");

const statuses = [
  { key: "todo", category: "unstarted" },
  { key: "in_progress", category: "started" },
  { key: "custom_review", category: "in_review" },
  { key: "custom_done", category: "done" },
];
const today = "2024-02-29";
assert.ok(isAssigneeField("负责人"));
assert.ok(isAssigneeField("Assignee"));
assert.equal(isAssigneeField("Reviewer"), false);
assert.equal(isAssigneeField("项目负责人"), false);
assert.equal(boardTitleLines("demo"), 2);
saveTitleLines("demo", 0);
assert.equal(boardTitleLines("demo"), 0);
assert.equal(boardTitleLines("other"), 2);
saveTitleLines("demo", 6);
assert.equal(boardTitleLines("demo"), 6);
saveTitleLines("demo", -1);
assert.equal(boardTitleLines("demo"), 6);
assert.equal(commentDelta("demo", "one", 7), 0);
markSeen("demo", "one", 3);
assert.equal(commentDelta("demo", "one", 7), 4);
assert.equal(commentDelta("demo", "one", 2), 0);
assert.equal(commentDelta("other", "one", 7), 0);
assert.equal(commentDelta("demo", "other", 7), 0);
markSeen("demo", "one", 0);
assert.equal(commentDelta("demo", "one", 1), 1);
const stored = new Map();
globalThis.localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };
saveTitleLines("persisted", 0);
markSeen("persisted", "sample", 5);
const reloaded = await import("../client/features/issues/views/board.ts?reloaded");
assert.equal(reloaded.boardTitleLines("persisted"), 0);
assert.equal(reloaded.commentDelta("persisted", "sample", 7), 2);
delete globalThis.localStorage;
const moving = { id: "demo", status: "todo", assignee_id: "unchanged", assignee_type: "agent" };
assert.deepEqual(moveRequest(moving, "custom_review", statuses), {
  method: "PUT", path: "/api/issues/demo", body: { status: "custom_review" },
});
assert.equal(moveRequest(moving, "todo", statuses), null);
assert.equal(moveRequest(moving, "unknown", statuses), null);
assert.equal(moveRequest({ ...moving, id: "../other" }, "custom_review", statuses), null);
const mine = routeScope({ view: "mine", project: "project-demo" });
const settings = {
  ...defaults("list"),
  search: "  sample  ",
  sortBy: "property:estimate",
  sortDirection: "asc",
  grouping: "priority",
  advancedFilter: group([
    { ...group([condition("status", ["custom_review"]), condition("priority", ["high"])]), match: "any" },
    condition("assignee", ["none"], true),
    condition("property:estimate", [{ op: "gte", value: "0" }]),
    condition("dueDate", ["today"]),
  ]),
  dateFilter: { field: "updated_at", preset: "last_3_days" },
};
const query = tableQuery(mine, settings, statuses, today, []);
assert.deepEqual(query.scope, { kind: "project", project_id: "project-demo" });
assert.deepEqual(query.filters.relations, ["assigned", "my_agents"]);
assert.equal(query.search, "sample");
assert.deepEqual(query.sort, { field: "property:estimate", direction: "asc" });
assert.deepEqual(query.filters.advanced.children[1], { field: "assignees", negate: true, values: ["none"] });
assert.equal(query.filters.advanced.children[0].children[0].field, "statuses");
assert.equal(query.filters.advanced.children[3].field, "due_dates");
assert.equal(query.filters.today, today);
assert.equal(localDay(new Date(query.filters.date.start)), "2024-02-27");
assert.equal(localDay(new Date(query.filters.date.end)), "2024-03-01");
assert.deepEqual(Object.keys(modes).sort(), ["board", "gantt", "list", "swimlane", "table"]);
for (const viewMode of Object.keys(modes)) {
  assert.deepEqual(tableQuery(mine, { ...settings, viewMode, grouping: "project" }, statuses, today, []), query);
}
assert.deepEqual(routeScope({ view: "constructor", project: "../invalid" }), { view: "all", project: "" });
assert.deepEqual(tableQuery(routeScope({ view: "active" }), defaults("board"), statuses, today, []).filters.statuses,
  ["in_progress", "custom_review"]);
assert.deepEqual(tableQuery(routeScope({ view: "done" }), defaults("board"), statuses, today, []).filters.statuses,
  ["custom_done"]);
assert.equal(laneField("status"), "assignee");
assert.deepEqual(columnKeys("active", statuses, group([condition("status", ["in_progress"], true)])), ["custom_review"]);
assert.equal(columnKeys("all", statuses, settings.advancedFilter).length, statuses.length);
assert.equal(laneField("project"), "project");
assert.equal(validDay("2023-02-29"), false);
assert.equal(validDay(today), true);
assert.equal(validDay("1900-02-29"), false);
assert.equal(validDay("2000-02-29"), true);
assert.equal(validDay("2027-1-01"), false);
assert.equal(validValue("number", "0"), true);
assert.equal(validValue("number", "NaN"), false);
assert.equal(validValue("url", "invalid"), false);

const definition = viewDefinition(mine, settings, statuses);
const saved = savedView({
  ...definition, name: "Example", id: "view-demo", owner_id: "member-demo", revision: 4, visibility: "workspace",
});
const restored = restoreView(saved);
assert.equal(restored.settings.grouping, "priority");
assert.deepEqual(tableQuery(restored.scope, restored.settings, statuses, today, []), query);
assert.equal(savedView({ ...saved, definition_version: 2 }), undefined);
assert.equal(savedView({ ...saved, id: "../outside" }), undefined);
assert.equal(restoreView({ ...saved, scope_id: null }), null);
assert.equal(restoreView({ ...saved, query: { advancedFilter: { type: "group", children: [null] } } }), null);
const native = restoreView({
  ...saved, scope_type: "workspace", scope_id: null, scope_variant: "agents",
  query: {
    assigneeFilters: [{ type: "member", id: "member-demo" }], includeNoAssignee: true, labelFilters: ["label-demo"],
    negatedFilters: ["label"], propertyFilters: { estimate: [{ op: "lt", value: "5" }] },
    agentIdleFilter: true, unreadFilter: true,
  },
});
const converted = tableQuery(native.scope, native.settings, statuses, today, ["issue-demo"]);
assert.deepEqual(converted.scope.assignee_types, ["agent", "squad"]);
assert.equal(converted.filters.idle_only, true);
assert.deepEqual(converted.filters.unread_issue_ids, ["issue-demo"]);
assert.deepEqual(converted.filters.advanced.children, [
  { field: "assignees", values: ["member:member-demo", "none"] },
  { field: "label_ids", values: ["label-demo"], negate: true },
  { field: "property:estimate", values: [{ op: "lt", value: "5" }] },
]);

const example = {
  id: "issue-demo", identifier: "DEMO-1", title: "Sample", priority: "medium", status: "custom_review",
  created_at: today, updated_at: today, assignee_id: "agent-demo", assignee_type: "agent",
  start_date: "2024-02-27", due_date: today, project_id: "project-demo",
  properties: { estimate: 0, checked: false, tags: ["second", "first"] },
};
const others = [
  { ...example, id: "other", properties: { tags: ["first", "second"] }, start_date: null, due_date: null },
  { ...example, id: "single", status: "unknown", start_date: null },
  { ...example, id: "reversed", start_date: "2024-03-01", status: "todo" },
];
const issues = [example, ...others];
const page = issuePage({ rows: [{ issue: example }], total: 2, next_cursor: "cursor-demo" });
assert.equal(page.issues[0].id, example.id);
assert.equal(issuePage({ rows: [{ issue: example, comment_count: 5 }], total: 1 }).issues[0].comment_count, 5);
const info = pageInfo({ data: page }, 1, 1);
assert.equal(info.hasMore, true);
const request = pageRequest("/api/issues/table/rows", 50, 1, info.cursor);
const body = rowsRequest(query, request.limit, request.before);
assert.deepEqual(body.page, { limit: 50, cursor: "cursor-demo" });
assert.equal("offset" in body.page, false);
assert.equal(body.group.kind, "none");
assert.equal(body.hierarchy.enabled, false);
assert.equal(pageInfo({ data: page }, 2, 1, new Set([info.cursor])).hasMore, false);
assert.deepEqual(pageRequest("/api/issues", 50, 50), { limit: 50, offset: 50 });
assert.throws(() => issuePage({ rows: [{ issue: null }] }));
const byStatus = groupRows(issues, "status", statuses.map(status => status.key));
assert.equal(byStatus.get("custom_review").length, 2);
assert.equal(byStatus.get("unknown").length, 1);
assert.equal([...byStatus.values()].flat().length, issues.length);
assert.equal(groupRows(issues, "property:tags").size, 1);
assert.deepEqual(example.properties.tags, ["second", "first"]);
assert.deepEqual(propertyValues(example, "estimate"), ["0"]);
assert.deepEqual(propertyValues(example, "checked"), ["false"]);
const gantt = timeline(issues, today);
assert.equal(gantt.spans.get(example.id).end - gantt.spans.get(example.id).start, 2);
assert.equal(gantt.spans.has("other"), false);
assert.equal(gantt.spans.get("single").start, gantt.spans.get("single").end);
assert.equal(gantt.spans.get("reversed").reversed, true);
assert.equal(timeline([], today).ticks.length, 1);
assert.ok(timeline([{ ...example, start_date: "1900-01-01", due_date: "2200-01-01" }], today).ticks.length <= 32);

const source = {
  today, userId: "member-demo", agents: [{ id: "agent-demo", owner_id: "member-demo", archived_at: today }],
  squads: [], working: new Map(), subscribed: [], projects: [],
};
const active = routeScope({ view: "active" });
const cleared = { ...defaults("board"), advancedFilter: { ...group(), match: "any" } };
const unfiltered = tableQuery(active, cleared, statuses, today, []);
assert.equal(unfiltered.filters.advanced, undefined);
assert.deepEqual(issues.filter(listPredicate(active, cleared, unfiltered, source)), issues.slice(0, 2));
assert.deepEqual(columnKeys("active", statuses, cleared.advancedFilter), unfiltered.filters.statuses);
const unreadOnly = { ...cleared, unreadFilter: true };
for (const ids of [[], [example.id], []]) {
  const spec = tableQuery(active, unreadOnly, statuses, today, ids);
  assert.deepEqual(spec.filters.unread_issue_ids, ids);
  assert.deepEqual(issues.filter(listPredicate(active, unreadOnly, spec, source)).map(issue => issue.id), ids);
}
const matches = listPredicate(mine, settings, query, source);
assert.equal(matches(example), true);
assert.equal(matches({ ...example, assignee_id: source.userId, assignee_type: "member" }), true);
assert.equal(matches({ ...example, assignee_id: "other" }), false);
assert.equal(matches({ ...example, project_id: "other" }), false);
assert.equal(matches({ ...example, properties: { estimate: -2 } }), false);
assert.equal(matches({ ...example, due_date: "2024-03-01" }), false);
assert.equal(matches({ ...example, status: "todo", priority: "high" }), true);
assert.equal(listQuery(mine, query).q, "sample");
assert.equal(listQuery(mine, query).project_id, "project-demo");
assert.equal(listQuery(mine, query, source.userId, source.agents).assignee_ids, "member-demo,agent-demo");
assert.equal(listQuery(mine, query, source.userId).assignee_ids, undefined);
