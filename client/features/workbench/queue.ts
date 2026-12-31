import type { Agent, InboxItem, Issue, IssueStatusEntry } from "../../data/model";
import { activeStatus, validId } from "../issues/detail/detail";

export interface Notice extends InboxItem {
  settled_at?: string;
  result_at?: string;
  workspace_id?: string;
  recipient_type?: string;
  recipient_id?: string;
  issue_assignee_id?: string | null;
  issue_assignee_type?: string | null;
  issue_title?: string;
  task_id?: string;
  agent_id?: string;
  details?: { squad_handoff?: string; comment_id?: string; task_id?: string; agent_id?: string; closed_by_answer?: string; question_answered_at?: string };
}

export interface Snapshot {
  id: string;
  agent_id: string;
  issue_id?: string;
  issue_title?: string;
  issue_identifier?: string;
  restricted?: boolean;
  status: string;
  attempt?: number;
  failure_reason?: string;
  created_at: string;
  completed_at?: string;
  attribution?: {
    initiator?: { id?: string };
    originator?: { id?: string };
    requested_at?: string;
    source?: string;
    retry_of_task_id?: string;
  };
}

export interface QueueItem {
  key: string;
  issueId: string;
  title: string;
  identifier: string;
  status: string;
  time: string;
  info: string;
  commentId?: string;
  reason?: string;
  attempt?: number;
  issue?: Issue;
  recovered?: boolean;
  failureReason?: string;
}

const runKey = (issueId: string, agentId?: string) => JSON.stringify([issueId, agentId]);

function runTime(run: Snapshot) {
  return Date.parse(run.completed_at || run.created_at);
}

function newer(run: Snapshot, previous?: Snapshot) {
  if (!previous) return true;
  const difference = (runTime(run) || 0) - (runTime(previous) || 0);
  return difference ? difference > 0 : (run.attempt ?? 1) >= (previous.attempt ?? 1);
}

const decisionReasons = new Map([
  ["agent_question", "Desk.question"], ["issue_assigned", "Desk.assigned"],
  ["mentioned", "Desk.mentioned"], ["children_done", "Desk.childDone"],
  ["blockers_done", "Desk.unblocked"], ["review_requested", "Desk.review"],
  ["question_follow_up", "Desk.followUp"], ["agent_blocked", "Desk.followUp"],
  ["issue_snoozed", "Desk.reminder"], ["run_verification_required", "Desk.action"],
  ["app_action_requested", "Desk.action"], ["app_action_reminder", "Desk.action"], ["app_connect_requested", "Desk.action"],
]);
const news = new Set(["new_comment", "issue_created", "issue_subscribed", "assignee_changed", "unassigned",
  "status_changed", "priority_changed", "start_date_changed", "due_date_changed", "reaction_added",
  "task_completed", "agent_completed", "quick_create_done", "app_action_result"]);
const assignmentNotices = new Set(["issue_assigned", "children_done", "blockers_done"]);
const terminal = new Set(["done", "completed", "closed", "cancelled", "canceled"]);

export function followUpQuery(statuses: IssueStatusEntry[], agents: Agent[], viewer?: string) {
  const open = new Set(statuses.map(status => status.category).filter(category => category && !terminal.has(category)));
  const mine = viewer ? [viewer, ...agents.filter(agent => agent.owner_id === viewer).map(agent => agent.id)] : [];
  return {
    fields: "id,identifier,workspace_id,title,status,status_name,status_category,assignee_id,assignee_type,updated_at",
    status_categories: [...open].join(",") || "unstarted,started",
    ...(mine.length && mine.length <= 100 ? { assignee_ids: mine.join(",") } : {}),
    sort: "updated_at", direction: "desc",
  };
}

interface QueueScope {
  workspaceId?: string;
  statuses?: IssueStatusEntry[];
  issues?: (Issue & { workspace_id?: string })[];
  members?: ReadonlyMap<string, string>;
}

