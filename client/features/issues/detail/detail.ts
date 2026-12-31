import { z } from "zod";
import type { Agent, Comment, Issue } from "../../../data/model";
import type { TaskRun } from "../Execution";

export type Attachment = { id: string; filename?: string; name?: string; size_bytes?: number; comment_id?: string | null };
export type Receipt = { task_id: string; agent_id?: string; status: string };
export type DetailComment = Comment & {
  body_truncated?: boolean;
  content_redacted?: boolean;
  pinned_at?: string | null;
  deleted_at?: string | null;
  question?: unknown;
  question_answer?: { question_comment_id: string } | null;
  question_answered_at?: string | null;
  question_answer_comment_id?: string | null;
  question_dismissed?: boolean;
  quick_action_id?: string;
  supplements?: Receipt[];
  supplement_task_id?: string;
  supplement_status?: string;
};
export type RelatedIssue = Pick<Issue, "id" | "identifier" | "title" | "status">;
export type Blocker = RelatedIssue & { closed: boolean; via: string };
export type DetailIssue = Issue & {
  workspace_id?: string;
  title_redacted?: boolean;
  description_redacted?: boolean;
  duplicate_of?: RelatedIssue | null;
  blocked_count?: number;
  blocked_by?: Blocker[];
  blocking?: Blocker[];
};

export function validId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,256}$/.test(value);
}

export function isIssueComment(item: DetailComment, issueId?: string) {
  return validId(issueId) && validId(item?.id) && item.issue_id === issueId;
}

export function commentNotice(item: DetailComment) {
  if (item.body_truncated) return "Detail.commentTruncated";
  if (item.content_redacted) return "Detail.commentRedacted";
}

export function commentSource(item: DetailComment) {
  switch (item.actor_source) {
    case "mcp": return "Detail.viaMcp";
    case "cli": return "Detail.viaCli";
    case "api": return "Detail.viaApi";
  }
}

export function canManageIssues(role?: string) {
  return role === "owner" || role === "admin" || role === "member";
}

export type IssueEdits = { title?: string; description?: string };

export function issuePatch(issue: DetailIssue, edits: IssueEdits) {
  const patch: IssueEdits = {};
  if (!issue.title_redacted && edits.title !== undefined && edits.title !== issue.title && edits.title.trim() !== issue.title) {
    patch.title = edits.title.trim();
  }
  if (!issue.description_redacted && edits.description !== undefined && edits.description !== (issue.description ?? "")) {
    patch.description = edits.description;
  }
  return patch;
}

export function memberIdentity(raw: Record<string, unknown>) {
  const user = raw.user && typeof raw.user === "object" ? raw.user as Record<string, unknown> : {};
  const avatar = user.avatar_url ?? raw.avatar_url;
  return {
    id: String(raw.user_id ?? raw.userId ?? user.id ?? raw.id ?? ""),
    name: String(user.name ?? raw.name ?? ""),
    avatar_url: typeof avatar === "string" ? avatar : null,
    role: String(raw.role ?? user.role ?? "").toLowerCase(),
  };
}

const questionId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/);
const uniqueIds = (items: { id: string }[]) => new Set(items.map((item) => item.id)).size === items.length;
const questionSchema = z.object({
  text: z.string().optional(),
  questions: z.array(z.object({
    id: questionId,
    type: z.enum(["single", "multiple"]).default("single"),
    title: z.string().min(1),
    description: z.string().optional(),
    allow_other: z.boolean().default(true),
    options: z.array(z.object({
      id: questionId,
      label: z.string().min(1),
      description: z.string().optional(),
      recommended: z.boolean().optional(),
    })).min(1).max(6).refine(uniqueIds),
  })).min(1).max(10).refine(uniqueIds),
});

export type Question = z.infer<typeof questionSchema>;
export type Choice = { option_ids: string[]; other?: string };
export type Annotation = { quote: string; note: string };

export function parseQuestion(item: DetailComment) {
  if (item.author_type !== "agent" || item.deleted_at || !item.question) return null;
  return questionSchema.safeParse(item.question).data ?? null;
}

