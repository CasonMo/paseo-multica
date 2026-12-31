import { Markdown } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { asList, usePagedQuery, useQuery, type PagedResult, type QueryResult } from "../../data/api";
import { Avatar, Bars, Btn, Card, Chips, Divider, Empty, ErrorNote, IconBtn, KV, LoadMore, LoadingRow,
  Tag, nearBottom, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { ActivityList, type TimelineEntry } from "../issues/Execution";
import { t } from "../../i18n/i18n";
import { fmtDateTime, priorityMeta, projectStatusMeta, type Agent, type Issue, type Label, type Squad } from "../../data/model";
import { IssueRow } from "../../ui/parts";
import { projectCounts, type Member, type ProjectDetails, type ProjectProgress } from "./project";
import { ProjectMembers, ProjectWorkflow, Subscription } from "./ProjectAccess";
import { ProjectChat } from "./ProjectChat";
import { ProjectResources } from "./ProjectResources";
import { useAction } from "./useAction";

interface Directory {
  members: Member[];
  agents: Agent[];
}

export function projectLead(project: ProjectDetails, members: Member[], agents: Agent[]) {
  if (!project.lead_id) return null;
  const lead = project.lead_type === "agent"
    ? agents.find(agent => agent.id === project.lead_id)
    : members.find(member => member.user_id === project.lead_id || member.id === project.lead_id);
  return lead ? { name: lead.name, avatarUrl: lead.avatar_url ?? null } : null;
}

type Counts = Pick<ProjectProgress, "scope" | "completed">;

export function Progress({ ui, scope, completed }: Counts & { ui: Ui }) {
  const percent = scope > 0 ? Math.max(0, Math.min(100, Math.floor(completed * 100 / scope))) : 0;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t("Projects.progress")}
      accessibilityValue={{ min: 0, now: percent, max: 100 }}
      style={{ height: 6, borderRadius: 3, backgroundColor: ui.c.surface2, overflow: "hidden" }}>
      <View style={{ width: `${percent}%`, height: "100%", backgroundColor: percent === 100 ? ui.c.success : ui.c.accent }} />
    </View>
  );
}

const tabs = [
  ["overview", "AgentDetail.1"], ["issues", "Projects.52"], ["progress", "Projects.progress"],
  ["activity", "Execution.18"], ["members", "Projects.members"], ["resources", "Projects.resources"],
  ["workflow", "Nav.7"], ["chat", "Projects.chat"],
] as const;

