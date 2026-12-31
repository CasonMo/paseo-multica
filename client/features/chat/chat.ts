import type { Agent, ChatMessage, ChatSession } from "../../data/model";

export interface Session extends ChatSession {
  project_id?: string | null;
  is_project_main?: boolean;
}

export type SessionFilter = "active" | "pinned" | "archived";

export function visibleSessions(sessions: Session[], agents: Map<string, Agent>, filter: SessionFilter, search: string) {
  const needle = search.trim().toLowerCase();
  return sessions.filter(session => {
    if ((filter === "archived") !== (session.status === "archived")) return false;
    if (filter === "pinned" && !session.pinned) return false;
    return !needle || [session.title, agents.get(session.agent_id)?.name, session.last_message?.content]
      .some(text => text?.toLowerCase().includes(needle));
  }).sort((left, right) => Number(!!right.pinned) - Number(!!left.pinned) || right.updated_at.localeCompare(left.updated_at));
}

export function searchMessages(messages: ChatMessage[], search: string) {
  const needle = search.trim().toLowerCase();
  return needle ? messages.filter(message => message.content?.toLowerCase().includes(needle)) : messages;
}

export interface QueuedTask {
  task_id: string;
  message_id?: string;
  message_kind?: string;
  content?: string;
  content_redacted?: boolean;
  wakeup_id?: string;
}

export function canEditQueuedMessage(task: QueuedTask) {
  return task.message_kind === "message" && !!task.message_id && typeof task.content === "string" && !task.content_redacted;
}

export interface PendingTask {
  task_id?: string;
  created_at?: string;
  status?: string;
  supports_queue: boolean;
  can_supplement: boolean;
  queued_tasks?: QueuedTask[];
}

export function movedTaskIds(tasks: QueuedTask[], index: number, direction: -1 | 1) {
  const ids = tasks.map(task => task.task_id);
  const other = index + direction;
  if (!ids[index] || !ids[other] || ids.some(id => !id) || new Set(ids).size !== ids.length) return null;
  [ids[index], ids[other]] = [ids[other], ids[index]];
  return ids;
}

export function cancelTask(sessionId: string, taskId: string, queued: boolean) {
  return {
    method: "POST" as const,
    path: `/api/tasks/${taskId}/cancel`,
    query: queued ? { expected_status: "queued", chat_session_id: sessionId, queue_action: "remove" } : undefined,
  };
}

export interface Wakeup {
  id: string;
  chat_session_id: string;
  chat_session_title?: string;
  project_title?: string;
  title: string;
  instruction: string;
  kind: "at" | "condition" | "check";
  status: string;
  interval_seconds?: number | null;
  fire_at?: string | null;
  next_eval_at: string;
  expires_at: string;
  last_check_note?: string | null;
  last_task_id?: string | null;
  last_task_status?: string;
  end_reason?: string | null;
  ended_at?: string | null;
}

export function wakeupAction(item: Wakeup, now = Date.now()) {
  if (item.status === "cancelled" && item.end_reason === "cancelled_by_user" && item.ended_at
    && now - Date.parse(item.ended_at) <= 600_000) return "restore";
  if ((item.status === "expired" || item.status === "fired") && item.last_task_id
    && (item.last_task_status === "failed" || item.last_task_status === "cancelled")) return "retry";
  return null;
}

export function wakeupTiming(kind: Wakeup["kind"], input: string, seconds: string, now = Date.now(), priorInterval?: number | null) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(input.trim());
  if (!parts) return null;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  const delay = date.getTime() - now;
  if (delay <= 0 || delay > (kind === "at" ? 30 : 7) * 86_400_000) return null;
  if (kind === "at") return { at: date.toISOString() };
  if (kind === "condition") return { expires_at: date.toISOString() };
  const interval = Number(seconds);
  if (kind !== "check" || !/^\d+$/.test(seconds) || interval < 600 || interval > 604800
    || Math.floor(delay / (interval * 1000)) > 100) return null;
  return { expires_at: date.toISOString(), ...(priorInterval !== interval && { interval_seconds: interval }) };
}

export function projectSchedule(session: Session, title: string, instruction: string) {
  if (!session.is_project_main || !session.project_id || session.status !== "active"
    || !session.agent_id || !title.trim() || !instruction.trim()) return null;
  return {
    title: title.trim(),
    description: instruction.trim(),
    execution_mode: "chat_turn",
    assignee_type: "agent",
    assignee_id: session.agent_id,
    project_id: session.project_id,
    target_chat_session_id: session.id,
  };
}
