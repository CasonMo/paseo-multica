import assert from "node:assert/strict";
import { dedupeItemsById } from "../client/workbench/pagination.ts";
import { orderBoardStatuses } from "../client/workbench/board-columns.ts";
import { parseCommentCount } from "../server/comment-count.ts";
import { issueCommentCountsRpc, issueInsightsRpc, taskLogRpc } from "../shared/contracts.ts";

// Polling re-fetches loaded pages and dedupes overlapping rows by id.
const merged = dedupeItemsById([{ id: "a" }, { id: "b" }, { id: "a" }, { id: "c" }]);
assert.deepEqual(merged.map((item) => item.id), ["a", "b", "c"]);

// Workflow columns: steps order wins, closed bucket last, missing statuses appended.
const statuses = [
  { key: "backlog", category: "backlog", is_system: true },
  { key: "todo", category: "todo", is_system: true },
  { key: "in_progress", category: "in_progress", is_system: true },
  { key: "in_review", category: "in_review", is_system: true },
  { key: "blocked", category: "blocked", is_system: true },
  { key: "done", category: "done", is_system: true },
  { key: "cancelled", category: "cancelled", is_system: true },
  { key: "v1", category: "cancelled" },
  { key: "v2", category: "cancelled" },
];
const steps = ["backlog", "todo", "in_progress", "in_review", "v1", "v2", "blocked", "done", "cancelled"].map((k) => ({ status_key: k }));
assert.deepEqual(
  orderBoardStatuses(statuses, steps).map((s) => s.key),
  ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "v1", "v2", "cancelled"],
);
// Workflow order inside a bucket must change the column order.
const reordered = ["backlog", "todo", "blocked", "in_review", "in_progress", "done", "cancelled", "v1", "v2"].map((k) => ({ status_key: k }));
assert.deepEqual(
  orderBoardStatuses(statuses, reordered).map((s) => s.key),
  ["backlog", "todo", "blocked", "in_review", "in_progress", "done", "cancelled", "v1", "v2"],
);
const partial = steps.filter((s) => ["backlog", "todo", "done"].includes(s.status_key));
assert.deepEqual(
  orderBoardStatuses(statuses, partial).map((s) => s.key),
  ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled", "v1", "v2"],
);

// Comment counts accept only non-negative integers from a known shape.
assert.equal(parseCommentCount([1, 2, 3]), 3);
assert.equal(parseCommentCount({ total: 25 }), 25);
assert.equal(parseCommentCount({ comments: [1, 2] }), 2);
assert.equal(parseCommentCount({ total: -1 }), null);
assert.equal(parseCommentCount({ total: 1.5 }), null);
assert.equal(parseCommentCount({ total: "25" }), null);
assert.equal(parseCommentCount(null), null);

// RPC validation rejects path-unsafe ids and negative counts.
const countsInput = issueCommentCountsRpc.input;
assert.equal(countsInput.safeParse({ issueIds: ["01a2b81a-8bae-7b7e-840d-83a3168629ba"] }).success, true);
assert.equal(countsInput.safeParse({ issueIds: ["../issues"] }).success, false);
assert.equal(issueCommentCountsRpc.output.safeParse({ counts: { a: -1 } }).success, false);
const insightsOutput = issueInsightsRpc.output;
assert.equal(
  insightsOutput.safeParse({
    runs: [],
    usage: {},
    timeline: [],
    comments: [],
    failed: { runs: false, usage: false, timeline: false, comments: true },
    error: "err.insights_partial",
  }).success,
  true,
);

assert.equal(taskLogRpc.input.safeParse({ taskId: "t1", serverId: "s1", workspaceId: "w1" }).success, true);
assert.equal(taskLogRpc.input.safeParse({ taskId: "t1" }).success, true);

console.log("review-fix regression cases passed");
