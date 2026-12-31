import assert from "node:assert/strict";
import "./resolve-ts.mjs";

const { buildQueue, followUpQuery } = await import("../client/features/workbench/queue.ts");

const base = {agent_id:"actor",issue_id:"sample",issue_title:"title",created_at:"2026-01-02",id:"example"};
const team = [{id:"actor", owner_id:"viewer", name:"Agent"}];
const notices = [
  {id:"one", type:"new_comment", read:false, issue_id:"sample"},
  {id:"two", type:"agent_question", read:true, issue_id:"second", recipient_id:"viewer"},
  {id:"three", type:"agent_question", issue_id:"third", archived:true},
  {id:"four", type:"agent_question", issue_id:"done", settled_at:"2026-01-01"},
  {id:"five", type:"issue_updated", issue_id:"review", severity:"action_required", recipient_id:"other"},
];
const failed = {...base, id:"problem", status:"failed", created_at:"2026-01-01"};
const running = {...base, status:"running"};
const queued = {...base, id:"queued", issue_id:"queued", status:"queued",agent_id:"someone"};
const build = (runs, mine=true) => buildQueue(notices, runs, team, "viewer", mine);
assert.deepEqual(build([]).decisions.map(item => item.issueId), ["second"]);
const context = { workspaceId: "space", statuses: [
  { key: "shipped", category: "done" }, { key: "abandoned", category: "cancelled" },
  { key: "custom_open", category: "in_progress" },
] };
const assignment = {
  id: "assign", issue_id: "parent", workspace_id: "space", type: "issue_assigned", severity: "action_required",
  recipient_type: "member", recipient_id: "viewer", issue_assignee_type: "member", issue_assignee_id: "viewer",
  issue_status: "custom_open", read: true, created_at: "2026-01-03",
};
const decisionsFor = (items, runs = [], personal = true) => buildQueue(items, runs, team, "viewer", personal, context).decisions;
const notice = (change) => ({ ...assignment, ...change });
const children = notice({ id: "latest", type: "children_done", severity: "info", body: "Latest child" });
const history = [
  notice({ issue_id: "cancelled-a", issue_status: "cancelled" }),
  notice({ issue_id: "cancelled-b", issue_status: "cancelled" }),
  notice({ issue_id: "finished", issue_status: "done", issue_assignee_type: "agent" }),
  children, { ...children, id: "prior", created_at: "2026-01-02", body: "Prior child" },
  { ...children, id: "old", created_at: "2026-01-01", body: "Old child" },
];
for (const rows of [history, [...history].reverse()]) {
  const result = decisionsFor(rows);
  assert.deepEqual(result.map(item => item.issueId), ["parent"]);
  assert.equal(result[0].info, "Latest child");
  assert.equal(result[0].reason, "Desk.childDone");
}
for (const issue_status of ["done", "completed", "closed", "cancelled", "canceled", "shipped", "abandoned"]) {
  assert.equal(decisionsFor([notice({ issue_status, read: false })]).length, 0);
}
for (const change of [
  { workspace_id: "another" }, { recipient_type: "agent" }, { recipient_id: "another" },
  { issue_assignee_id: "another" }, { issue_assignee_type: "agent" }, { issue_assignee_id: null },
  { issue_status: null }, { details: { squad_handoff: "true" } }, { type: "new_comment", read: false },
  { type: "assignee_changed" }, { type: "mentioned", settled_at: "2026-01-04" },
  { type: "agent_question", details: { closed_by_answer: "true" } },
]) assert.equal(decisionsFor([notice(change)], [], false).length, 0);
assert.equal(decisionsFor([assignment]).length, 1);
assert.equal(decisionsFor([notice({ issue_assignee_type: undefined, issue_assignee_id: undefined })]).length, 1);
assert.equal(decisionsFor([notice({ issue_assignee_type: null, issue_assignee_id: null })]).length, 0);
const question = notice({ type: "agent_question", id: "ask", created_at: "2026-01-01", details: { comment_id: "question" } });
for (const rows of [[question, children], [children, question]]) {
  assert.deepEqual(decisionsFor(rows).map(row => row.commentId), ["question"]);
}
const mention = notice({ type: "mentioned", severity: "info", issue_assignee_id: "other" });
const resumed = { ...running, issue_id: "parent", created_at: "2026-01-04", attribution: { originator: { id: "viewer" }, source: "direct_human" } };
assert.equal(decisionsFor([mention]).length, 1);
assert.equal(decisionsFor([mention], [resumed]).length, 0);
assert.equal(decisionsFor([question], [resumed]).length, 1);
assert.equal(decisionsFor([{ ...mention, settled_at: "2026-01-04", snoozed_until: "2026-01-05" }]).length, 1);
assert.equal(build([failed]).failed.length, 1);
assert.equal(build([{ ...failed, failure_reason: "timeout" }]).failed[0].failureReason, "timeout");
assert.equal(build([failed, running, running]).active.length, 1);
assert.equal(build([failed, running]).failed.length, 0);
assert.equal(build([failed, {...base,status:"completed"}]).failed.length, 0);
assert.equal(build([failed, {...base,status:"cancelled"}]).failed.length, 1);
assert.equal(build([queued]).active.length, 0);
assert.equal(build([queued], false).active.length, 1);
assert.equal(build([{...running, restricted:true}],false).active.length,0);
assert.equal(build([{...running,status:"waiting_local_directory"}]).active[0].status,"waiting_local_directory");
assert.equal(build([{...failed,issue_id:"another"}, running]).failed.length, 1);
const mine = { ...failed, agent_id: "shared", attribution: { initiator: { id: "viewer" } } };
const other = { ...running, agent_id: "shared", attribution: { initiator: { id: "other" } } };
assert.equal(build([mine]).failed.length, 1);
assert.equal(build([other, mine]).failed.length, 0);
assert.equal(build([mine, other]).active.length, 0);
assert.equal(build([mine, { ...other, status: "completed" }]).failed.length, 0);
assert.equal(build([{ ...other, status: "completed", created_at: mine.created_at, attempt: 2 }, mine]).failed.length, 0);
assert.equal(build([mine, { ...other, restricted: true }]).failed.length, 1);
assert.equal(build([mine, running]).failed.length, 1);

