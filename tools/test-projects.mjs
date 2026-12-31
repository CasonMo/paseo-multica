import assert from "node:assert/strict";
import {
  projectForDetail, projectChanges, validTime, validQuietHours, projectCounts, resourceBody, resourceDraft, workflowMapping,
} from "../client/features/projects/project.ts";
import {
  visibleSessions, searchMessages, movedTaskIds, cancelTask, wakeupAction, wakeupTiming, projectSchedule,
} from "../client/features/chat/chat.ts";

const project = {
  id: "project-demo", workspace_id: "workspace-demo", title: "Demo", description: "Text",
  description_revision: 3, status: "planned", priority: "none",
};
const target = value => projectForDetail(value, project.id, project.workspace_id);
assert.equal(target(project), project);
for (const invalid of [null, { id: "other" }, { workspace_id: "other" }, { workspace_id: undefined }, { title: " " }]) {
  assert.equal(target(invalid && { ...project, ...invalid }), null);
}
const draft = {
  title: " Next ", description: "Updated", status: "paused", priority: "none", start: "", due: "",
  leadId: "", visibility: "workspace",
};
assert.deepEqual(projectChanges({ ...project, title_redacted: true, description_redacted: true }, draft), { status: "paused" });
assert.deepEqual(projectChanges({ ...project, description_redacted: true }, draft), { title: "Next", status: "paused" });
assert.deepEqual(projectChanges({ ...project, title_redacted: true, status_redacted: true }, draft), {
  description: "Updated", expected_description_revision: 3,
});
assert.deepEqual(projectChanges(project, { ...draft, title: "Demo", status: "planned", description: "" }), {
  description: null, expected_description_revision: 3,
});
assert.deepEqual(projectChanges({ ...project, lead_type_redacted: true, start_date_redacted: true }, {
  ...draft, leadId: "member:demo", start: "2028-02-29", title: "Demo", description: "Text",
}), { status: "paused" });
assert.deepEqual(projectChanges(null, { ...draft, description: "" }), {
  title: "Next", status: "paused", priority: "none", visibility: "workspace",
});
assert.equal(validTime("00:00", "UTC"), true);
assert.equal(validTime("23:60", "UTC"), false);
assert.deepEqual(projectCounts({ issue_count: 9, done_count: 4 }), { completed: 4, scope: 9 });
assert.deepEqual(projectCounts({ issue_count: 9, done_count: 4, progress: { completed: 2, scope: 7 } }), { completed: 2, scope: 7 });
const quiet = { enabled: true, start: "22:00", end: "07:30", timezone: "UTC" };
assert.ok(validQuietHours(quiet));
assert.ok(!validQuietHours({ ...quiet, end: quiet.start }));
assert.ok(!validQuietHours({ ...quiet, start: "24:00" }));
assert.ok(!validQuietHours({ ...quiet, timezone: "Invalid/Zone" }));

const repo = { ...resourceDraft(), url: " https://example.com/demo.git ", ref: "feature/demo", sparse: "src\n\ntools " };
assert.deepEqual(resourceBody(repo), {
  resource_type: "github_repo", label: null,
  resource_ref: { url: "https://example.com/demo.git", ref: "feature/demo", sparse_paths: ["src", "tools"] },
});
for (const url of ["relative", "file:///tmp", "https://example.com/demo?x=1", "https://user@example.com/demo"]) {
  assert.equal(resourceBody({ ...repo, url }), null);
}
for (const ref of ["@{bad", "bad..branch", "-unsafe", "ref name", "main.lock", ".hidden"]) {
  assert.equal(resourceBody({ ...repo, ref }), null);
}
for (const sparse of ["../other", "src/.git", "/root", "src//other", "demo/./test"]) {
  assert.equal(resourceBody({ ...repo, sparse }), null);
}
const existing = {
  id: "<resource-id>", resource_type: "github_repo", label: "Demo",
  resource_ref: { url: "git@example.com:demo/repo.git", default_branch_hint: "main", ref: "v1" },
};
assert.deepEqual(resourceBody(resourceDraft(existing)), { resource_ref: existing.resource_ref, label: "Demo" });
assert.equal(resourceBody(resourceDraft({ ...existing, label_redacted: true })), null);
assert.equal(resourceBody(resourceDraft({ ...existing, resource_ref: { ...existing.resource_ref, ref_redacted: true } })), null);
const local = { ...resourceDraft(), type: "local_directory", daemon: "<daemon-id>", label: " Demo ", mode: "worktree" };
assert.equal(resourceBody({ ...local, path: "relative" }), null);
assert.equal(resourceBody({ ...local, path: "/demo", daemon: "" }), null);
for (const path of ["/demo", "C:\\demo", "\\\\share\\demo"]) {
  assert.deepEqual(resourceBody({ ...local, path }), {
    resource_type: "local_directory", label: "Demo",
    resource_ref: { local_path: path, daemon_id: "<daemon-id>", label: "Demo", execution_mode: "worktree" },
  });
}
const required = [{ status_key: "old", issue_count: 3, suggested_status_key: "done" }];
assert.deepEqual(workflowMapping(required, ["done"], {}), { old: "done" });
assert.deepEqual(workflowMapping(required, ["todo", "done"], { old: "todo" }), { old: "todo" });
assert.equal(workflowMapping(required, ["todo"], {}), null);
assert.deepEqual(workflowMapping([], [], {}), {});

