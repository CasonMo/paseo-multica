import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import {
  agentAudience, canReplay, concurrency, copySettings, environmentActions, environmentError, invocationAccess, redacted, runtimeSkillChange,
  validSkillPath, validSkillSource, validUpdateVersion, wakeupSchedule, workflowStepsFor,
} from "../client/features/team/logic.ts";
import { canEditQueuedMessage } from "../client/features/chat/chat.ts";

const confirmed = expression => ts.isObjectLiteralExpression(expression) ||
  (ts.isConditionalExpression(expression) && confirmed(expression.whenTrue) && confirmed(expression.whenFalse));
for (const file of ["Queue.tsx", "ChatPage.tsx", "Schedule.tsx"]) {
  const code = readFileSync(new URL("../client/features/chat/" + file, import.meta.url), "utf8");
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
  function checkAction(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "run") {
      const [action] = node.arguments;
      assert.ok(ts.isObjectLiteralExpression(action) && action.properties.some(property =>
        ts.isPropertyAssignment(property) && property.name.getText(source) === "confirm" && confirmed(property.initializer)),
      file + ": missing confirmation");
    }
    ts.forEachChild(node, checkAction);
  }
  checkAction(source);
}

const message = { message_kind: "message", message_id: "<message-id>", content: "Example" };
assert.equal(canEditQueuedMessage(message), true);
assert.equal(canEditQueuedMessage({ ...message, content_redacted: true }), false);
assert.equal(canEditQueuedMessage({ ...message, message_kind: "wakeup" }), false);
assert.equal(canEditQueuedMessage({ ...message, message_id: "" }), false);

const original = { key: "EXAMPLE", value: null };
assert.equal(environmentError([original, { key: "OTHER", value: "" }]), null);
assert.equal(environmentError([{ ...original, value: "****" }]), "TeamOps.envReserved");
assert.equal(environmentError([{ ...original, value: "****suffix" }]), null);
assert.equal(environmentError([original, { key: " EXAMPLE ", value: "" }]), "TeamOps.envInvalid");
assert.equal(environmentError([{ ...original, key: "a".repeat(257) }]), "TeamOps.envInvalid");
assert.equal(redacted({ instructions_redacted: true }, "name", "instructions"), true);
assert.equal(redacted({ description_redacted: false, output_redacted: true }, "description"), false);

const workspace = "<workspace-id>";
const stage = {
  status_key: "review", handler: { type: "agent", id: "<agent-id>" },
  instructions: "Review", next_status_key: "done", back_status_key: "dropped", route_by_instructions: true,
};
assert.deepEqual(workflowStepsFor(["review", "done"], [stage, { status_key: "dropped" }]), [
  { ...stage, back_status_key: null }, { status_key: "done" },
]);
assert.equal(workflowStepsFor(["review"], [{ ...stage, instructions_redacted: true }]), null);
const member = "<member-id>";
assert.deepEqual(invocationAccess("private", [member], workspace), { permission_mode: "private", invocation_targets: [] });
assert.equal(invocationAccess("members", [], workspace), null);
const local = { key: "<skill-key>", name: "Example", root: "universal", can_disable: true };
const agent = { runtime_id: "<runtime-id>", disabled_runtime_skills: [{ ...local, runtime_id: "<runtime-id>" }] };
assert.equal(runtimeSkillChange(agent, local).enabled, true);
assert.equal(runtimeSkillChange(agent, { ...local, root: "provider" }).enabled, false);
assert.equal(runtimeSkillChange(agent, { ...local, can_disable: false }), null);
assert.equal(invocationAccess("workspace", [], ""), null);
const specific = invocationAccess("members", [member, member], workspace);
assert.deepEqual(specific, { permission_mode: "public_to", invocation_targets: [{ target_type: "member", target_id: member }] });
assert.equal(agentAudience(specific), "members");
assert.equal(agentAudience(invocationAccess("workspace", [], workspace)), "workspace");
assert.equal(agentAudience({ visibility: "workspace", permission_mode: "private" }), "private");
assert.deepEqual(copySettings({
  permission_mode: "public_to", invocation_targets: specific.invocation_targets, max_concurrent_tasks: 7,
  runtime_config: {}, custom_env: {}, mcp_config: {}, custom_args: [],
  skills: [{ id: "<skill-id>" }, { id: "<hidden-id>", restricted: true }, { id: "<off-id>", enabled: false }, {}],
}), { permission_mode: "private", max_concurrent_tasks: 7, skill_ids: ["<skill-id>"] });

