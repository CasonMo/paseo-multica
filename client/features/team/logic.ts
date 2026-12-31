import type { Agent, WorkflowStep } from "../../data/model";

export type Audience = "private" | "workspace" | "members";
export type AgentInfo = Omit<Agent, "skills"> & {
  invocation_targets?: { target_type: string; target_id?: string | null }[];
  disabled_runtime_skills?: { runtime_id: string; key: string; root: string; plugin?: string }[];
  skills?: { id?: string; name?: string; slug?: string; enabled?: boolean; restricted?: boolean }[];
};

export function concurrency(input: string) {
  if (input.trim() === "") return null;
  if (!/^\d{1,2}$/.test(input.trim())) return undefined;
  const count = Number(input);
  return count >= 1 && count <= 50 ? count : undefined;
}

export function environmentError(rows: { key: string; value: string | null }[]) {
  const names = new Set<string>();
  for (const row of rows) {
    const name = row.key.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(name) || names.has(name)) return "TeamOps.envInvalid";
    if (row.value === "****") return "TeamOps.envReserved";
    names.add(name);
  }
  return null;
}

export function redacted(row: object | null | undefined, ...fields: string[]) {
  return row != null && typeof row === "object" && fields.some(field => Reflect.get(row, field + "_redacted") === true);
}

export function validUpdateVersion(input: string) {
  return input.length <= 48 && /^v?\d+\.\d+\.\d+(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/i.test(input);
}

export function runtimeSkillChange(agent: AgentInfo, skill: {
  key: string; name: string; root?: string; plugin?: string; can_disable?: boolean;
}) {
  const { key, name, root, plugin } = skill;
  if (!agent.runtime_id || !key || !name || skill.can_disable !== true ||
    !root || !["provider", "universal", "plugin"].includes(root)) return null;
  const disabled = agent.disabled_runtime_skills?.some(item => item.runtime_id === agent.runtime_id &&
    item.key === key && item.root === root && (item.plugin ?? "") === (plugin ?? ""));
  return { runtime_id: agent.runtime_id, key, name, root, plugin, enabled: Boolean(disabled) };
}

export function agentAudience(agent: AgentInfo): Audience {
  if (agent.permission_mode === "private") return "private";
  if (agent.invocation_targets?.some(target => target.target_type === "workspace")) return "workspace";
  if (agent.permission_mode === "public_to" || agent.invocation_targets?.length) return "members";
  return agent.visibility === "workspace" ? "workspace" : "private";
}

export function invocationAccess(audience: Audience, userIds: string[], workspaceId: string) {
  if (audience === "private") return { permission_mode: "private", invocation_targets: [] };
  const targets = audience === "workspace"
    ? [{ target_type: "workspace", target_id: workspaceId }]
    : [...new Set(userIds)].map(target_id => ({ target_type: "member", target_id }));
  if (!targets.length || targets.some(target => !target.target_id.trim())) return null;
  return { permission_mode: "public_to", invocation_targets: targets };
}

export function copySettings(agent: AgentInfo) {
  const skillIds = agent.skills?.flatMap(skill =>
    skill.id && !skill.restricted && skill.enabled !== false ? [skill.id] : [],
  );
  return {
    permission_mode: "private",
    skill_ids: [...new Set(skillIds)],
    max_concurrent_tasks: concurrency(String(agent.max_concurrent_tasks ?? "")) ?? undefined,
  };
}

export function validSkillSource(value: string) {
  return value.length <= 2048 && /^https:\/\/(?:www\.)?(?:github\.com|skills\.sh|clawhub\.ai)\/[\w.-]+(?:\/[\w.-]+)*\/?$/i.test(value)
    && !value.split("/").some(part => part === ".." || part === ".");
}

export function validSkillPath(path: string) {
  return path.length > 0 && path.length <= 512 && !/[\\:\x00-\x1f]/.test(path)
    && path.toLowerCase() !== "skill.md"
    && path.split("/").every(part => Boolean(part) && part.trim() === part && part !== "." && part !== "..");
}

export function canReplay(
  autopilot: { status: string; can_write?: boolean },
  triggers: { id: string; enabled: boolean; kind: string }[],
  delivery: { trigger_id: string; signature_status: string; status: string },
) {
  return autopilot.can_write === true && autopilot.status === "active" &&
    ["dispatched", "failed", "ignored"].includes(delivery.status) &&
    ["valid", "not_required"].includes(delivery.signature_status) &&
    triggers.some(item => item.id === delivery.trigger_id && item.enabled === true && item.kind === "webhook");
}

export type Schedule = "at" | "every" | "event" | "cron";

export function stepRedacted(step: WorkflowStep) {
  return redacted(step, "instructions", "status_key", "next_status_key", "back_status_key") || redacted(step.handler, "id", "type");
}

export function workflowStepsFor(keys: string[], steps: WorkflowStep[]) {
  if (steps.some(stepRedacted)) return null;
  const preserved = new Map(steps.map(step => [step.status_key, step]));
  const selected = new Set(keys);
  return keys.map(status_key => {
    const step = preserved.get(status_key);
    if (!step) return { status_key };
    return {
      ...step,
      next_status_key: selected.has(step.next_status_key ?? "") ? step.next_status_key : null,
      back_status_key: selected.has(step.back_status_key ?? "") ? step.back_status_key : null,
    };
  });
}

export const EVENT_LABELS: Record<string, string> = {
  "comment.created": "TeamOps.newComment",
  "issue.status_changed": "TeamOps.statusChanged",
  "issue.assignee_changed": "TeamOps.assigneeChanged",
  "task.completed": "TeamOps.taskComplete",
  "task.failed": "TeamOps.taskFailed",
};

export function wakeupSchedule(kind: Schedule, value: string, timezone: string) {
  const input = value.trim();
  if (kind === "event") return Object.hasOwn(EVENT_LABELS, input) ? { kind, event_types: [input] } : null;
  if (kind === "cron") {
    return input.length <= 128 && input.split(/\s+/).length === 5 && timezone ? { kind, cron_expression: input, timezone } : null;
  }
  if (!/^\d{1,6}$/.test(input)) return null;
  const seconds = Number(input) * 60;
  if (seconds < 60 || seconds > 31536000) return null;
  return kind === "at" ? { kind, after_seconds: seconds } : { kind, interval_seconds: seconds };
}

export function environmentActions(environment: {
  can_control: boolean; controllable: boolean; source: string; kind: string; ended_at?: string | null; pending_action?: unknown;
}) {
  if (environment.can_control !== true || environment.controllable !== true || environment.pending_action) return [];
  if (environment.source === "config") return environment.ended_at ? ["restart"] : ["stop", "restart"];
  return environment.source === "detected" && environment.kind === "server" && !environment.ended_at ? ["stop"] : [];
}