export function ProjectDetail({ ui, query, members, agents, onEdit }: Directory & {
  ui: Ui;
  query: QueryResult<ProjectDetails | null>;
  onEdit(project: ProjectDetails): void;
}) {
  const { api, compact, navigate, params, scopeKey } = useWorkbench();
  const [tab, setTab] = useState<typeof tabs[number][0]>(params.tab === "chat" ? "chat" : "overview");
  const project = query.data;
  const path = project ? `/api/projects/${project.id}` : "";
  const error = query.error ?? (!project && query.lastUpdated ? t("Projects.invalidTarget") : null);
  const issues = usePagedQuery<Issue>(api, project && tab === "issues" ? "/api/issues" : null, {
    query: { project_id: project?.id, sort: "updated_at", direction: "desc" }, pageSize: 20,
  }, scopeKey, "issues");
  const { run, dialog, busy } = useAction(ui);
  const back = () => navigate("projects");
  const lead = project && projectLead(project, members, agents);
  const counts = project && projectCounts(project);
  const row = [ui.s.row, ui.s.gap8, { flexWrap: "wrap" as const }];
  return (
    <View style={[ui.s.grow, ui.s.gap12, { padding: compact ? 12 : 18 }]}>
      <View style={[ui.s.row, ui.s.gap6]}>
        <IconBtn ui={ui} icon="ChevronLeft" label={t("IssueDetail.30")} onPress={back} />
        <Text style={[ui.s.title, ui.s.grow]} numberOfLines={2}>{project?.title ?? t("Projects.37")}</Text>
        <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} onPress={query.refresh} busy={query.refreshing} />
        {project ? <IconBtn ui={ui} icon="Pencil" label={t("Projects.39")} onPress={() => onEdit(project)} /> : null}
      </View>
      {error ? <ErrorNote ui={ui} message={error} onRetry={query.refresh} /> : null}
      {query.loading && !project ? <LoadingRow ui={ui} /> : null}
      {project && counts ? (
        <ScrollView key={tab} contentContainerStyle={{ gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled"
          onScroll={event => { if (tab === "issues" && nearBottom(event, 120)) issues.loadMore(); }} scrollEventThrottle={200}>
          <Chips<typeof tabs[number][0]> ui={ui} options={tabs.map(([value, label]) => ({ value, label: t(label) }))} value={tab} onChange={setTab} />
          {tab === "overview" ? (
            <>
              <View style={row}>
                <Tag ui={ui} {...projectStatusMeta(project.status)} />
                {project.archived_at ? <Tag ui={ui} label={t("AgentDetail.28")} tone="danger" /> : null}
                {project.priority && project.priority !== "none" ? <Tag ui={ui} {...priorityMeta(project.priority)} /> : null}
                <Tag ui={ui} label={project.visibility === "private" ? t("RuntimeDetail.5") : t("Nav.47")} />
                <Subscription ui={ui} path={path} />
              </View>
              <Card ui={ui} style={ui.s.gap8}>
                <View style={row}>
                  <Text style={[ui.s.h2, ui.s.grow]}>{t("Projects.completion", { a: counts.completed, b: counts.scope })}</Text>
                  <Btn ui={ui} label={t("Projects.progress")} icon="ChartColumn" onPress={() => setTab("progress")} />
                </View>
                <Progress ui={ui} {...counts} />
                <KV ui={ui} k={t("model.8")} v={lead ? (
                  <View style={row}>
                    <Avatar ui={ui} name={lead.name} url={lead.avatarUrl} size={22} />
                    <Text style={ui.s.body}>{lead.name}</Text>
                  </View>
                ) : project.lead_id ? t("AgentDetail.57") : t("Projects.64")} />
                {project.start_date ? <KV ui={ui} k={t("Projects.78")} v={project.start_date} /> : null}
                {project.due_date ? <KV ui={ui} k={t("Projects.79")} v={project.due_date} /> : null}
                <KV ui={ui} k={t("Projects.48")} v={fmtDateTime(project.updated_at)} />
                <KV ui={ui} k={t("Execution.18")} v={fmtDateTime(project.last_activity_at ?? project.updated_at)} />
                <View style={row}>
                  <Btn ui={ui} label={t("Projects.issueCount", { a: project.issue_count ?? 0 })} icon="ListTodo" onPress={() => setTab("issues")} />
                  <Btn ui={ui} label={t("Projects.resourceCount", { a: project.resource_count ?? 0 })} icon="Folder" onPress={() => setTab("resources")} />
                  <Btn ui={ui} label={t("Projects.chat")} icon="MessagesSquare" onPress={() => setTab("chat")} />
                </View>
              </Card>
              {project.description ? <Card ui={ui}><Markdown>{project.description}</Markdown></Card>
                : <Text style={ui.s.muted}>{t("Projects.50")}</Text>}
              <View style={row}>
                {project.archived_at ? (
                  <Btn ui={ui} icon="ArchiveRestore" label={t("AgentDetail.34")} disabled={busy} onPress={() => run({
                    request: { method: "POST", path: `${path}/restore` }, success: t("Projects.21"), done: back,
                  })} />
                ) : (
                  <Btn ui={ui} icon="Archive" label={t("Projects.41")} disabled={busy} onPress={() => run({
                    request: { method: "POST", path: `${path}/archive` }, success: t("Projects.19"), done: back,
                    confirm: { label: t("Projects.41"), message: t("Projects.archiveConfirm", { a: project.title }) },
                  })} />
                )}
                <Btn ui={ui} icon="Trash2" tone="danger" label={t("Projects.42")} disabled={busy} onPress={() => run({
                  request: { method: "DELETE", path }, success: t("Projects.23"), done: back,
                  confirm: { label: t("Projects.42"), message: t("Projects.deleteConfirm", { a: project.title }) },
                })} />
              </View>
            </>
          ) : tab === "issues" ? <LinkedIssues ui={ui} projectId={project.id} query={issues} />
            : tab === "progress" ? <Delivery ui={ui} path={path} members={members} agents={agents} />
            : tab === "activity" ? <Activity ui={ui} path={path} members={members} agents={agents} />
            : tab === "members" ? <ProjectMembers ui={ui} project={project} members={members} />
            : tab === "resources" ? <ProjectResources ui={ui} path={path} />
            : tab === "workflow" ? <ProjectWorkflow key={project.workflow_id} ui={ui} project={project} />
            : <ProjectChat key={`${project.chat_session_id}:${project.lead_agent_id}`} ui={ui} project={project} agents={agents} />}
        </ScrollView>
      ) : null}
      {project ? dialog : null}
    </View>
  );
}

function LinkedIssues({ ui, projectId, query }: { ui: Ui; projectId: string; query: PagedResult<Issue> }) {
  const { statuses, navigate } = useWorkbench();
  return (
    <>
      <Card ui={ui} padded={false}>
        {query.loading ? <LoadingRow ui={ui} /> : null}
        {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />
          : !query.loading && !query.items.length ? <Empty ui={ui} icon="ListTodo" title={t("Projects.53")} description={t("Projects.54")} /> : null}
        {query.items.map((issue, index) => (
          <View key={issue.id}>
            {index > 0 ? <Divider ui={ui} style={{ marginHorizontal: 12 }} /> : null}
            <IssueRow ui={ui} issue={issue} statuses={statuses} onPress={() => navigate("issue", { id: issue.id })} />
          </View>
        ))}
      </Card>
      <LoadMore ui={ui} {...query} loaded={query.items.length} onLoadMore={query.loadMore} />
      <Btn ui={ui} label={t("Projects.55")} icon="ArrowRight" onPress={() => navigate("issues", { project: projectId })} />
    </>
  );
}

type ReportProps = Directory & { ui: Ui; path: string };
type ActivityEntry = Omit<TimelineEntry, "type"> & { issue_id: string; issue_title: string; issue_identifier: string };

function Activity({ ui, path, members, agents }: ReportProps) {
  const { api, statuses, navigate, scopeKey } = useWorkbench();
  const query = usePagedQuery<ActivityEntry>(api, `${path}/activity`, { pageSize: 30 }, scopeKey, "entries");
  return (
    <Card ui={ui} style={ui.s.gap8}>
      {query.loading ? <LoadingRow ui={ui} /> : null}
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />
        : !query.loading && !query.items.length ? <Text style={ui.s.muted}>{t("RuntimeDetail.16")}</Text> : null}
      {query.items.map(entry => (
        <Pressable accessibilityRole="button" key={entry.id} onPress={() => navigate("issue", { id: entry.issue_id })}
          style={({ pressed }) => pressed && ui.s.pressed}>
          <Text style={ui.s.h3} numberOfLines={2}>{entry.issue_identifier} · {entry.issue_title}</Text>
          <ActivityList ui={ui} statuses={statuses} agents={agents} runs={[]} entries={[{
            ...entry, type: "activity", actor_name: members.find(member => member.user_id === entry.actor_id)?.name,
          }]} />
        </Pressable>
      ))}
      {query.hasMore ? <Btn ui={ui} label={t("bits.3")} busy={query.loadingMore} onPress={query.loadMore} /> : null}
    </Card>
  );
}