export function buildQueue(notices: Notice[], runs: Snapshot[], agents: Agent[], viewer: string, mine: boolean,
  { workspaceId, statuses = [], issues = [], members }: QueueScope = {}) {
  const categories = new Map(statuses.map(status => [status.key, status.category]));
  const requested = new Map<string, number>();
  const now = Date.now();
  const names = new Map(agents.map(agent => [agent.id, agent]));
  const decisions = new Map<string, QueueItem>();
  const failures = new Map<string, QueueItem>();
  const running: QueueItem[] = [];
  const recovered: QueueItem[] = [];
  const visible = new Map<string, Snapshot>();
  const latest = new Map<string, Snapshot>();
  const hadFailure = new Set<string>();
  for (const run of runs) {
    if (!run?.id || !run.issue_id || run.restricted) continue;
    const key = runKey(run.issue_id, run.agent_id);
    const origin = run.attribution;
    if (activeStatus(run.status) && origin?.originator?.id === viewer) {
      const direct = origin.source === "direct_human" && !origin.retry_of_task_id;
      const asked = Date.parse(direct ? run.created_at : origin.requested_at ?? "");
      if (asked > (requested.get(run.issue_id) ?? 0)) requested.set(run.issue_id, asked);
    }
    if (run.status === "failed" || run.status === "error") hadFailure.add(key);
    else if (run.status !== "completed" && !activeStatus(run.status)) continue;
    if (!newer(run, visible.get(run.id))) continue;
    visible.set(run.id, run);
    for (const index of [key, runKey(run.issue_id)]) {
      if (newer(run, latest.get(index))) latest.set(index, run);
    }
  }
  for (const item of notices) {
    if (!viewer || !validId(item?.issue_id) || typeof item.type !== "string" || item.archived ||
        (workspaceId && item.workspace_id && item.workspace_id !== workspaceId) ||
        (item.recipient_type && item.recipient_type !== "member") ||
        (item.recipient_id && item.recipient_id !== viewer) ||
        item.details?.squad_handoff === "true" || item.details?.closed_by_answer || item.details?.question_answered_at) continue;
    const wake = Date.parse(item.snoozed_until ?? "") || 0;
    if (wake > now) continue;
    const since = Math.max(wake, Date.parse(item.result_at ?? "") || 0, Date.parse(item.created_at) || 0);
    if (item.settled_at && !(Date.parse(item.settled_at) < since)) continue;
    if (item.type === "task_failed" || item.type === "agent_failed") {
      const taskId = item.details?.task_id ?? item.task_id;
      const source = taskId ? visible.get(taskId) : undefined;
      if (source && source.issue_id !== item.issue_id) continue;
      const agentId = source?.agent_id ?? item.details?.agent_id ?? item.agent_id;
      const current = latest.get(runKey(item.issue_id, agentId));
      const time = item.result_at || item.created_at;
      const key = runKey(item.issue_id, agentId ?? current?.agent_id);
      if (current && (activeStatus(current.status) || current.status === "completed") &&
          (runTime(current) >= Date.parse(time) ||
           (source === current && activeStatus(current.status) && (current.attempt ?? 1) > 1))) {
        hadFailure.add(key);
        continue;
      }
      const previous = failures.get(key);
      if (!previous || Date.parse(time) > Date.parse(previous.time)) failures.set(key, {
        key: "failure:" + item.id, issueId: item.issue_id, identifier: item.issue_identifier || "",
        title: item.issue_title || item.title, time, info: agentId ? names.get(agentId)?.name ?? "" : "",
        status: "checkFailure", failureReason: source?.failure_reason || item.body || undefined,
      });
      continue;
    }
    const status = item.issue_status;
    if (status && (terminal.has(status) || terminal.has(categories.get(status) ?? ""))) continue;
    if (assignmentNotices.has(item.type)) {
      const legacy = item.issue_assignee_id === undefined && item.issue_assignee_type === undefined;
      const assigned = legacy ? item.recipient_id === viewer : item.issue_assignee_type === "member" && item.issue_assignee_id === viewer;
      if (!status || !assigned) continue;
    }
    const question = item.type === "agent_question";
    const reason = decisionReasons.get(item.type) ??
      (item.severity === "action_required" && !news.has(item.type) ? "Desk.action" : null);
    if (!reason || (!question && !item.type.startsWith("app_") && !item.result_at &&
        (requested.get(item.issue_id) ?? 0) > since)) continue;
    const previous = decisions.get(item.issue_id);
    if (previous) {
      const wasQuestion = previous.status === "question";
      if (wasQuestion !== question ? wasQuestion : Date.parse(previous.time) >= since) continue;
    }
    decisions.set(item.issue_id, {
      key: "decision:" + item.issue_id, issueId: item.issue_id, identifier: item.issue_identifier || "",
      title: item.issue_title || item.title, time: since ? new Date(since).toISOString() : item.created_at,
      info: item.body || "", status: question ? "question" : "action", reason,
      commentId: question ? item.details?.comment_id : undefined,
    });
  }
  const covered = new Set(decisions.keys());
  for (const failure of failures.values()) covered.add(failure.issueId);
  for (const run of visible.values()) {
    if (!run.issue_id) continue;
    const key = runKey(run.issue_id, run.agent_id);
    const active = activeStatus(run.status);
    if (!active && latest.get(key) !== run) continue;
    if (run.status !== "completed") covered.add(run.issue_id);
    if (mine && names.get(run.agent_id)?.owner_id !== viewer && run.attribution?.initiator?.id !== viewer) continue;
    const row = {
      key: run.id, issueId: run.issue_id, identifier: run.issue_identifier || "",
      title: run.issue_title || run.issue_identifier || run.issue_id, status: run.status,
      info: names.get(run.agent_id)?.name ?? "", time: run.completed_at || run.created_at,
    };
    if (active) {
      running.push({ ...row, attempt: run.attempt });
      continue;
    }
    if (run.status === "failed" || run.status === "error") {
      const prior = failures.get(key);
      failures.set(key, { ...row, status: "failed", failureReason: run.failure_reason || prior?.failureReason });
    } else if (!failures.has(key) && ((run.attempt ?? 1) > 1 || hadFailure.has(key))) {
      recovered.push({ ...row, status: "recovered" });
    }
  }
  const candidates = new Map<string, Issue>();
  for (const issue of issues) {
    if (!validId(issue?.id) || covered.has(issue.id) ||
        (workspaceId && issue.workspace_id && issue.workspace_id !== workspaceId)) continue;
    const previous = candidates.get(issue.id);
    if (!previous || Date.parse(issue.updated_at) > Date.parse(previous.updated_at)) candidates.set(issue.id, issue);
  }
  const recoveredIds = new Set(recovered.map(row => row.issueId));
  const followUp = new Map<string, QueueItem>();
  for (const issue of candidates.values()) {
    const { id, status, assignee_type: type, assignee_id: assignee } = issue;
    if (!status || issue.archived_at || terminal.has(status) || terminal.has(issue.status_category ?? "") ||
        terminal.has(categories.get(status) ?? "")) continue;
    const agent = type === "agent" && assignee ? names.get(assignee) : undefined;
    const member = type === "member" && assignee;
    if (mine && (!viewer || (member !== viewer && agent?.owner_id !== viewer))) continue;
    followUp.set(id, {
      key: "followUp:" + id, issueId: id, identifier: issue.identifier || "", title: issue.title || issue.identifier,
      status: "followUp", time: issue.updated_at || issue.created_at, issue, recovered: recoveredIds.has(id),
      info: (member ? members?.get(member) : agent?.name) ?? "",
    });
  }
  const byTime = (left: QueueItem, right: QueueItem) => Date.parse(right.time) - Date.parse(left.time);
  return {
    decisions: [...decisions.values()].sort(byTime),
    active: running.sort(byTime),
    failed: [...failures.values()].sort(byTime),
    followUp: [...followUp.values()].sort(byTime),
    recovered: recovered.filter(row => !followUp.has(row.issueId)).sort(byTime),
  };
}
