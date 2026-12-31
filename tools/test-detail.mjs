import "./resolve-ts.mjs";
import assert from "node:assert/strict";
import {
  activeStatus,
  answerBody,
  canInvoke,
  canSupplement,
  commentNotice,
  commentSource,
  eligibleAgents,
  hideToolDetails,
  isIssueComment,
  issueLinkTarget,
  issuePatch,
  memberIdentity,
  parseQuestion,
  questionState,
  runStatusLabel,
  treeRows,
  validId,
  webUrl,
} from "../client/features/issues/detail/detail.ts";
const { formatCost, logSteps, logText } = await import("../client/features/issues/detail/logs.ts");
const { commentBody, draftKey, quoteText, readDraft, updateDraft } = await import("../client/features/issues/detail/drafts.ts");

const options = [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }];
const single = { id: "first", type: "single", title: "Choose one", options };
const multiple = { id: "second", type: "multiple", title: "Choose several", options };
const card = { author_type: "agent", question: { questions: [single, multiple] } };
const local = { ...card, id: "question-demo", issue_id: "issue-demo" };
assert.ok(isIssueComment(local, "issue-demo"));
assert.equal(isIssueComment(local, "other-demo"), false);
assert.equal(isIssueComment({ ...local, issue_id: undefined }, "issue-demo"), false);
assert.equal(isIssueComment({ ...local, id: "../bad" }, "issue-demo"), false);
assert.equal(commentNotice(local), undefined);
assert.equal(commentNotice({ ...local, body_truncated: true }), "Detail.commentTruncated");
assert.equal(commentNotice({ ...local, content_redacted: true }), "Detail.commentRedacted");
assert.equal(commentSource({ author_type: "member", actor_source: "mcp" }), "Detail.viaMcp");
assert.equal(commentSource({ author_type: "agent", actor_source: "cli" }), "Detail.viaCli");
assert.equal(commentSource({ author_type: "member", content: "MCP" }), undefined);
assert.equal(commentSource({ actor_source: "unknown" }), undefined);

const issue = { title: "Title", description: "Original" };
assert.deepEqual(issuePatch(issue, issue), {});
assert.deepEqual(issuePatch(issue, { title: " New " }), { title: "New" });
assert.deepEqual(issuePatch(issue, { description: "" }), { description: "" });
assert.deepEqual(issuePatch({ ...issue, title_redacted: true }, { title: "Masked", description: "Edit" }), { description: "Edit" });
assert.deepEqual(issuePatch({ ...issue, description_redacted: true }, { title: "Edit", description: "Masked" }), { title: "Edit" });
assert.deepEqual(issuePatch({ ...issue, title_redacted: true, description_redacted: true }, { title: "", description: "" }), {});
const question = parseQuestion(card);
assert.ok(question);
assert.equal(parseQuestion({ ...card, author_type: "member" }), null);
assert.equal(parseQuestion({ ...card, deleted_at: "removed" }), null);
assert.equal(parseQuestion({ ...card, question: { questions: [single, single] } }), null);
assert.equal(parseQuestion({ ...card, question: { questions: [{ ...single, options: [] }] } }), null);
assert.equal(questionState(card), "open");
assert.equal(questionState({ ...card, question_answer_comment_id: "<answer>" }), "answered");
assert.equal(questionState({ ...card, question_answered_at: "closed" }), "answered");
assert.equal(questionState({ ...card, question_answered_at: "closed", question_dismissed: true }), "dismissed");
assert.equal(answerBody(question, {}, " ", []), null);
assert.equal(answerBody(question, { first: { option_ids: ["yes", "no"] } }, "", []), null);
assert.equal(answerBody(question, { first: { option_ids: ["yes"], other: "other" } }, "", []), null);
assert.equal(answerBody(question, { second: { option_ids: ["missing"] } }, "", []), null);
assert.equal(answerBody(question, {}, "text", [{ quote: "quoted", note: " " }]), null);
assert.equal(answerBody(question, {}, "text", [{ quote: "x".repeat(4001), note: "note" }]), null);
assert.equal(answerBody(question, {}, "x".repeat(2001), []), null);
assert.equal(answerBody({ questions: [{ ...single, allow_other: false }] }, { first: { option_ids: [], other: "custom" } }, "", []), null);
assert.deepEqual(answerBody(question, {}, " note ", []), { answers: [], note: "note" });
assert.deepEqual(answerBody(question, {}, "", [{ quote: " passage ", note: " note " }]),
  { answers: [], annotations: [{ quote: "passage", note: "note" }] });
assert.deepEqual(answerBody(question, { second: { option_ids: ["yes", "yes", "no"], other: " more " } }, "", []),
  { answers: [{ question_id: "second", option_ids: ["yes", "no"], other: "more" }] });
assert.deepEqual(answerBody(question, { first: { option_ids: [], other: " free " } }, "", []),
  { answers: [{ question_id: "first", option_ids: [], other: "free" }] });

