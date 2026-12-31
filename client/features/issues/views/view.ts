import { z } from "zod";
import type { IssueStatusEntry } from "../../../data/model";

export const modes = {
  list: ["Issues.22", "List"],
  board: ["Issues.21", "Columns3"],
  table: ["Views.table", "Table"],
  gantt: ["Views.gantt", "ChartGantt"],
  swimlane: ["Views.swimlane", "Rows3"],
} as const;

export const scopes = {
  all: "Nav.20", mine: "Nav.21", active: "Nav.22", done: "AgentDetail.6", closed: "AgentDetail.9",
} as const;

export const dimensions = {
  status: "statuses", priority: "priorities", assignee: "assignees", creator: "creators",
  project: "project_ids", projectStatus: "project_statuses", label: "label_ids",
  relation: "relations", dueDate: "due_dates",
} as const;

export const operators = ["contains", "gt", "gte", "lt", "lte", "before", "after"] as const;
export const sortKeys = ["updated_at", "created_at", "last_activity", "priority", "status", "title", "start_date", "due_date", "position"];
export const groupKeys = ["status", "none", "priority", "assignee", "project", "parent"];
export const priorities = ["urgent", "high", "medium", "low", "none"];
export const mineRelations = ["assigned", "my_agents"];
export const propertyKey = /^property:[\w-]{1,80}$/;
const dateFields = ["created_at", "updated_at"] as const;
const presetDays = { today: 1, last_3_days: 3, last_7_days: 7 };
const myVariants = ["assigned", "created", "involved", "any"];
const phases: Record<string, string[]> = {
  active: ["started", "in_progress", "in_review", "blocked", "review"],
  done: ["done", "completed"],
  closed: ["closed", "cancelled"],
};

export type Mode = keyof typeof modes;
export type Scope = { view: keyof typeof scopes; project: string; variant?: string | null };
export type FilterValue = string | { op: typeof operators[number]; value: string };
export type Condition = { type: "condition"; id: string; field: string; negated: boolean; values: FilterValue[] };
export type Group = { type: "group"; id: string; match: "all" | "any"; children: (Condition | Group)[] };
export type DateRange = { field: typeof dateFields[number] } & (
  { preset: keyof typeof presetDays } | { from: string; to: string }
);
export type ViewSettings = {
  viewMode: Mode;
  grouping: string;
  sortBy: string;
  sortDirection: "asc" | "desc";
  showSubIssues: boolean;
  search: string;
  advancedFilter: Group;
  dateFilter: DateRange | null;
  activity: "all" | "running" | "idle";
  unreadFilter: boolean;
};

let serial = 0;
export function group(children: Group["children"] = []): Group {
  return { type: "group", id: `group-${++serial}`, match: "all", children };
}

export function condition(field: string, values: FilterValue[] = [], negated = false): Condition {
  return { type: "condition", id: `rule-${++serial}`, field, negated, values };
}

export function defaults(viewMode: Mode): ViewSettings {
  return {
    viewMode, grouping: "status", sortBy: "updated_at", sortDirection: "desc", showSubIssues: true,
    search: "", advancedFilter: group(), dateFilter: null, activity: "all", unreadFilter: false,
  };
}

export function routeScope(params: Record<string, string>): Scope {
  return {
    view: Object.hasOwn(scopes, params.view) ? params.view as Scope["view"] : "all",
    project: /^[\w-]{1,80}$/.test(params.project ?? "") ? params.project : "",
  };
}

export function phaseKeys(view: Scope["view"], statuses: IssueStatusEntry[]) {
  const phase = phases[view];
  if (!phase) return undefined;
  return statuses.filter(status => phase.includes(status.category)).map(status => status.key);
}

export function columnKeys(view: Scope["view"], statuses: IssueStatusEntry[], tree: Group) {
  const keys = phaseKeys(view, statuses) ?? statuses.map(status => status.key);
  if (!tree.children.length) return keys;
  return keys.filter(key => {
    function allowed(node: Condition | Group): boolean {
      if (node.type === "condition") return node.field !== "status" || node.negated !== node.values.includes(key);
      return node.match === "all" ? node.children.every(allowed) : node.children.some(allowed);
    }
    return allowed(tree);
  });
}

export function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validValue(type: string, text: string) {
  if (!text.trim() || text.length > 4096) return false;
  if (type === "date") return validDay(text);
  if (type === "number") return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(text) && Number.isFinite(Number(text));
  if (type === "url" || type === "multi_url") return /^https?:\/\/[^\s/]+(?:\/\S*)?$/i.test(text);
  return true;
}