export function questionState(item: Pick<DetailComment, "question_dismissed" | "question_answered_at" | "question_answer_comment_id">) {
  if (item.question_dismissed) return "dismissed";
  if (item.question_answered_at || item.question_answer_comment_id) return "answered";
  return "open";
}

export function answerBody(question: Question, choices: Record<string, Choice>, note: string, annotations: Annotation[]) {
  const answers = [];
  for (const item of question.questions) {
    const selected = Object.hasOwn(choices, item.id) ? choices[item.id] : undefined;
    if (!selected) continue;
    const option_ids = [...new Set(selected.option_ids)];
    const other = selected.other?.trim();
    if (option_ids.some((id) => !item.options.some((option) => option.id === id))) return null;
    if (other && (!item.allow_other || [...other].length > 2000)) return null;
    const count = option_ids.length + (other ? 1 : 0);
    if (item.type === "single" && count > 1) return null;
    if (count) answers.push({ question_id: item.id, option_ids, ...(other ? { other } : {}) });
  }
  const text = note.trim();
  const quotes = annotations.map(({ quote, note }) => ({ quote: quote.trim(), note: note.trim() }));
  if (quotes.length > 20 || quotes.some((entry) => !entry.quote || !entry.note || [...entry.quote].length > 4000)) return null;
  if ([...text].length > 2000 || (!answers.length && !text && !quotes.length)) return null;
  return { answers, ...(text ? { note: text } : {}), ...(quotes.length ? { annotations: quotes } : {}) };
}

const activeLabels = new Map([
  ["queued", "Desk.queued"], ["pending", "Desk.queued"], ["waiting", "TeamOps.pending"],
  ["dispatched", "Desk.dispatched"], ["starting", "Desk.starting"], ["running", "Desk.running"],
  ["waiting_local_directory", "Desk.waiting_local_directory"], ["deferred", "Detail.deferred"],
  ["retrying", "Desk.retrying"],
]);
const finishedLabels = new Map([
  ["completed", "AgentDetail.6"], ["failed", "AgentDetail.7"], ["error", "AgentDetail.7"], ["cancelled", "AgentDetail.9"],
]);

export function activeStatus(status: string) {
  return activeLabels.has(status);
}

export function runStatusLabel(translate: (key: string, args?: { a: number }) => string, run: { status: string; attempt?: number }) {
  const label = translate(activeLabels.get(run.status) ?? finishedLabels.get(run.status) ?? "Detail.unknown");
  return run.attempt && Number.isSafeInteger(run.attempt) && run.attempt > 1
    ? label + " · " + translate("Detail.attempt", { a: run.attempt }) : label;
}

export type Candidate = Agent & {
  invocation_targets?: { target_type: string; target_id?: string | null }[];
  tool_details_visibility?: string;
};

export function hideToolDetails(agent: Candidate | undefined | null, userId?: string, role?: string) {
  return role === "guest" || (agent?.tool_details_visibility === "restricted" &&
    role !== "owner" && role !== "admin" && (!userId || agent.owner_id !== userId));
}

export function canInvoke(agent: Candidate, userId: string | undefined) {
  if (!userId) return false;
  if (agent.owner_id === userId) return true;
  if (!agent.permission_mode) return agent.visibility === "workspace";
  if (agent.permission_mode === "public") return true;
  if (agent.permission_mode !== "public_to" || !Array.isArray(agent.invocation_targets)) return false;
  return agent.invocation_targets.some((grant) =>
    grant?.target_type === "workspace" || (grant?.target_type === "member" && grant.target_id === userId));
}

export function canSupplement(issueId: string, run: TaskRun & { restricted?: boolean }, agent: Candidate | undefined, userId?: string) {
  return validId(issueId) && validId(run.id) && (!run.issue_id || run.issue_id === issueId) &&
    !run.restricted && !run.reassigned_to_task_id && run.status === "running" && run.can_supplement === true &&
    !!agent && agent.id === run.agent_id && !agent.archived_at && agent.runtime_bound !== false &&
    agent.runtime_id !== "" && canInvoke(agent, userId);
}

