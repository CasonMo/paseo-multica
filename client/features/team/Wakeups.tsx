import { Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { asList, usePagedQuery, useQuery } from "../../data/api";
import { Btn, Card, Chips, ErrorNote, Field, LoadingRow, LoadMore, Select, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime, type Agent, type Issue } from "../../data/model";
import { Confirm, jobLabel, useTeamWrite } from "./Controls";
import { Environments } from "./Environments";
import { EVENT_LABELS, wakeupSchedule, type Schedule } from "./logic";
import { localTimezone, timezoneOptions } from "../../data/presets";
import { CronSelect } from "../../ui/CronSelect";

type Tab = "list" | "create" | "environments";
type Rule = {
  id: string; issue_id: string; issue_title: string; issue_identifier: string; issue_closed: boolean;
  agent_name: string; kind: Schedule; mode: "once" | "continuous"; source: string;
  enabled: boolean; can_manage: boolean; paused_reason?: string; revision?: number;
  next_fire_at?: string; cron_expression?: string; timezone?: string; interval_seconds?: number;
  event_types?: string[]; runs_7d: number; active_runs: number;
};
type Detail = { id: string; revision: number; instruction: string; instruction_redacted?: boolean };
type Run = { id: string; status: string; created_at: string };
type IssueRef = Pick<Issue, "id" | "identifier" | "title">;
type SystemRule = { rule: string; enabled: boolean; timing?: string; remaining: number; total: number };

const KINDS: Record<Schedule, string> = {
  at: "TeamOps.after", every: "TeamOps.every", cron: "Automation.67", event: "TeamOps.event",
};

export function IssueOperations({ ui, agents, close }: { ui: Ui; agents: Agent[]; close(): void }) {
  const { api } = useWorkbench();
  const [tab, setTab] = useState<Tab>("list");
  const [issue, setIssue] = useState<IssueRef | null>(null);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const issues = usePagedQuery<Issue>(api, tab === "list" || issue ? null : "/api/issues",
    { query: term ? { q: term } : {}, pageSize: 30 }, term, "issues");
  return (
    <Modal title={t("TeamOps.issueOps")} open onOpenChange={next => !next && close()}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 10 }}>
          <Chips<Tab> ui={ui} value={tab} onChange={setTab} options={[
            { value: "list", label: t("TeamOps.wakeups") },
            { value: "create", label: t("TeamOps.newWakeup") },
            { value: "environments", label: t("TeamOps.environments") },
          ]} />
          {tab === "list" ? (
            <WakeupList ui={ui} showEnvironments={item => { setIssue(item); setTab("environments"); }} />
          ) : issue ? (
            <>
              <Btn ui={ui} icon="ChevronDown" label={issue.identifier + " · " + issue.title} onPress={() => setIssue(null)} />
              {tab === "create" ?
                <NewWakeup ui={ui} issue={issue} agents={agents} done={() => setTab("list")} /> :
                <Environments key={issue.id} ui={ui} issueId={issue.id} />}
            </>
          ) : (
            <>
              <Field ui={ui} label={t("TeamOps.selectIssue")} value={search} onChangeText={setSearch} maxLength={80} />
              <Btn ui={ui} label={t("Nav.11")} icon="Search" onPress={() => setTerm(search.trim())} />
              {issues.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={issues.refresh} /> : null}
              {issues.loading ? <LoadingRow ui={ui} /> : !issues.items.length ? <Text style={ui.s.muted}>{t("Issues.24")}</Text> : null}
              {issues.items.map(item => (
                <Btn key={item.id} ui={ui} label={item.identifier + " · " + item.title} onPress={() => setIssue(item)} />
              ))}
              <LoadMore ui={ui} loaded={issues.items.length} total={issues.total} hasMore={issues.hasMore}
                loading={issues.loading} loadingMore={issues.loadingMore} onLoadMore={issues.loadMore} />
            </>
          )}
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

function NewWakeup({ ui, issue, agents, done }: { ui: Ui; issue: IssueRef; agents: Agent[]; done(): void }) {
  const { toast } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const [agentId, setAgentId] = useState("");
  const [instruction, setInstruction] = useState("");
  const [kind, setKind] = useState<Schedule>("at");
  const [minutes, setMinutes] = useState("30");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [timezone, setTimezone] = useState(() => localTimezone());
  const [event, setEvent] = useState("comment.created");
  const [maximum, setMaximum] = useState("5");
  const recurring = kind === "every" || kind === "cron";
  const schedule = wakeupSchedule(kind, kind === "event" ? event : kind === "cron" ? cron : minutes, timezone.trim());
  const active = agents.filter(agent => !agent.archived_at);
  const selected = active.find(agent => agent.id === agentId);
  const valid = schedule && instruction.trim() && selected && (!recurring || /^(?:[1-9]\d{0,2}|1000)$/.test(maximum));
  return (
    <>
      <Select ui={ui} value={agentId || null} onChange={setAgentId} placeholder={t("Chat.26")}
        options={active.map(agent => ({ value: agent.id, label: agent.name }))} />
      <Chips<Schedule> ui={ui} value={kind} onChange={setKind}
        options={(Object.keys(KINDS) as Schedule[]).map(value => ({ value, label: t(KINDS[value]) }))} />
      {kind === "event" ? (
        <Select ui={ui} value={event} onChange={setEvent}
          options={Object.entries(EVENT_LABELS).map(([value, label]) => ({ value, label: t(label) }))} />
      ) : kind === "cron" ? (
        <>
          <CronSelect ui={ui} label={t("Automation.67")} value={cron} onChange={setCron} />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.69")}</Text>
            <Select ui={ui} value={timezone} onChange={setTimezone}
              options={timezoneOptions(timezone).map(zone => ({ value: zone, label: zone }))} />
          </View>
        </>
      ) : <Field ui={ui} label={t("TeamOps.minutes")} value={minutes} onChangeText={setMinutes} maxLength={6} />}
      {recurring ? <Field ui={ui} label={t("TeamOps.maxFires")} value={maximum} onChangeText={setMaximum} maxLength={4} /> : null}
      <Field ui={ui} label={t("AgentDetail.31")} value={instruction} onChangeText={setInstruction} multiline maxLength={3000} />
      <Confirm ui={ui} label={t("TeamOps.newWakeup")} disabled={!valid} busy={busy} tone="primary"
        message={t("TeamOps.createWakeupConfirm", { a: selected?.name ?? "", b: issue.identifier })}
        onPress={() => write({ method: "POST", path: `/api/issues/${issue.id}/wakeups`, body: {
          ...schedule, instruction: instruction.trim(), agent_id: agentId, max_fires: recurring ? Number(maximum) : undefined,
        } }, () => { toast.show(t("TeamOps.saved"), { variant: "success" }); done(); })} />
    </>
  );
}

function WakeupList({ ui, showEnvironments }: { ui: Ui; showEnvironments(issue: IssueRef): void }) {
  const { api, navigate } = useWorkbench();
  const [scope, setScope] = useState("all");
  const [open, setOpen] = useState("");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const query = usePagedQuery<Rule>(api, "/api/issue-wakeups", { pageSize: 20, query: { scope, search: term } }, scope, "items");
  const refresh = () => { setOpen(""); query.refresh(); };
  return (
    <>
      <Chips ui={ui} value={scope} onChange={setScope} options={[
        { value: "all", label: t("ApiExplorer.4") }, { value: "active", label: t("Nav.22") },
        { value: "paused", label: t("Nav.43") }, { value: "disabled", label: t("AgentDetail.48") },
        { value: "ended", label: t("TeamOps.ended") },
      ]} />
      <Field ui={ui} value={search} onChangeText={setSearch} maxLength={64} placeholder={t("Nav.11")} />
      <View style={[ui.s.row, { gap: 8 }]}>
        <Btn ui={ui} label={t("Nav.11")} icon="Search" onPress={() => setTerm(search.trim())} />
        <Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" busy={query.loading} onPress={refresh} />
      </View>
      {query.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={refresh} /> : null}
      {!query.error && !query.loading && !query.items.length ? <Text style={ui.s.muted}>{t("TeamOps.noWakeups")}</Text> : null}
      {query.items.map(row => {
        const issue = { id: row.issue_id, identifier: row.issue_identifier, title: row.issue_title };
        const expanded = open === row.id;
        return (
          <Card ui={ui} key={row.id} style={{ gap: 6 }}>
            <Text style={ui.s.label}>{row.issue_identifier} · {row.issue_title}</Text>
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              <Tag ui={ui} label={row.enabled ? t("AgentDetail.47") : row.paused_reason ? t("Nav.43") : t("AgentDetail.48")} />
              <Text style={ui.s.body}>{row.agent_name}</Text>
              <Text style={ui.s.tiny}>{row.source === "system" ? t("TeamOps.childDone") : t(KINDS[row.kind] ?? "AgentDetail.57")}</Text>
            </View>
            <Text style={ui.s.tiny}>{t("TeamOps.runsWeek", { a: row.runs_7d, b: row.active_runs })}</Text>
            {row.next_fire_at ? <Text style={ui.s.tiny}>{t("Automation.94", { a: fmtDateTime(row.next_fire_at) })}</Text> : null}
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              <Btn ui={ui} label={t("IssueDetail.78")} onPress={() => setOpen(expanded ? "" : row.id)} />
              <Btn ui={ui} label={t("TeamOps.openIssue")} onPress={() => navigate("issue", { id: issue.id })} />
              <Btn ui={ui} label={t("TeamOps.environments")} onPress={() => showEnvironments(issue)} />
            </View>
            {expanded ? row.source === "system" ? (
              <ChildRule ui={ui} row={row} done={refresh} />
            ) : <RuleDetail ui={ui} row={row} done={refresh} /> : null}
          </Card>
        );
      })}
      <LoadMore ui={ui} loaded={query.items.length} total={query.total} hasMore={query.hasMore}
        loading={query.loading} loadingMore={query.loadingMore} onLoadMore={query.loadMore} />
    </>
  );
}

type RuleProps = { ui: Ui; row: Rule; done(): void };

function ChildRule({ ui, row, done }: RuleProps) {
  const { api } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const path = `/api/issues/${row.issue_id}/system-wakeups`;
  const query = useQuery(api, path, { select: data => asList<SystemRule>(data).find(item => item.rule === "child_done") });
  if (query.loading) return <LoadingRow ui={ui} />;
  const rule = query.data;
  if (!rule || query.error) return <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={query.refresh} />;
  return (
    <>
      <Text style={ui.s.tiny}>{t("TeamOps.childProgress", { a: rule.remaining, b: rule.total })}</Text>
      {row.can_manage === true && !row.issue_closed ? (
        <Confirm ui={ui} label={rule.enabled ? t("TeamOps.disable") : t("TeamOps.enable")} busy={busy}
          message={t("TeamOps.systemConfirm", { a: row.issue_identifier })}
          onPress={() => write({ method: "PUT", path: path + "/child_done", body: { enabled: !rule.enabled } }, done)} />
      ) : null}
    </>
  );
}

function RuleDetail({ ui, row, done }: RuleProps) {
  const { api } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const path = `/api/issues/${row.issue_id}/wakeups`;
  const itemPath = path + "/" + row.id;
  const detail = useQuery(api, path, { select: data => asList<Detail>(data).find(rule => rule.id === row.id) });
  const runs = useQuery(api, itemPath + "/runs", { select: data => asList<Run>(data, "runs") });
  const [draft, setDraft] = useState<Detail | null>(null);
  const [minutes, setMinutes] = useState("30");
  const rule = detail.data;
  if (detail.loading && !rule) return <LoadingRow ui={ui} />;
  if (!rule || detail.error) return <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={detail.refresh} />;
  const editable = row.can_manage === true && !row.issue_closed;
  const delay = wakeupSchedule("at", minutes, "");
  const revision = rule.revision;
  return (
    <>
      {row.cron_expression ? <Text style={ui.s.mono}>{row.cron_expression} · {row.timezone}</Text> : null}
      {row.interval_seconds ? <Text style={ui.s.tiny}>{t("TeamOps.interval", { a: row.interval_seconds })}</Text> : null}
      {row.event_types?.length ? <Text style={ui.s.tiny}>{row.event_types.map(event =>
        EVENT_LABELS[event] ? t(EVENT_LABELS[event]) : event).join(", ")}</Text> : null}
      {draft && editable && !rule.instruction_redacted ? (
        <>
          <Field ui={ui} label={t("AgentDetail.31")} value={draft.instruction} multiline
            onChangeText={instruction => setDraft({ ...draft, instruction })} />
          <View style={[ui.s.row, { gap: 6 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setDraft(null)} />
            <Confirm ui={ui} label={t("AgentDetail.72")} busy={busy} disabled={!draft.instruction.trim() || revision !== draft.revision}
              message={t("TeamOps.instructionConfirm", { a: row.issue_identifier })}
              onPress={() => write({ method: "PATCH", path: itemPath + "/instruction", body: {
                revision: draft.revision, instruction: draft.instruction.trim(), expected_instruction: rule.instruction,
              } }, done)} />
          </View>
        </>
      ) : (
        <>
          <Text style={ui.s.body}>{rule.instruction}</Text>
          {editable && !row.enabled && row.kind === "at" ?
            <Field ui={ui} label={t("TeamOps.minutes")} value={minutes} onChangeText={setMinutes} maxLength={6} /> : null}
          {editable ? (
            <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
              {rule.instruction_redacted ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                <Btn ui={ui} label={t("AgentDetail.33")} disabled={busy || !revision} onPress={() => setDraft(rule)} />}
              {row.enabled ? (
                <>
                  <Confirm ui={ui} label={t("Automation.42")} busy={busy} message={t("TeamOps.wakeNow", { a: row.agent_name, b: row.issue_identifier })}
                    onPress={() => write({ method: "POST", path: itemPath + "/trigger" }, done)} />
                  <Confirm ui={ui} label={t("TeamOps.disable")} busy={busy} message={t("TeamOps.disableConfirm", { a: row.issue_identifier })}
                    onPress={() => write({ method: "POST", path: itemPath + "/disable" }, done)} />
                </>
              ) : (
                <Confirm ui={ui} label={t("TeamOps.enable")} busy={busy}
                  disabled={!revision || row.active_runs > 0 || (row.kind === "at" && !delay)}
                  message={t("TeamOps.enableConfirm", { a: row.issue_identifier })}
                  onPress={() => write({ method: "POST", path: itemPath + "/enable", body: {
                    revision, rearm: row.mode === "once",
                    at: row.kind === "at" ? new Date(Date.now() + Number(minutes) * 60000).toISOString() : undefined,
                  } }, done)} />
              )}
              <Confirm ui={ui} label={t("SquadDetail.21")} tone="danger" busy={busy}
                message={t("TeamOps.deleteWakeup", { a: row.issue_identifier })}
                onPress={() => write({ method: "DELETE", path: itemPath }, done)} />
            </View>
          ) : <Tag ui={ui} label={t("TeamOps.readOnly")} />}
        </>
      )}
      <Text style={ui.s.label}>{t("Execution.31")}</Text>
      {runs.loading ? <LoadingRow ui={ui} /> : runs.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={runs.refresh} /> :
        runs.data?.length ? runs.data.map(run => <Text key={run.id} style={ui.s.tiny}>{fmtDateTime(run.created_at)} · {jobLabel(run.status)}</Text>) :
          <Text style={ui.s.tiny}>{t("Automation.131")}</Text>}
    </>
  );
}
