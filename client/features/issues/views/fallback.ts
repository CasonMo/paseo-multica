import type { Agent, Project, Squad } from "../../../data/model";
import type { Row } from "./issues";
import type { Condition, FilterValue, Group, Scope, ViewSettings, tableQuery } from "./view";

type Spec = ReturnType<typeof tableQuery>;

export function listQuery(scope: Scope, spec: Spec, userId?: string, agents?: Agent[]) {
  const date = spec.filters.date;
  const mine = scope.view === "mine" && !scope.variant && userId && agents
    ? [userId, ...agents.filter(agent => agent.owner_id === userId).map(agent => agent.id)] : [];
  return {
    sort: spec.sort.field, direction: spec.sort.direction,
    ...(mine.length > 0 && mine.length <= 100 && { assignee_ids: mine.join(",") }),
    ...(scope.project && { project_id: scope.project }),
    ...(scope.view === "active" && { status_category: "started" }),
    ...((scope.view === "done" || scope.view === "closed") && { status_category: scope.view }),
    ...(spec.search && { q: spec.search }),
    ...(date && { date_field: date.field, date_start: date.start, date_end: date.end }),
    ...(!spec.filters.include_sub_issues && { top_level_only: true }),
  };
}

export function usesSubscription(tree: Group): boolean {
  return tree.children.some(node => node.type === "group" ? usesSubscription(node) :
    node.field === "relation" && node.values.includes("subscribed"));
}

function compare(value: string, target: FilterValue) {
  if (typeof target === "string") return value === target;
  switch (target.op) {
    case "contains": return value.toLowerCase().includes(target.value.toLowerCase());
    case "gt": return Number(value) > Number(target.value);
    case "gte": return Number(value) >= Number(target.value);
    case "lt": return Number(value) < Number(target.value);
    case "lte": return Number(value) <= Number(target.value);
    case "before": return value < target.value;
    case "after": return value > target.value;
  }
}

function dueValues(issue: Row, today: string) {
  if (!issue.due_date) return ["none"];
  const now = Date.parse(today);
  const distance = (Date.parse(issue.due_date.slice(0, 10)) - now) / 86400000;
  const weekday = (new Date(now).getUTCDay() + 6) % 7;
  const values = [];
  if (distance < 0) values.push("overdue");
  if (distance === 0) values.push("today");
  if (distance >= 0 && distance < 7) values.push("next_7_days");
  if (distance >= -weekday && distance < 7 - weekday) values.push("this_week");
  return values;
}

export function listPredicate(scope: Scope, settings: ViewSettings, spec: Spec, source: {
  userId?: string; agents: Agent[]; squads: Squad[]; projects: Project[];
  working: ReadonlyMap<string, unknown>; subscribed: string[]; today: string;
}) {
  const { userId, working, today } = source;
  const owned = new Set(source.agents.filter(agent => userId && agent.owner_id === userId).map(agent => agent.id));
  const led = new Set(source.squads.filter(squad => squad.leader_id && owned.has(squad.leader_id)).map(squad => squad.id));
  const projects = new Map(source.projects.map(project => [project.id, project.status]));
  const unread = new Set(spec.filters.unread_issue_ids);
  const subscribed = new Set(source.subscribed);
  return (issue: Row & { blocked_count?: number }) => {
    const assigned = Boolean(userId && issue.assignee_id === userId);
    const created = Boolean(userId && issue.creator_id === userId);
    const agent = owned.has(issue.assignee_id ?? "");
    const involved = agent || led.has(issue.assignee_id ?? "");
    if (scope.view === "mine") {
      const mine = scope.variant === "assigned" ? assigned : scope.variant === "created" ? created :
        scope.variant === "involved" ? involved : scope.variant === "any" ? assigned || created || involved : assigned || agent;
      if (!mine) return false;
    }
    if (scope.project && issue.project_id !== scope.project) return false;
    if (scope.variant === "members" && issue.assignee_type !== "member") return false;
    if (scope.variant === "agents" && !["agent", "squad"].includes(issue.assignee_type ?? "")) return false;
    if (spec.filters.statuses && !spec.filters.statuses.includes(issue.status)) return false;
    if (!settings.showSubIssues && issue.parent_issue_id) return false;
    if (settings.unreadFilter && !unread.has(issue.id)) return false;
    if (settings.activity !== "all" && working.has(issue.id) !== (settings.activity === "running")) return false;
    const date = spec.filters.date;
    if (date) {
      const stamp = Date.parse(issue[date.field]);
      if (!(stamp >= Date.parse(date.start) && stamp < Date.parse(date.end))) return false;
    }
    function values(field: string): string[] {
      switch (field) {
        case "status": return [issue.status];
        case "priority": return [issue.priority];
        case "assignee": return [issue.assignee_id ? `${issue.assignee_type ?? "member"}:${issue.assignee_id}` : "none"];
        case "creator": return [`${issue.creator_type ?? "member"}:${issue.creator_id}`];
        case "project": return [issue.project_id || "none"];
        case "projectStatus": return [projects.get(issue.project_id ?? "") ?? ""];
        case "label": return issue.labels?.map(label => label.id) ?? [];
        case "dueDate": return dueValues(issue, today);
        case "relation": return [
          assigned && "assigned", agent && "my_agents", created && "created",
          subscribed.has(issue.id) && "subscribed", Boolean(issue.blocked_count) && "blocked",
        ].filter((value): value is string => typeof value === "string");
        default: {
          const raw = issue.properties?.[field.slice(9)];
          return raw == null || (Array.isArray(raw) && !raw.length) ? ["__none__"] : Array.isArray(raw) ? raw : [String(raw)];
        }
      }
    }
    function matches(node: Condition | Group): boolean {
      if (node.type === "group") return node.match === "any" ? node.children.some(matches) : node.children.every(matches);
      const actual = values(node.field);
      return node.negated !== actual.some(value => node.values.some(target => compare(value, target)));
    }
    return !spec.filters.advanced || matches(settings.advancedFilter);
  };
}