interface Report {
  progress: ProjectProgress;
  history: (Counts & { date: string })[];
  forecast?: { completion_date: string; weekly_velocity: number } | null;
  by_assignee: (Counts & { assignee_type?: string; assignee_id?: string })[];
  by_label: (Counts & { label_id?: string })[];
}

function Delivery({ ui, path, members, agents }: ReportProps) {
  const { api, scopeKey } = useWorkbench();
  const query = useQuery<Report>(api, `${path}/progress`, {}, scopeKey);
  const report = query.data;
  const labels = useQuery(api, report?.by_label?.some(item => item.label_id) ? "/api/labels" : null,
    { query: { resource_type: "issue" }, select: data => asList<Label>(data, "labels") }, scopeKey);
  const squads = useQuery(api, report?.by_assignee?.some(item => item.assignee_type === "squad") ? "/api/squads" : null,
    { select: data => asList<Squad>(data, "squads") }, scopeKey);
  if (query.error) return <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />;
  if (!report?.progress) return query.loading ? <LoadingRow ui={ui} /> : <Text style={ui.s.muted}>{t("RuntimeDetail.16")}</Text>;
  const { progress, forecast } = report;
  const history = report.history ?? [];
  const breakdown = (name: string, counts: Counts, key: string) => (
    <View key={key} style={ui.s.gap6}>
      <View style={[ui.s.row, ui.s.gap8]}>
        <Text style={[ui.s.body, ui.s.grow]} numberOfLines={1}>{name}</Text>
        <Text style={ui.s.tiny}>{t("Projects.completion", { a: counts.completed, b: counts.scope })}</Text>
      </View>
      <Progress ui={ui} {...counts} />
    </View>
  );
  return (
    <>
      <Card ui={ui} style={ui.s.gap8}>
        {breakdown(t("Projects.percent", { a: progress.percent }), progress, "total")}
        <Text style={ui.s.muted}>{t("Projects.breakdown", { a: progress.unstarted, b: progress.started, c: progress.cancelled })}</Text>
        {forecast ? <Text style={ui.s.body}>{t("Projects.forecast", { a: forecast.completion_date, b: forecast.weekly_velocity.toFixed(1) })}</Text> : null}
        {history.length > 0 ? (
          <>
            <Text style={ui.s.label}>{t("Projects.trend", { a: history[0].date, b: history[history.length - 1].date })}</Text>
            <Bars ui={ui} points={history.map(point => ({ label: point.date, value: point.completed }))} />
          </>
        ) : null}
      </Card>
      {report.by_assignee?.length ? (
        <Card ui={ui} style={ui.s.gap12}>
          <Text style={ui.s.h2}>{t("Projects.byOwner")}</Text>
          {squads.error ? <ErrorNote ui={ui} message={squads.error} onRetry={squads.refresh} /> : null}
          {report.by_assignee.map(item => {
            const name = item.assignee_type === "agent" ? agents.find(agent => agent.id === item.assignee_id)?.name
              : item.assignee_type === "squad" ? squads.data?.find(squad => squad.id === item.assignee_id)?.name
              : members.find(member => member.user_id === item.assignee_id)?.name;
            return breakdown(item.assignee_id ? name || t("AgentDetail.57") : t("model.7"), item, `${item.assignee_type}:${item.assignee_id}`);
          })}
        </Card>
      ) : null}
      {report.by_label?.length ? (
        <Card ui={ui} style={ui.s.gap12}>
          <Text style={ui.s.h2}>{t("AgentDetail.5")}</Text>
          {labels.error ? <ErrorNote ui={ui} message={labels.error} onRetry={labels.refresh} /> : null}
          {report.by_label.map(item => breakdown(item.label_id
            ? labels.data?.find(label => label.id === item.label_id)?.name ?? t("AgentDetail.57")
            : t("Projects.noLabel"), item, item.label_id ?? "none"))}
        </Card>
      ) : null}
    </>
  );
}