assert.equal(concurrency(""), null);
assert.equal(concurrency(" 1 "), 1);
assert.equal(concurrency("50"), 50);
for (const value of ["0", "-1", "51", "1e1", "2.5", "2x"]) assert.equal(concurrency(value), undefined);
assert.ok(validUpdateVersion("v0.19.1"));
assert.ok(validUpdateVersion("0.19.1-beta.2"));
for (const value of ["", "latest", "1.0", "v1.0.0--", "v1.0.0; extra"]) assert.equal(validUpdateVersion(value), false);

assert.ok(validSkillPath("references/example.md"));
for (const path of ["", "SKILL.md", "../example", "/a", "a\\b", "a//b", "a/./b", "a/.. /b"]) {
  assert.equal(validSkillPath(path), false);
}
for (const host of ["github.com", "skills.sh", "clawhub.ai"]) assert.ok(validSkillSource("https://" + host + "/example/skill"));
for (const source of ["http://github.com/example", "https://example.com/skill", "https://github.com.example.com/skill",
  "https://github.com/example/../skill", "https://github.com/example?query=value", "https://github.com/example#fragment"]) {
  assert.equal(validSkillSource(source), false);
}

const pilot = { status: "active", can_write: true };
const trigger = { id: "<trigger-id>", kind: "webhook", enabled: true };
const delivery = { trigger_id: trigger.id, status: "failed", signature_status: "valid" };
assert.ok(canReplay(pilot, [trigger], delivery));
assert.equal(canReplay({ ...pilot, can_write: false }, [trigger], delivery), false);
assert.equal(canReplay({ ...pilot, status: "paused" }, [trigger], delivery), false);
assert.equal(canReplay(pilot, [{ ...trigger, enabled: false }], delivery), false);
for (const change of [{ status: "queued" }, { status: "rejected" }, { trigger_id: "" }, { signature_status: "invalid" }]) {
  assert.equal(canReplay(pilot, [trigger], { ...delivery, ...change }), false);
}

assert.deepEqual(wakeupSchedule("at", "15", ""), { kind: "at", after_seconds: 900 });
assert.deepEqual(wakeupSchedule("every", "525600", ""), { kind: "every", interval_seconds: 31536000 });
assert.deepEqual(wakeupSchedule("event", "comment.created", ""), { kind: "event", event_types: ["comment.created"] });
assert.deepEqual(wakeupSchedule("cron", "0 9 * * 1", "UTC"), { kind: "cron", cron_expression: "0 9 * * 1", timezone: "UTC" });
for (const value of ["", "-1", "0", "1e3", "525601"]) assert.equal(wakeupSchedule("every", value, ""), null);
assert.equal(wakeupSchedule("event", "constructor", ""), null);
assert.equal(wakeupSchedule("cron", "* *", "UTC"), null);

const environment = { can_control: true, controllable: true, source: "config", kind: "server" };
assert.deepEqual(environmentActions(environment), ["stop", "restart"]);
assert.deepEqual(environmentActions({ ...environment, ended_at: "<time>" }), ["restart"]);
assert.deepEqual(environmentActions({ ...environment, source: "detected" }), ["stop"]);
for (const change of [{ can_control: false }, { controllable: false }, { pending_action: {} }, { kind: "app", source: "detected" }]) {
  assert.deepEqual(environmentActions({ ...environment, ...change }), []);
}
