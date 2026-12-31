import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { issueCommentCountsRpc } from "../../../../shared/contracts/rpc";
import { asList, asRecord, str, usePagedQuery, useQuery, type ApiFn } from "../../../data/api";
import { beginQuery, useResourceVersion } from "../../../data/cache";
import { canManageIssues, memberIdentity, validId } from "../detail/detail";
import { useWorkbench } from "../../../app/context";
import { t } from "../../../i18n/i18n";
import {
  issueStatusLabel, priorityMeta, PROJECT_STATUS_META, statusColor, statusLabel,
  type Agent, type IssueStatusEntry, type Label, type Project, type Squad,
} from "../../../data/model";
import { actorKey, issuePage, propertySchema, propertyValues, rowsRequest, type Property, type Row } from "./issues";
import { listPredicate, listQuery, usesSubscription } from "./fallback";
import { localDay, phaseKeys, priorities, tableQuery, type Scope, type ViewSettings } from "./view";

const rowsPath = "/api/issues/table/rows";
const unreadPath = "/api/issues/unread";

type CommentEntry = { stamp: string; checked: number; total?: number };

export function useBoardCounts(issues: Row[] | null) {
  const { api, scope } = useWorkbench();
  useResourceVersion(api, "board-seen");
  const request = useRpc(issueCommentCountsRpc);
  const latest = useRef(request);
  latest.current = request;
  const cache = useMemo(() => new Map<string, CommentEntry>(), [scope]);
  const [totals, setTotals] = useState(cache);
  useEffect(() => {
    if (!scope || !issues) return;
    const ids = new Set(issues.map(issue => issue.id));
    for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    const missing: { id: string; stamp: string }[] = [];
    for (const issue of issues) {
      if (!validId(issue.id)) continue;
      const stamp = issue.last_activity_at ?? issue.updated_at;
      const total = issue.comment_count;
      const entry = cache.get(issue.id);
      if (typeof total === "number" && Number.isSafeInteger(total) && total >= 0) {
        cache.set(issue.id, { stamp, total, checked: Date.now() });
      } else if (!entry || entry.stamp !== stamp || Date.now() - entry.checked > 60_000) {
        missing.push({ id: issue.id, stamp });
      }
    }
    setTotals(new Map(cache));
    let active = true;
    const load = async () => {
      for (let start = 0; active && start < missing.length; start += 4) {
        const batch = missing.slice(start, start + 4);
        const counts = await latest.current({ ...scope, issueIds: batch.map(item => item.id) });
        if (!active) return;
        for (const { id, stamp } of batch) {
          cache.set(id, { stamp, checked: Date.now(), total: Object.hasOwn(counts, id) ? counts[id] : undefined });
        }
        setTotals(new Map(cache));
      }
    };
    void load().catch(() => {});
    return () => { active = false; };
  }, [scope, issues, cache]);
  return totals;
}