const sessions = [
  { id: "recent", title: "Planning", status: "active", agent_id: "bot", updated_at: "2027-05-04" },
  { id: "pinned", title: "Notes", pinned: true, status: "active", last_message: { content: "Design" }, updated_at: "2027-05-01" },
  { id: "archived", status: "archived", title: "Archive" },
];
const names = new Map([["bot", { name: "Test agent" }]]);
assert.deepEqual(visibleSessions(sessions, names, "active", "").map(item => item.id), ["pinned", "recent"]);
assert.deepEqual(visibleSessions(sessions, names, "active", " design "), [sessions[1]]);
assert.deepEqual(visibleSessions(sessions, names, "active", "AGENT"), [sessions[0]]);
assert.deepEqual(visibleSessions(sessions, names, "archived", ""), [sessions[2]]);
assert.deepEqual(visibleSessions(sessions, names, "pinned", ""), [sessions[1]]);
const messages = [{ content: "Earlier [Demo]" }, { content: "Later" }];
assert.deepEqual(searchMessages(messages, " [demo] "), [messages[0]]);
assert.deepEqual(searchMessages(messages, ""), messages);

const tasks = [{ task_id: "first" }, { task_id: "next" }, { task_id: "last" }];
assert.deepEqual(movedTaskIds(tasks, 1, -1), ["next", "first", "last"]);
assert.deepEqual(movedTaskIds(tasks, 1, 1), ["first", "last", "next"]);
assert.equal(movedTaskIds(tasks, 0, -1), null);
assert.equal(movedTaskIds([tasks[0], tasks[0]], 0, 1), null);
assert.equal(tasks[0].task_id, "first");
assert.deepEqual(cancelTask("<session-id>", "<task-id>", true), {
  method: "POST", path: "/api/tasks/<task-id>/cancel",
  query: { expected_status: "queued", chat_session_id: "<session-id>", queue_action: "remove" },
});
assert.equal(cancelTask("<session-id>", "<task-id>", false).query, undefined);

const now = new Date(2027, 2, 1, 9, 0).getTime();
const later = new Date(2027, 2, 1, 10, 0).toISOString();
assert.deepEqual(wakeupTiming("at", "2027-03-01 10:00", "", now), { at: later });
assert.deepEqual(wakeupTiming("condition", "2027-03-01 10:00", "", now), { expires_at: later });
assert.deepEqual(wakeupTiming("check", "2027-03-01 10:00", "600", now), { expires_at: later, interval_seconds: 600 });
assert.deepEqual(wakeupTiming("check", "2027-03-01 10:00", "600", now, 600), { expires_at: later });
assert.equal(wakeupTiming("check", "2027-03-01 10:00", "599", now), null);
assert.equal(wakeupTiming("check", "2027-03-03 10:00", "600", now), null);
assert.equal(wakeupTiming("condition", "2027-03-10 10:00", "", now), null);
for (const value of ["2027-03-01 09:00", "2027-04-02 09:00", "2027-03-32 10:00", "2027-03-01 24:01", "invalid"]) {
  assert.equal(wakeupTiming("at", value, "", now), null);
}
const cancelled = { status: "cancelled", end_reason: "cancelled_by_user", ended_at: new Date(now).toISOString() };
assert.equal(wakeupAction(cancelled, now + 60_000), "restore");
assert.equal(wakeupAction(cancelled, now + 601_000), null);
assert.equal(wakeupAction({ status: "expired", last_task_id: "last", last_task_status: "failed" }, now), "retry");
assert.equal(wakeupAction({ status: "fired", last_task_id: "last", last_task_status: "completed" }, now), null);
const session = { id: "<session-id>", project_id: "<project-id>", agent_id: "<agent-id>", status: "active" };
assert.equal(projectSchedule(session, "Demo", "Review"), null);
assert.equal(projectSchedule({ ...session, is_project_main: true, status: "archived" }, "Demo", "Review"), null);
assert.deepEqual(projectSchedule({ ...session, is_project_main: true }, " Demo ", " Review "), {
  title: "Demo", description: "Review", execution_mode: "chat_turn", assignee_type: "agent",
  assignee_id: session.agent_id, project_id: session.project_id, target_chat_session_id: session.id,
});