export function filterCount(tree: Group): number {
  return tree.children.reduce((count, node) => count + (node.type === "group" ? filterCount(node) : 1), 0);
}

export function laneField(grouping: string) {
  return grouping === "status" || grouping === "none" ? "assignee" : grouping;
}

export function localDay(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function dateWindow(range: DateRange, today: string) {
  const start = new Date(("preset" in range ? today : range.from) + "T00:00:00");
  const end = new Date(("preset" in range ? today : range.to) + "T00:00:00");
  if ("preset" in range) start.setDate(start.getDate() + 1 - presetDays[range.preset]);
  end.setDate(end.getDate() + 1);
  return { field: range.field, start: start.toISOString(), end: end.toISOString() };
}

function tableNode(node: Group | Condition): object {
  if (node.type === "group") return { match: node.match, children: node.children.map(tableNode) };
  return {
    field: dimensions[node.field as keyof typeof dimensions] ?? node.field,
    ...(node.negated && { negate: true }), values: node.values,
  };
}

function myScope(scope: Scope) {
  return scope.view === "mine" && myVariants.includes(scope.variant ?? "");
}

export function tableQuery(
  scope: Scope, settings: ViewSettings, statuses: IssueStatusEntry[], today: string, unread: string[],
) {
  const variant = scope.variant;
  const actors = variant === "members" ? ["member"] : variant === "agents" ? ["agent", "squad"] : undefined;
  const phase = phaseKeys(scope.view, statuses);
  const advanced = settings.advancedFilter.children.length ? tableNode(settings.advancedFilter) : undefined;
  return {
    scope: myScope(scope) ? { kind: "my", relation: variant } : {
      ...(scope.project ? { kind: "project", project_id: scope.project } : { kind: "workspace" }),
      ...(actors && { assignee_types: actors }),
    },
    filters: {
      ...(scope.view === "mine" && !myScope(scope) && { relations: mineRelations }),
      ...(phase && { statuses: phase }),
      ...(advanced && { advanced, today }),
      ...(settings.dateFilter && { date: dateWindow(settings.dateFilter, today) }),
      ...(settings.activity === "running" && { working_only: true }),
      ...(settings.activity === "idle" && { idle_only: true }),
      ...(settings.unreadFilter && { unread_issue_ids: unread }),
      include_sub_issues: settings.showSubIssues,
    },
    ...(settings.search.trim() && { search: settings.search.trim() }),
    sort: { field: settings.sortBy, direction: settings.sortBy === "position" ? "asc" : settings.sortDirection },
  };
}

const identifier = z.string().regex(/^[\w-]{1,80}$/);
const record = z.record(z.string(), z.unknown());
const savedSchema = z.object({
  id: identifier, name: z.string().min(1).max(160), owner_id: identifier,
  scope_type: z.enum(["workspace", "project", "my"]), scope_id: identifier.nullish(),
  scope_variant: z.string().nullish(), visibility: z.enum(["private", "workspace"]),
  definition_version: z.literal(1), revision: z.number().int().positive(), query: record, display: record,
});
export type SavedView = z.infer<typeof savedSchema>;

export function savedView(data: unknown) {
  return savedSchema.safeParse(data).data;
}

const valueText = z.string().min(1).max(4096);
const valuesSchema = z.array(z.union([valueText, z.object({ op: z.enum(operators), value: valueText })])).max(50);
const actorList = z.array(z.object({ type: z.enum(["member", "agent", "squad"]), id: identifier })).max(50);
const day = z.string().refine(validDay);
const dateSchema = z.union([
  z.object({ field: z.enum(dateFields), preset: z.enum(["today", "last_3_days", "last_7_days"]) }),
  z.object({ field: z.enum(dateFields), from: day, to: day }).refine(range => range.from <= range.to),
]);

function readTree(input: unknown, depth = 0): Group {
  const raw = record.parse(input);
  if (depth > 4 || raw.type !== "group" || !Array.isArray(raw.children) || raw.children.length > 40) throw new Error();
  const children = raw.children.map(child => {
    if (child?.type === "group") return readTree(child, depth + 1);
    const field = child?.field;
    if (child?.type !== "condition" || typeof field !== "string" ||
      (!Object.hasOwn(dimensions, field) && !propertyKey.test(field))) throw new Error();
    const values = valuesSchema.parse(child.values);
    if (!values.length || (!propertyKey.test(field) && values.some(value => typeof value !== "string"))) throw new Error();
    return condition(field, values, child.negated === true);
  });
  return { ...group(children), match: z.enum(["all", "any"]).parse(raw.match) };
}

function readFilters(query: SavedView["query"], scope: Scope) {
  const tree = query.advancedFilter ? readTree(query.advancedFilter) : group();
  const negated = z.array(z.string()).parse(query.negatedFilters ?? []);
  const simple: Condition[] = [];
  for (const field of Object.keys(dimensions)) {
    const raw = query[`${field}Filters`] ?? [];
    if ((field === "relation" && scope.view === "mine") || (field === "project" && scope.project)) continue;
    const values = field === "assignee" || field === "creator"
      ? actorList.parse(raw).map(actor => `${actor.type}:${actor.id}`)
      : z.array(valueText).max(50).parse(raw);
    if ((field === "project" && query.includeNoProject) || (field === "assignee" && query.includeNoAssignee)) values.push("none");
    if (values.length) simple.push(condition(field, values, negated.includes(field)));
  }
  for (const [key, values] of Object.entries(record.parse(query.propertyFilters ?? {}))) {
    const parsed = valuesSchema.parse(values);
    if (parsed.length) simple.push(condition(`property:${identifier.parse(key)}`, parsed));
  }
  if (!simple.length) return tree;
  return group([...simple, ...(tree.children.length ? [tree] : [])]);
}

export function restoreView(saved: SavedView): { scope: Scope; settings: ViewSettings } | null {
  try {
    const { query, display, scope_type, scope_variant } = saved;
    if (scope_type === "project" && !saved.scope_id) return null;
    if (scope_type === "my" ? !myVariants.includes(scope_variant ?? "any") :
      scope_variant && !["members", "agents"].includes(scope_variant)) return null;
    const relations = query.relationFilters;
    const mine = scope_type === "my" || (Array.isArray(relations) &&
      relations.length === 2 && mineRelations.every(value => relations.includes(value)) &&
      !z.array(z.string()).parse(query.negatedFilters ?? []).includes("relation"));
    const scope: Scope = {
      view: mine ? "mine" : "all", project: scope_type === "project" ? saved.scope_id! : "",
      variant: scope_type === "my" ? scope_variant ?? "any" : scope_variant,
    };
    const viewMode = typeof display.viewMode === "string" && Object.hasOwn(modes, display.viewMode)
      ? display.viewMode as Mode : "list";
    const grouping = display.paseoGrouping ?? (viewMode === "swimlane" ? display.swimlaneGrouping :
      viewMode === "list" ? display.listGrouping : display.grouping);
    const sortBy = display.sortBy;
    return { scope, settings: {
      viewMode,
      grouping: typeof grouping === "string" && (groupKeys.includes(grouping) || propertyKey.test(grouping)) ? grouping : "status",
      sortBy: typeof sortBy === "string" && (sortKeys.includes(sortBy) || propertyKey.test(sortBy)) ? sortBy : "updated_at",
      sortDirection: display.sortDirection === "asc" || sortBy === "position" ? "asc" : "desc",
      showSubIssues: display.showSubIssues !== false,
      search: z.string().max(200).parse(query.search ?? ""),
      advancedFilter: readFilters(query, scope),
      dateFilter: query.dateFilter ? dateSchema.parse(query.dateFilter) : null,
      activity: query.agentRunningFilter ? "running" : query.agentIdleFilter ? "idle" : "all",
      unreadFilter: query.unreadFilter === true,
    } };
  } catch {
    return null;
  }
}

export function viewDefinition(scope: Scope, settings: ViewSettings, statuses: IssueStatusEntry[]) {
  const { viewMode, grouping, sortBy, sortDirection, showSubIssues } = settings;
  return {
    scope_type: myScope(scope) ? "my" : scope.project ? "project" : "workspace",
    scope_id: scope.project || null, scope_variant: scope.variant ?? null, definition_version: 1,
    query: {
      relationFilters: scope.view === "mine" && !myScope(scope) ? mineRelations : [],
      statusFilters: phaseKeys(scope.view, statuses) ?? [],
      search: settings.search.trim(), advancedFilter: settings.advancedFilter.children.length ? settings.advancedFilter : null,
      agentRunningFilter: settings.activity === "running", agentIdleFilter: settings.activity === "idle",
      unreadFilter: settings.unreadFilter, dateFilter: settings.dateFilter,
    },
    display: {
      viewMode, sortBy, sortDirection, showSubIssues, paseoGrouping: grouping,
      grouping: ["status", "project", "assignee"].includes(grouping) || propertyKey.test(grouping) ? grouping : "status",
      listGrouping: grouping === "status" ? "status" : "none",
      swimlaneGrouping: ["project", "parent"].includes(grouping) ? grouping : "assignee",
    },
  };
}
