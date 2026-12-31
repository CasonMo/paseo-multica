import type { Project } from "../../data/model";

export interface ProjectProgress {
  scope: number;
  completed: number;
  started: number;
  unstarted: number;
  cancelled: number;
  percent: number;
}

export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
  timezone: string;
}

export interface ProjectDetails extends Project {
  workspace_id?: string;
  [field: `${string}_redacted`]: boolean | undefined;
  progress?: ProjectProgress;
  visibility?: "private" | "workspace";
  description_revision?: number;
  last_activity_at?: string;
  resource_count?: number;
  workflow_id?: string | null;
  lead_agent_id?: string | null;
  chat_session_id?: string | null;
  chat_session_owner_id?: string | null;
  checkin_enabled?: boolean;
  checkin_interval_seconds?: number;
  checkin_daily_time?: { time: string; timezone: string } | null;
  checkin_quiet_hours?: QuietHours | null;
  checkin_last_note?: string | null;
  checkin_next_at?: string | null;
  checkin_paused_reason?: string | null;
}

export interface Member {
  id?: string;
  user_id: string;
  name: string;
  email?: string;
  avatar_url?: string | null;
  role?: string;
}

export function projectCounts(project: ProjectDetails) {
  return {
    completed: project.progress?.completed ?? project.done_count ?? 0,
    scope: project.progress?.scope ?? project.issue_count ?? 0,
  };
}

export function projectForDetail(data: unknown, projectId: string | null, workspaceId: string) {
  const project = data as ProjectDetails | null;
  return projectId && workspaceId && project?.id === projectId && project.workspace_id === workspaceId &&
    !project.id_redacted && !project.workspace_id_redacted && typeof project.title === "string" && project.title.trim()
    ? project : null;
}

export function projectLeadKey(project: ProjectDetails | null) {
  return project?.lead_id ? `${project.lead_type ?? "member"}:${project.lead_id}` : "";
}

export function hasRedactedFields(value?: object | null) {
  return Object.entries(value ?? {}).some(([key, flag]) => key.endsWith("_redacted") && flag === true);
}

export function projectLocks(project: ProjectDetails | null) {
  return {
    title: project?.title_redacted,
    description: project?.description_redacted || project?.description_revision_redacted,
    status: project?.status_redacted,
    priority: project?.priority_redacted,
    start: project?.start_date_redacted,
    due: project?.due_date_redacted,
    lead: project?.lead_type_redacted || project?.lead_id_redacted,
  };
}

export function projectChanges(project: ProjectDetails | null, draft: {
  title: string; description: string; status: string; priority: string; start: string; due: string; leadId: string; visibility: string;
}) {
  const { title, description, status, priority, start, due, leadId, visibility } = draft;
  const locked = projectLocks(project);
  const [leadType, selectedId] = leadId.split(":");
  return {
    ...(!locked.title && title.trim() !== project?.title && { title: title.trim() }),
    ...(!locked.status && status !== project?.status && { status }),
    ...(!locked.priority && priority !== project?.priority && { priority }),
    ...(!locked.start && start !== (project?.start_date ?? "") && { start_date: start || null }),
    ...(!locked.due && due !== (project?.due_date ?? "") && { due_date: due || null }),
    ...(!project && { visibility }),
    ...(!locked.lead && projectLeadKey(project) !== leadId && { lead_type: leadType || null, lead_id: selectedId || null }),
    ...(!locked.description && description !== (project?.description ?? "") && {
      description: description.trim() || null,
      expected_description_revision: project?.description_revision,
    }),
  };
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validTime(time: string, timezone: string) {
  if (!clock.test(time) || !timezone || timezone === "Local") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function validQuietHours(hours: QuietHours) {
  return hours.start !== hours.end && clock.test(hours.end) && validTime(hours.start, hours.timezone);
}

export interface MappingRequirement {
  status_key: string;
  issue_count: number;
  suggested_status_key: string;
}

export function workflowMapping(required: MappingRequirement[], allowed: string[], choices: Record<string, string>) {
  const entries = required.map(({ status_key, suggested_status_key }) =>
    [status_key, choices[status_key] ?? suggested_status_key] as const,
  );
  return entries.every(([, target]) => allowed.includes(target)) ? Object.fromEntries(entries) : null;
}

export interface Resource {
  id: string;
  label?: string | null;
  resource_type: "github_repo" | "local_directory";
  resource_ref: {
    url?: string;
    ref?: string;
    default_branch_hint?: string;
    sparse_paths?: string[];
    daemon_id?: string;
    local_path?: string;
    label?: string;
    execution_mode?: "in_place" | "worktree";
  };
}

export function safeRepoUrl(value: string) {
  if (/[\s\\?#\x00-\x1f]/.test(value)) return "";
  if (!value.includes("://")) return /^(git@[\w.-]+|[\w.-]+\.[\w-]+):[^@]+$/.test(value) ? value : "";
  try {
    const url = new URL(value);
    if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol) || !url.hostname || url.password) return "";
    if (url.username && (url.protocol !== "ssh:" || url.username !== "git")) return "";
    return value;
  } catch {
    return "";
  }
}

export function resourceDraft(resource?: Resource) {
  const reference = resource?.resource_ref;
  return {
    id: resource?.id,
    redacted: hasRedactedFields(resource) || hasRedactedFields(reference),
    type: resource?.resource_type ?? "github_repo",
    label: resource?.label ?? reference?.label ?? "",
    url: safeRepoUrl(reference?.url ?? ""),
    branch: reference?.default_branch_hint ?? "",
    ref: reference?.ref ?? "",
    sparse: reference?.sparse_paths?.join("\n") ?? "",
    daemon: reference?.daemon_id ?? "",
    path: reference?.local_path ?? "",
    mode: reference?.execution_mode ?? "in_place",
  };
}

export function resourceBody(draft: ReturnType<typeof resourceDraft>) {
  if (draft.redacted) return null;
  const label = draft.label.trim() || null;
  const base = draft.id ? { label } : { resource_type: draft.type, label };
  if (draft.type === "local_directory") {
    const path = draft.path.trim();
    if (!draft.daemon || !/^(\/|\\\\|[a-z]:[\\/])/i.test(path) || /[\x00-\x1f]/.test(path)) return null;
    return { ...base, resource_ref: {
      local_path: path, daemon_id: draft.daemon, execution_mode: draft.mode, ...(label && { label }),
    } };
  }
  const url = safeRepoUrl(draft.url.trim());
  const ref = draft.ref.trim();
  const branch = draft.branch.trim();
  const sparse = draft.sparse.split(/\r?\n/).map(path => path.trim()).filter(Boolean)
    .map(path => path.replace(/\\/g, "/").replace(/\/+$/, ""));
  if (!url || draft.type !== "github_repo") return null;
  if (ref.length > 255 || /[\s\x00-\x1f\x7f~^:?*[\]\\]|\.\.|@\{|^@$|^-|^\/|\/\/|[/.]$/.test(ref)
    || ref.split("/").some(part => part.startsWith(".") || part.endsWith(".lock"))) return null;
  if (sparse.some(path => /^.:|[\x00-\x1f]/.test(path) || path.split("/").some(part => ["", ".", "..", ".git"].includes(part)))) return null;
  return { ...base, resource_ref: {
    url, ...(ref && { ref }), ...(branch && { default_branch_hint: branch }), ...(sparse.length && { sparse_paths: sparse }),
  } };
}