export function eligibleAgents(agents: Candidate[], userId: string | undefined, current: string) {
  return agents.filter((agent) => agent?.id && agent.id !== current && !agent.archived_at &&
    agent.runtime_bound !== false && agent.runtime_id && canInvoke(agent, userId));
}

export function treeRows(nodes: (RelatedIssue & { parent_issue_id?: string | null })[], rootId: string) {
  const children = new Map<string, typeof nodes>();
  for (const node of nodes) {
    const parent = node.parent_issue_id ?? "";
    const siblings = children.get(parent) ?? [];
    siblings.push(node);
    children.set(parent, siblings);
  }
  const seen = new Set<string>();
  const rows = [];
  const root = nodes.find((node) => node.id === rootId);
  const stack = root ? [{ node: root, depth: 0 }] : [];
  while (stack.length) {
    const entry = stack.pop()!;
    if (seen.has(entry.node.id)) continue;
    seen.add(entry.node.id);
    rows.push(entry);
    const nested = children.get(entry.node.id) ?? [];
    for (let index = nested.length - 1; index >= 0; index--) stack.push({ node: nested[index], depth: entry.depth + 1 });
  }
  return rows;
}

export function webUrl(value: unknown, base?: string) {
  if (typeof value !== "string" || !value.trim() || /[\u0000-\u001f\\]/.test(value)) return null;
  if (!/^https?:\/\//i.test(value) && !(base && /^\/(?!\/)/.test(value))) return null;
  try {
    const url = new URL(value, base);
    if (url.username || url.password || !["http:", "https:"].includes(url.protocol)) return null;
    return url.href;
  } catch {
    return null;
  }
}

const ISSUE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISSUE_IDENTIFIER = /^[A-Z][A-Z0-9]*-\d+$/i;
const ISSUE_RESERVED = /^(?:new|create|search)$/i;
const OFFICIAL_WEB_HOSTS = new Set(["multica.ai", "www.multica.ai", "app.multica.ai"]);

export function isIssueUuid(value: unknown): value is string {
  return typeof value === "string" && ISSUE_UUID.test(value);
}

function issueTarget(value: string) {
  let target: string;
  try {
    target = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!(isIssueUuid(target) || ISSUE_IDENTIFIER.test(target)) || ISSUE_RESERVED.test(target)) return null;
  return target;
}

export type IssueLinkContext = {
  baseUrl?: string | null;
  official?: boolean;
};

/** 识别 Multica 工单链接（mention://issue 或 Web 工单路径），返回工单 id/identifier。 */
export function issueLinkTarget(href: string, context: IssueLinkContext = {}): string | null {
  if (typeof href !== "string" || !href.trim() || /[\u0000-\u001f\\]/.test(href)) return null;
  const value = href.trim();
  const mention = /^mention:\/\/issue\/([^/?#\s]+)(?:[?#].*)?$/i.exec(value);
  if (mention) return issueTarget(mention[1]);

  let url: URL;
  try {
    url = new URL(value, context.baseUrl || undefined);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  let segments = url.pathname.split("/").filter(Boolean);
  let base: URL | null = null;
  if (context.baseUrl) {
    try {
      base = new URL(context.baseUrl);
    } catch {
      base = null;
    }
  }
  if (base) {
    const prefix = base.pathname.split("/").filter(Boolean);
    if (prefix.length && prefix.every((part, index) => segments[index] === part)) {
      segments = segments.slice(prefix.length);
    }
  }
  const index = segments.indexOf("issues");
  if (index < 0 || index > 1) return null;
  const target = issueTarget(segments[index + 1] ?? "");
  if (!target) return null;
  if (base && url.origin === base.origin) return target;
  if (context.official && url.port === "" && OFFICIAL_WEB_HOSTS.has(url.hostname.toLowerCase())) return target;
  return null;
}
