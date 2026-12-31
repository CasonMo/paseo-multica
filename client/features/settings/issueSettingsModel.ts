import { z } from "zod";
import { propertySchema } from "../issues/views/issues";

export const paths = { property: "/api/properties", status: "/api/issue-statuses", action: "/api/quick-actions" };
export type Kind = keyof typeof paths;
export const propertyTypes = propertySchema.shape.type.options;
export const propertyIcons = [
  "", "circle-dot", "signal-high", "user-round", "folder-kanban", "calendar-days", "tag", "milestone", "flag",
  "bookmark", "star", "target", "shield", "bug", "zap", "rocket", "sparkles", "lightbulb", "globe-2", "link",
  "hash", "list-checks", "circle-check", "clock-3", "briefcase-business", "layers-3", "gauge", "database",
  "code-2", "palette", "megaphone", "map-pin", "package", "wrench", "heart", "circle-alert", "lock-keyhole",
] as const;
export const statusIcons = ["", "dotted", "circle", "half", "three_quarters", "check", "slash", "cross"] as const;
export const categories = ["unstarted", "started", "done", "closed"] as const;
const builtins = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"] as const;
const category = z.enum([...categories, ...builtins]).transform(value => {
  if (value === "todo" || value === "backlog") return "unstarted";
  if (value === "in_review" || value === "in_progress" || value === "blocked") return "started";
  return value === "cancelled" ? "closed" : value;
});
const identifier = propertySchema.shape.id;
const color = z.string().trim().regex(/^#?[\da-f]{6}$/i).transform(value => "#" + value.slice(-6).toLowerCase());
const base = {
  id: identifier, workspace_id: identifier.optional(), name: z.string().min(1), description: z.string().default(""),
};
const option = z.object({ id: identifier, name: z.string(), color });
const property = propertySchema.extend({
  ...base, icon: z.enum(propertyIcons).default(""), usage_count: z.number().int().nonnegative().default(0),
  config: z.object({ options: z.array(option).max(200).default([]) }),
}).transform(({ config, ...entry }) => ({
  ...entry, kind: "property" as const, archived: !!(entry.archived || entry.archived_at), options: config.options,
}));
const status = z.object({
  ...base, category, color, key: z.string().regex(/^[a-z0-9][a-z0-9_]{0,31}$/), icon: z.enum(statusIcons).default(""),
  is_system: z.boolean(), parks_agent: z.boolean(), archived_at: z.string().nullish(),
}).transform(entry => ({ ...entry, kind: "status" as const, archived: !!entry.archived_at }));
const action = z.object({
  ...base, prompt: z.string(), assignee_type: z.enum(["", "agent", "squad"]), assignee_id: identifier.or(z.literal("")),
  status: z.enum(["active", "archived"]), visibility: z.enum(["public", "private"]), created_by_id: identifier,
  target_name: z.string().optional(), target_public: z.boolean(), target_missing: z.boolean(),
  use_count: z.number().int().nonnegative().default(0),
}).transform(entry => ({
  ...entry, kind: "action" as const, archived: entry.status === "archived",
  target: entry.assignee_type ? `${entry.assignee_type}:${entry.assignee_id}` : "",
}));
const catalogs = {
  property: z.object({ properties: z.array(property) }).transform(data => data.properties),
  status: z.object({ statuses: z.array(status) }).transform(data => data.statuses),
  action: z.object({ quick_actions: z.array(action) }).transform(data => data.quick_actions),
};
export type Entry = z.infer<(typeof catalogs)[Kind]>[number];
type Status = z.infer<typeof status>;
type Action = z.infer<typeof action>;
export type Option = { id?: string; name: string; color: string };
export type Draft = Pick<Entry, "name" | "description"> & (
  | (Pick<z.infer<typeof property>, "kind" | "type" | "icon"> & { options: Option[] })
  | Pick<Status, "kind" | "key" | "category" | "color" | "icon" | "parks_agent">
  | Pick<Action, "kind" | "target" | "prompt" | "visibility">
);

export function readCatalog(kind: Kind, data: unknown, workspaceId: string, userId: string): Entry[] {
  const rows: Entry[] = catalogs[kind].parse(data);
  if (rows.some(row => row.workspace_id && row.workspace_id !== workspaceId) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error();
  return rows.filter(row => row.kind !== "action" || row.visibility === "public" || row.created_by_id === userId);
}

export function blank(kind: Kind): Draft {
  const fields = { name: "", description: "" };
  if (kind === "property") return { ...fields, kind, type: "text", icon: "", options: [] };
  if (kind === "status") return { ...fields, kind, category: "started", key: "", color: "#3b82f6", icon: "", parks_agent: false };
  return { ...fields, kind, prompt: "", visibility: "private", target: "" };
}

export function archiveRequest(entry: Entry) {
  const path = paths[entry.kind] + "/" + entry.id;
  if (entry.kind === "status") {
    return entry.is_system || entry.archived ? null : { method: "DELETE", path } as const;
  }
  const body = entry.kind === "property" ? { archived: !entry.archived } : { status: entry.archived ? "active" : "archived" };
  return { method: "PATCH", path, body } as const;
}

export function reorder(entries: Entry[], current: Status, step: -1 | 1) {
  const ids = entries.filter(row => row.kind === "status" && !row.archived && row.category === current.category).map(row => row.id);
  const index = ids.indexOf(current.id);
  const next = index + step;
  if (index < 0 || !ids[next]) return;
  [ids[index], ids[next]] = [ids[next], ids[index]];
  return { category: current.category, ids, include_system: true };
}

export function canPark(value: Status["category"]) {
  return value === "unstarted" || value === "started";
}

const actor = z.object({ id: identifier, name: z.string().min(1), archived_at: z.string().nullish() });
const agent = actor.extend({
  permission_mode: z.string().optional(), invocation_targets: z.array(z.object({ target_type: z.string() })).nullish(),
});
const squad = actor.extend({ leader_id: identifier });
export type Target = { value: string; name: string; type: "agent" | "squad"; id: string; public: boolean };

export function actionTargets(agents: unknown[], squads: unknown[]): Target[] {
  const targets: Target[] = [];
  const everyone = new Map<string, boolean>();
  for (const raw of agents) {
    const item = agent.safeParse(raw).data;
    if (!item || item.archived_at) continue;
    const shared = item.permission_mode === "public_to" && !!item.invocation_targets?.some(rule => rule.target_type === "workspace");
    everyone.set(item.id, shared);
    targets.push({ value: "agent:" + item.id, name: item.name, type: "agent", id: item.id, public: shared });
  }
  for (const raw of squads) {
    const item = squad.safeParse(raw).data;
    if (!item || item.archived_at || !everyone.has(item.leader_id)) continue;
    targets.push({ value: "squad:" + item.id, name: item.name, type: "squad", id: item.id, public: everyone.get(item.leader_id) === true });
  }
  return targets;
}

const reserved = new Set([
  "status", "priority", "assignee", "project", "parent", "stage", "label", "labels", "start_date", "due_date",
  "title", "description", "creator", "created_at", "updated_at", "metadata", "properties",
]);
const invalidName = (value: string, max: number) =>
  !value.trim() || /\p{Cc}/u.test(value) || Array.from(value.trim()).length > max;

export function definitionBody(draft: Draft, original?: Entry, targets: Target[] = []) {
  const name = draft.name.trim();
  const description = draft.description.trim();
  if (original && original.kind !== draft.kind) return "Data.invalid";
  if (invalidName(draft.name, draft.kind === "status" ? 64 : 32)) return "Fields.nameError";
  if (Array.from(description).length > (draft.kind === "property" ? 500 : draft.kind === "action" ? 200 : 256)) return "Fields.longDescription";
  if (draft.kind === "property") {
    if (original?.kind === "property" && draft.type !== original.type) return "Data.invalid";
    if (reserved.has(name.toLowerCase().replaceAll(" ", "_"))) return "Fields.reserved";
    const body = { name, description, icon: draft.icon, ...(!original && { type: draft.type }) };
    if (draft.type !== "select" && draft.type !== "multi_select") return body;
    if (original?.kind === "property" && draft.options === original.options) return body;
    if (!draft.options.length || draft.options.length > 200) return "Fields.optionCount";
    const seen = new Set<string>();
    const options = [];
    for (const item of draft.options) {
      const lower = item.name.trim().toLowerCase();
      if (invalidName(item.name, 32) || seen.has(lower)) return "Fields.optionName";
      seen.add(lower);
      const parsed = color.safeParse(item.color);
      if (!parsed.success) return "Fields.invalidColor";
      options.push({ ...(item.id && { id: item.id }), name: item.name.trim(), color: parsed.data });
    }
    return { ...body, config: { options } };
  }
  if (draft.kind === "status") {
    if (original?.kind === "status" && (original.is_system || original.archived)) return "TeamOps.forbidden";
    if (original?.kind === "status" && (draft.category !== original.category || draft.key !== original.key)) return "Data.invalid";
    const key = draft.key.trim().toLowerCase();
    if (!original && key && (!/^[a-z0-9][a-z0-9_]{0,31}$/.test(key) || [...builtins, ...categories].some(value => key === value))) return "Fields.invalidKey";
    const parsed = color.safeParse(draft.color);
    if (!parsed.success) return "Fields.invalidColor";
    return {
      name, description, color: parsed.data, icon: draft.icon,
      ...(!original && { category: draft.category, ...(key && { key }) }),
      ...(canPark(draft.category) && { parks_agent: draft.parks_agent }),
    };
  }
  const prompt = draft.prompt.trim();
  if (!prompt || Array.from(prompt).length > 4000 || /\{\{[^}]*\}\}|mention:\/\/(agent|squad|member|all)\//.test(prompt)) return "Fields.promptError";
  const target = targets.find(item => item.value === draft.target);
  if (draft.target && (!target || (draft.visibility === "public" && !target.public))) return "Fields.targetError";
  return { name, description, visibility: draft.visibility, prompt, assignee_type: target?.type ?? "", assignee_id: target?.id ?? "" };
}