const slot = draftKey("<scope>", "<issue>", "<thread>");
updateDraft(slot, {
  text: quoteText("[@Demo](mention://agent/old)\r\nsecond") + "@Demo reply",
  replyId: "<child>", mentions: [{ id: "<agent>", name: "Demo" }], files: [{ id: "<attachment>", filename: "example.txt" }],
});
assert.deepEqual(commentBody(readDraft(slot), "<thread>"), {
  content: "> @Demo\n> second\n\n[@Demo](mention://agent/<agent>) reply",
  parent_id: "<child>", attachment_ids: ["<attachment>"],
});
assert.equal(readDraft(draftKey("<another-scope>", "<issue>", "<thread>")).text, "");
assert.equal(readDraft(draftKey("<scope>", "<other-issue>", "<thread>")).text, "");
assert.equal(readDraft(draftKey("<scope>", "<issue>", "root")).files.length, 0);
assert.notEqual(draftKey("demo:one", "two", "root"), draftKey("demo", "one:two", "root"));
updateDraft(slot, { sending: true });
updateDraft(slot, { text: "replacement" });
assert.match(readDraft(slot).text, /reply$/);
updateDraft(slot, { sending: false, text: "", replyId: undefined });
assert.deepEqual(commentBody(readDraft(slot)), { content: "example.txt", attachment_ids: ["<attachment>"] });
updateDraft(slot, null);
assert.deepEqual(readDraft(slot).mentions, []);

const supplement = draftKey("scope-demo", "issue-demo", "supplement:run-demo");
updateDraft(supplement, { text: "Instruction", sending: true, requestId: "request-demo" });
updateDraft(supplement, { text: "Changed", requestId: undefined });
updateDraft(supplement, { sending: false });
assert.equal(readDraft(supplement).requestId, "request-demo");
assert.equal(readDraft(supplement).text, "Instruction");
updateDraft(supplement, null);

const storageMap = new Map();
globalThis.localStorage = {
  getItem: (key) => storageMap.get(key) ?? null,
  setItem: (key, value) => storageMap.set(key, String(value)),
  removeItem: (key) => storageMap.delete(key),
};
const persisted = draftKey("scope-demo", "issue-demo", "persisted");
updateDraft(persisted, { text: "saved draft", sending: true });
assert.equal(storageMap.size, 1);
assert.match([...storageMap.values()][0], /saved draft/);
assert.doesNotMatch([...storageMap.values()][0], /"sending"/);
updateDraft(persisted, null);
assert.equal(storageMap.size, 0);
delete globalThis.localStorage;

assert.equal(validId("issue-example"), true);
assert.equal(validId("../other"), false);
assert.equal(validId("issue?field=example"), false);
assert.deepEqual(memberIdentity({ id: "<member>", userId: "<user>", role: "Guest" }),
  { id: "<user>", role: "guest", avatar_url: null, name: "" });
assert.deepEqual(memberIdentity({ id: "<member>", user_id: "<user>", user: { name: "Demo" }, role: "admin" }),
  { id: "<user>", role: "admin", avatar_url: null, name: "Demo" });
const owned = { id: "<owned>", owner_id: "<user>", permission_mode: "private", runtime_id: "<runtime>" };
const shared = { ...owned, id: "<shared>", owner_id: "<other>", permission_mode: "public_to",
  invocation_targets: [{ target_type: "member", target_id: "<user>" }] };
assert.equal(canInvoke(owned, "<other>"), false);
assert.equal(canInvoke(shared, "<other-member>"), false);
assert.equal(canInvoke({ ...shared, invocation_targets: [{ target_type: "workspace" }] }, "<member>"), true);
assert.equal(canInvoke({ ...shared, invocation_targets: [{ target_type: "team", target_id: "<user>" }] }, "<user>"), false);
const run = { id: "run-demo", issue_id: "issue-demo", agent_id: owned.id, status: "running", can_supplement: true };
assert.ok(canSupplement("issue-demo", run, owned, "<user>"));
assert.equal(canSupplement("issue-demo", run, owned, "<other>"), false);
assert.equal(canSupplement("issue-demo", run, undefined, "<user>"), false);
assert.equal(canSupplement("issue-demo", run, shared, "<user>"), false);
for (const change of [{ can_supplement: false }, { issue_id: "other" }, { status: "completed" }, { restricted: true }]) {
  assert.equal(canSupplement("issue-demo", { ...run, ...change }, owned, "<user>"), false);
}
assert.deepEqual(eligibleAgents([
  owned, shared, { ...owned, id: "<archived>", archived_at: "archived" },
  { ...owned, id: "<missing>", runtime_id: "" }, { ...owned, id: "<unbound>", runtime_bound: false },
], "<user>", "<owned>"), [shared]);
const hidden = { ...owned, tool_details_visibility: "restricted" };
assert.equal(hideToolDetails(hidden, "<other>", "member"), true);
assert.equal(hideToolDetails(hidden, "<user>", "member"), false);
assert.equal(hideToolDetails(hidden, "<other>", "admin"), false);
assert.equal(hideToolDetails(owned, "<guest>", "guest"), true);
for (const status of ["running", "queued", "waiting_local_directory", "deferred", "dispatched", "starting", "retrying", "waiting", "pending"]) assert.ok(activeStatus(status), status);
for (const status of ["failed", "cancelled", "completed"]) assert.equal(activeStatus(status), false);
const translate = (key, args) => args ? key + ":" + args.a : key;
assert.equal(runStatusLabel(translate, { status: "starting" }), "Desk.starting");
assert.equal(runStatusLabel(translate, { status: "waiting_local_directory", attempt: 2 }), "Desk.waiting_local_directory · Detail.attempt:2");