export function useRows(scope: Scope, settings: ViewSettings, catalog: Catalog, working: ReadonlyMap<string, unknown>) {
  const { api, scopeKey, statusesLoading, user, live } = useWorkbench();
  const pollMs = live ? undefined : 20000;
  const [fallback, setFallback] = useState(false);
  const read = useMemo<ApiFn>(() => async ({ path, query }) => {
    const cursor = str(query?.cursor ?? query?.before);
    if (!cursor && Number(query?.offset) > 0) {
      if (path !== unreadPath) setFallback(true);
      throw new Error();
    }
    if (path === unreadPath) return api({ method: "GET", path, query: cursor ? { cursor } : {} });
    const body = rowsRequest(JSON.parse(str(query?.spec)), Number(query?.limit), cursor);
    const current = beginQuery(api, path);
    const result = await api({ method: "POST", path: rowsPath, body });
    if (!current()) return result;
    if ([404, 405, 501].includes(result.status) || result.code === "unknown_route" ||
        (result.ok && !Array.isArray(asRecord(result.data).rows))) {
      setFallback(true);
      return result;
    }
    return result.ok ? { ...result, data: issuePage(result.data) } : result;
  }, [api]);
  const unread = usePagedQuery<{ issue_id: string }>(
    read, settings.unreadFilter ? unreadPath : null, { autoExhaust: true, source: api, pollMs }, scopeKey, "items",
  );
  const subscribed = useQuery(api, fallback && usesSubscription(settings.advancedFilter) ? "/api/issues/subscribed" : null,
    { select: data => asList<string>(data, "issue_ids") }, scopeKey);
  const today = localDay();
  const query = tableQuery(scope, settings, catalog.entries, today, unread.items.map(item => item.issue_id));
  const phase = phaseKeys(scope.view, catalog.entries);
  const waiting = (statusesLoading && Boolean(phase)) || (fallback && scope.view === "mine" && catalog.agents.loading) ||
    (fallback && subscribed.loading) || (settings.unreadFilter && unread.loading);
  const failed = settings.unreadFilter && unread.error ? unread : fallback && subscribed.error ? subscribed : null;
  const empty = phase?.length === 0 || (settings.unreadFilter && !unread.items.length);
  const params = fallback ? listQuery(scope, query, user?.id, catalog.agents.hasMore ? undefined : catalog.agents.items)
    : { spec: JSON.stringify(query) };
  const paged = usePagedQuery<Row>(
    fallback ? api : read, waiting || failed || empty ? null : fallback ? "/api/issues" : rowsPath,
    { query: params, pageSize: 50, source: api, pollMs }, scopeKey, "issues",
  );
  const items = useMemo(() => Array.from(new Map(paged.items.map(issue => [issue.id, issue])).values()), [paged.items]);
  const filtered = fallback ? items.filter(listPredicate(scope, settings, query, {
    ...catalog.source, working, subscribed: subscribed.data ?? [], userId: user?.id, today,
  })) : items;
  const result = { ...paged, items: filtered, loaded: paged.items.length, fallback };
  if (waiting || failed || empty) return {
    ...result, items: [], loaded: 0, total: 0, hasMore: false, loading: waiting, error: failed?.error ?? null,
    refresh: failed?.refresh ?? (settings.unreadFilter ? unread.refresh : paged.refresh),
  };
  return result;
}

export type Option = { value: string; label: string; icon?: string; color?: string; archived?: boolean };

const fields: Record<string, string> = {
  status: "IssueDetail.65", priority: "IssueDetail.66", assignee: "IssueDetail.68", creator: "CreateIssue.createdBy",
  project: "CreateIssue.project", projectStatus: "Views.projectStatus", label: "AgentDetail.5", relation: "Views.relation",
  dueDate: "Projects.79", start_date: "Projects.78", due_date: "Projects.79", created_at: "IssueDetail.80",
  updated_at: "AgentDetail.32", last_activity: "Views.activity", position: "Views.position", title: "IssueDetail.110",
  none: "Views.ungrouped", parent: "IssueDetail.53",
};

export function options(labels: Record<string, string>): Option[] {
  return Object.entries(labels).map(([value, key]) => ({ value, label: t(key) }));
}

const builtin = {
  backlog: "unstarted", todo: "unstarted", in_progress: "started", in_review: "started", blocked: "started",
  done: "done", cancelled: "closed",
};
const fallbackStatuses: IssueStatusEntry[] = Object.entries(builtin).map(([key, category]) => ({
  id: key, key, category, name: "", color: "", is_system: true,
}));