const alert = { id: "alert", type: "task_failed", severity: "action_required", issue_id: "sample", created_at: "2026-01-01" };
const alerts = (runs, items = [alert]) => buildQueue(items, runs, team, "viewer", true);
const completed = { ...base, status: "completed" };
assert.deepEqual(alerts([{ ...completed, issue_id: "another" }]).failed.map(row => row.issueId), ["sample"]);
assert.equal(alerts([]).decisions.length, 0);
assert.equal(alerts([failed], [alert, { ...alert, id: "duplicate" }]).failed.length, 1);
assert.equal(alerts([failed], [{ ...alert, body: "provider timeout" }]).failed[0].failureReason, "provider timeout");
assert.equal(alerts([running]).failed.length, 0);
assert.equal(alerts([completed]).failed.length, 0);
assert.equal(alerts([failed, completed]).recovered.length, 1);
const lateFailure = { ...failed, created_at: "2026-01-01T09:00Z", completed_at: "2026-01-01T09:10Z" };
const earlySuccess = { ...completed, created_at: "2026-01-01T09:01Z", completed_at: "2026-01-01T09:02Z" };
const overlapping = alerts([lateFailure, earlySuccess], [{ ...alert, created_at: lateFailure.completed_at, task_id: lateFailure.id }]);
assert.equal(overlapping.failed.length, 1);
assert.equal(overlapping.recovered.length, 0);
assert.equal(alerts([earlySuccess, lateFailure], []).failed.length, 1);
assert.equal(alerts([earlySuccess], [{ ...alert, task_id: earlySuccess.id, created_at: lateFailure.completed_at }]).failed.length, 1);
const staleRecovery = alerts([{ ...completed, attempt: 2, created_at: "2025-12-31" }]);
assert.equal(staleRecovery.failed.length, 1);
assert.equal(staleRecovery.recovered.length, 0);
assert.equal(alerts([{ ...completed, restricted: true }]).failed.length, 1);
assert.equal(alerts([{ ...completed, status: "cancelled" }]).failed.length, 1);
assert.equal(alerts([completed], [{ ...alert, details: { agent_id: "another" } }]).failed.length, 1);
assert.equal(alerts([mine, other], [{ ...alert, details: { task_id: mine.id } }]).failed.length, 0);
for (const hidden of [{ archived: true }, { settled_at: "2026-01-03" }, { recipient_id: "other" }, { snoozed_until: "2999-01-01" }]) {
  assert.equal(alerts([], [{ ...alert, ...hidden }]).failed.length, 0);
}
for (const status of ["starting", "retrying", "waiting_local_directory", "queued", "deferred", "waiting", "pending"]) {
  const [row] = build([{ ...running, status, attempt: 2 }]).active;
  assert.equal(row?.status, status);
  assert.equal(row.attempt, 2);
}
const issue = (id, changes = {}) => ({
  id, identifier: id, workspace_id: "space", title: "Demo", status: "custom_open",
  assignee_type: "member", assignee_id: "viewer", updated_at: "2026-01-01", ...changes,
});
const candidates = [
  issue("parent"), issue("sample"), issue("queued"), issue("foreign-failure"), issue("notice-only"),
  issue("finished", { status: "shipped" }), issue("cancelled", { status: "abandoned" }),
  issue("closed", { status_category: "closed" }), issue("done", { status: "done" }),
  issue("archived", { archived_at: "2026-01-02" }), issue("outside", { workspace_id: "elsewhere" }),
  issue("no-status", { status: null }), issue("invalid/path"),
  issue("unassigned", { assignee_id: null, assignee_type: null, updated_at: "2026-01-05" }),
  issue("team", { assignee_id: "other", updated_at: "2026-01-04" }),
  issue("own-agent", { assignee_type: "agent", assignee_id: "actor", status: "blocked", updated_at: "2026-01-02" }),
  issue("idle", { title: "Current", updated_at: "2026-01-03" }), issue("idle"),
];
const follow = (personal, runs = [running]) => buildQueue(
  [question, { ...alert, issue_id: "notice-only" }],
  [...runs, queued, { ...failed, id: "foreign", issue_id: "foreign-failure", agent_id: "someone" }],
  team, "viewer", personal, { ...context, issues: candidates },
);
const personal = follow(true);
assert.deepEqual(personal.followUp?.map(item => item.issueId), ["idle", "own-agent"]);
assert.equal(personal.followUp[0].title, "Current");
assert.equal(personal.followUp[1].info, "Agent");
assert.deepEqual(follow(false, [failed]).followUp.map(item => item.issueId), ["unassigned", "team", "idle", "own-agent"]);
const retry = follow(true, [failed, completed]);
assert.equal(retry.followUp.find(item => item.issueId === "sample")?.recovered, true);
assert.equal(retry.recovered.length, 0);
const params = followUpQuery(context.statuses, team, "viewer");
assert.equal(params.status_categories, "in_progress");
assert.equal(params.assignee_ids, "viewer,actor");
assert.ok(!params.fields.includes("description"));
assert.equal(followUpQuery([], team).assignee_ids, undefined);
assert.equal(followUpQuery([], Array.from({ length: 100 }, (_, index) => ({ ...team[0], id: "agent-" + index })), "viewer").assignee_ids, undefined);
console.log("workbench queue passed");