const rows = treeRows([
  { id: "<root>", parent_issue_id: "<leaf>" },
  { id: "<first>", parent_issue_id: "<root>" },
  { id: "<second>", parent_issue_id: "<root>" },
  { id: "<leaf>", parent_issue_id: "<first>" },
], "<root>");
assert.deepEqual(rows.map(({ node, depth }) => [node.id, depth]), [["<root>", 0], ["<first>", 1], ["<leaf>", 2], ["<second>", 1]]);
assert.equal(webUrl("/files/item", "https://example.com"), "https://example.com/files/item");
assert.equal(webUrl("//example.com/path", "https://example.org"), null);
assert.equal(webUrl("javascript:void(0)"), null);
assert.equal(webUrl("file:///path"), null);

const link = { baseUrl: "https://multica.example.com", official: false };
assert.equal(issueLinkTarget("mention://issue/12345678-1234-1234-1234-123456789abc", link), "12345678-1234-1234-1234-123456789abc");
assert.equal(issueLinkTarget("mention://issue/DEMO-12", link), "DEMO-12");
assert.equal(issueLinkTarget("mention://issue/DEMO-12?source=comment", link), "DEMO-12");
assert.equal(issueLinkTarget("https://multica.example.com/workspace-demo/issues/DEMO-12", link), "DEMO-12");
assert.equal(issueLinkTarget("https://other.example.com/workspace-demo/issues/12345678-1234-1234-1234-123456789abc", link), null);
assert.equal(issueLinkTarget("https://multica.example.com/issues/12345678-1234-1234-1234-123456789abc", link), "12345678-1234-1234-1234-123456789abc");
assert.equal(issueLinkTarget("https://multica.ai/workspace-demo/issues/DEMO-12", { ...link, official: true }), "DEMO-12");
assert.equal(issueLinkTarget("https://multica.ai/workspace-demo/issues/DEMO-12", link), null);
assert.equal(issueLinkTarget("https://multica.example.com/workspace-demo/issues/new", link), null);
assert.equal(issueLinkTarget("https://github.com/example/repo/issues/12", link), null);
assert.equal(issueLinkTarget("https://multica.example.com:8443/workspace-demo/issues/DEMO-12", link), null);
assert.equal(issueLinkTarget("https://multica.example.com/workspace-demo/issues/%2544EMO-12", link), null);
assert.equal(issueLinkTarget("mention://issue/%2544EMO-12", link), null);
assert.equal(issueLinkTarget("/workspace-demo/issues/DEMO-12", link), "DEMO-12");
assert.equal(issueLinkTarget("https://example.com/multica/workspace-demo/issues/DEMO-12", {
  baseUrl: "https://example.com/multica",
  official: false,
}), "DEMO-12");
assert.equal(issueLinkTarget("javascript:alert(1)", link), null);
assert.equal(issueLinkTarget("mailto:example@example.com", link), null);
assert.equal(issueLinkTarget("mention://issue/", link), null);
assert.equal(issueLinkTarget("mention://issue/DEMO-12", {}), "DEMO-12");

const messages = [
  { type: "tool_result", call_id: "<call>", output: "result", created_at: "2026-01-01T00:00:03Z" },
  { type: "tool_use", call_id: "<call>", input: { command: "demo" }, created_at: "2026-01-01T00:00:01Z" },
  { type: "assistant", content: "done", created_at: "2026-01-01T00:00:04Z" },
  { type: "error", content: "failed", created_at: "2026-01-01T00:00:05Z" },
];
const labels = { tool: "tool", text: "text", error: "error", think: "think" };
const started = "2026-01-01T00:00:00Z";
const steps = logSteps(messages, started, labels);
assert.deepEqual(steps.map((step) => step.kind), ["tool", "text", "error"]);
assert.equal(steps[0].durationMs, 2000);
assert.equal(steps[0].offsetMs, 1000);
assert.equal(steps[0].detail, "demo\n\nresult");
assert.equal(logSteps(messages, started, labels, true)[0].detail, "");
assert.equal(logSteps(messages, started, labels, true)[0].title, "tool");
assert.equal(logText("https://example.com/file?query=example"), "https://example.com/file");
assert.equal(formatCost(10_000_000_000), "$1.00");
assert.equal(formatCost(undefined), "—");