export function useCatalog(editing: boolean) {
  const { api, scopeKey, workspaceId, statuses, locale, user } = useWorkbench();
  const projects = usePagedQuery<Project>(api, "/api/projects", { pageSize: 100 }, scopeKey, "projects");
  const agents = usePagedQuery<Agent>(
    api, "/api/agents", { pageSize: 100, query: { include_archived: "true" } }, scopeKey, "agents",
  );
  const squads = usePagedQuery<Squad>(api, "/api/squads", { pageSize: 100 }, scopeKey, "squads");
  const labels = usePagedQuery<Label>(api, editing ? "/api/labels" : null, { pageSize: 100 }, scopeKey, "labels");
  const members = usePagedQuery<Record<string, unknown>>(api, workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { pageSize: 100, autoExhaust: true }, scopeKey, "members");
  const definitions = useQuery(api, "/api/properties", {
    query: { include_usage: false },
    select: data => asList(data, "properties").flatMap(raw => {
      const property = propertySchema.safeParse(raw).data;
      return property && !property.archived && !property.archived_at ? [property] : [];
    }),
  }, scopeKey);
  const catalog = useMemo(() => {
    const entries = statuses.length ? statuses : fallbackStatuses;
    const properties = definitions.data ?? [];
    const actors: Option[] = [];
    let canManage = false;
    for (const member of members.items) {
      const { id, name, role } = memberIdentity(member);
      if (id === user?.id) canManage = canManageIssues(role);
      if (id) actors.push({ value: `member:${id}`, label: name || t("Execution.11"), icon: "User" });
    }
    for (const agent of agents.items) {
      actors.push({ value: `agent:${agent.id}`, label: agent.name, icon: "Bot", archived: Boolean(agent.archived_at) });
    }
    for (const squad of squads.items) {
      actors.push({ value: `squad:${squad.id}`, label: squad.name, icon: "Users", archived: Boolean(squad.archived_at) });
    }
    const choices: Record<string, Option[]> = {
      status: entries.map(status => ({ value: status.key, label: statusLabel(status), color: statusColor(status) })),
      priority: priorities.map(value => ({ value, label: priorityMeta(value).label, icon: priorityMeta(value).icon })),
      assignee: [{ value: "none", label: t("IssueDetail.69") }, ...actors],
      creator: actors,
      project: [{ value: "none", label: t("Views.noProject") }, ...projects.items.map(project => ({
        value: project.id, label: project.title, archived: Boolean(project.archived_at),
      }))],
      projectStatus: options(Object.fromEntries(Object.entries(PROJECT_STATUS_META).map(([key, meta]) => [key, meta.label]))),
      label: labels.items.filter(label => !label.resource_type || label.resource_type === "issue")
        .map(label => ({ value: label.id, label: label.name, color: label.color })),
      relation: options({
        assigned: "Views.assigned", created: "Views.created", my_agents: "Views.owned", subscribed: "Views.subscribed", blocked: "model.35",
      }),
      dueDate: options({
        overdue: "Views.overdue", today: "Views.today", this_week: "Views.week", next_7_days: "Views.nextWeek", none: "Views.noDue",
      }),
    };
    for (const property of properties) {
      const key = `property:${property.id}`;
      if (property.type.includes("select")) {
        choices[key] = (property.config.options ?? []).map(option => ({ value: option.id, label: option.name }));
      } else if (property.type.includes("actor")) {
        choices[key] = actors.filter(actor => actor.value.startsWith("member:"));
      } else if (property.type === "checkbox") {
        choices[key] = options({ true: "Views.yes", false: "Views.no" });
      }
    }
    const lookup = new Map(Object.entries(choices).map(([field, items]) => [field, new Map(items.map(item => [item.value, item.label]))]));
    const byKey = new Map(properties.map(property => [`property:${property.id}`, property]));
    const propertyFor = (field: string) => byKey.get(field);
    const label = (field: string) => propertyFor(field)?.name ?? (Object.hasOwn(fields, field) ? t(fields[field]) : t("Views.unavailable"));
    const valueLabel = (field: string, value: string) => {
      if (value === "__none__") return t("Views.unset");
      const names = lookup.get(field);
      return names ? names.get(value) ?? t("Views.unavailable") : value;
    };
    const propertyText = (issue: Row, property: Property) => propertyValues(issue, property.id)
      .map(value => valueLabel(`property:${property.id}`, value)).join(", ");
    const text = (issue: Row, field: string) => {
      switch (field) {
        case "status": return lookup.get(field)?.get(issue.status) ?? issueStatusLabel(issue, entries);
        case "assignee": return valueLabel(field, actorKey(issue) || "none");
        case "creator": return actorKey(issue, true) ? valueLabel(field, actorKey(issue, true)) : "";
        case "priority": return valueLabel(field, issue.priority);
        case "project": return valueLabel(field, issue.project_id || "none");
        case "label": return issue.labels?.map(label => label.name).join(", ") ?? "";
        case "start_date": case "due_date": case "created_at": case "updated_at": return issue[field]?.slice(0, 10) ?? "";
        default: {
          const property = propertyFor(field);
          return property ? propertyText(issue, property) : "";
        }
      }
    };
    const propertyKeys = properties.map(property => `property:${property.id}`);
    const sortable = propertyKeys.filter(key => ["date", "text", "number", "url", "select"].includes(propertyFor(key)!.type));
    return { entries, properties, choices, propertyFor, label, valueLabel, text, propertyKeys, sortable, canManage };
  }, [statuses, definitions.data, projects.items, agents.items, squads.items, members.items, user?.id, labels.items, locale]);

  const lookups = [projects, agents, squads, ...(editing ? [labels] : [])];
  const failed = [...lookups, members, definitions].find(result => result.error);
  const next = lookups.find(result => result.hasMore);
  return { ...catalog, failed, next, agents, source: { agents: agents.items, projects: projects.items, squads: squads.items } };
}

export type Catalog = ReturnType<typeof useCatalog>;
