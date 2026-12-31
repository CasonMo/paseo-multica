import { z } from "zod";
import type { Issue } from "../../../data/model";

const valueSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
export type Row = Issue & { properties?: Record<string, z.infer<typeof valueSchema>> };
const rowSchema = z.looseObject({
  id: z.string().min(1), title: z.string(), identifier: z.string(), status: z.string(), priority: z.string(),
  created_at: z.string(), updated_at: z.string(),
  properties: z.record(z.string(), valueSchema.catch("")).nullish().transform(value => value ?? {}),
  labels: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() })).nullish().transform(value => value ?? []),
});
const pageSchema = z.object({
  rows: z.array(z.object({ issue: rowSchema, comment_count: z.number().int().nonnegative().optional().catch(undefined) })),
  total: z.number().int().nonnegative(),
  next_cursor: z.string().max(4096).nullish(),
});

export function issuePage(data: unknown) {
  const page = pageSchema.parse(data);
  const issues = page.rows.map(row => row.comment_count === undefined ? row.issue : { ...row.issue, comment_count: row.comment_count });
  return { issues, total: page.total, next_cursor: page.next_cursor };
}

export function rowsRequest(query: object, limit: number, cursor?: string) {
  return {
    query, group: { kind: "none" }, hierarchy: { enabled: false }, group_key: null, parent_id: null,
    page: { limit, cursor: cursor || null },
  };
}

export function propertyValues(issue: Row, key: string): string[] {
  const value = issue.properties?.[key];
  return value == null ? [] : Array.isArray(value) ? value : [String(value)];
}

export function actorKey(issue: Row, creator = false) {
  const kind = creator ? issue.creator_type : issue.assignee_type;
  const id = creator ? issue.creator_id : issue.assignee_id;
  return id ? `${kind ?? "member"}:${id}` : "";
}

function groupKey(issue: Row, field: string) {
  switch (field) {
    case "status": return issue.status;
    case "priority": return issue.priority;
    case "assignee": return actorKey(issue);
    case "project": return issue.project_id ?? "";
    case "parent": return issue.parent_issue_id ?? "";
    default: return field.startsWith("property:") ? JSON.stringify([...propertyValues(issue, field.slice(9))].sort()) : "";
  }
}

export function groupRows(issues: Row[], field: string, order: string[] = []) {
  const groups = new Map<string, Row[]>();
  for (const key of order) groups.set(key, []);
  for (const issue of issues) {
    const key = groupKey(issue, field);
    const rows = groups.get(key);
    if (rows) rows.push(issue);
    else groups.set(key, [issue]);
  }
  return groups;
}

const dayMs = 86400000;

function dayNumber(value?: string | null) {
  if (typeof value !== "string") return null;
  const day = value.slice(0, 10);
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day ? time / dayMs : null;
}

export function timeline(issues: Row[], today: string) {
  const spans = new Map<string, { start: number; end: number; reversed: boolean }>();
  let first = Infinity;
  let last = -Infinity;
  for (const issue of issues) {
    const start = dayNumber(issue.start_date);
    const due = dayNumber(issue.due_date);
    if (start == null && due == null) continue;
    const left = start ?? due!;
    const right = due ?? left;
    const span = { start: Math.min(left, right), end: Math.max(left, right), reversed: left > right };
    first = Math.min(first, span.start);
    last = Math.max(last, span.end);
    spans.set(issue.id, span);
  }
  const now = dayNumber(today)!;
  if (!spans.size) first = last = now;
  else if (last - first < 6) {
    first -= Math.floor((6 - last + first) / 2);
    last = first + 6;
  }
  const days = last - first + 1;
  const width = Math.max(480, Math.min(days * 38, 3200));
  const unit = width / days;
  const step = Math.ceil(100 / unit);
  const ticks = [];
  for (let offset = 0; offset * unit <= width - 80; offset += step) {
    ticks.push({ left: offset * unit, date: new Date((first + offset) * dayMs).toISOString().slice(0, 10) });
  }
  return { first, unit, width, ticks, spans, today: now >= first && now <= last ? (now - first + 0.5) * unit : null };
}

const propertyTypes = [
  "text", "url", "number", "date", "select", "multi_select", "checkbox", "actor", "multi_actor", "multi_text", "multi_url",
] as const;

export const propertySchema = z.object({
  id: z.string().regex(/^[\w-]{1,80}$/), name: z.string(), type: z.enum(propertyTypes),
  archived: z.boolean().optional(), archived_at: z.string().nullish(),
  config: z.object({
    options: z.array(z.object({ id: z.string(), name: z.string(), color: z.string().optional() })).optional(),
  }).default({}),
});
export type Property = z.infer<typeof propertySchema>;
