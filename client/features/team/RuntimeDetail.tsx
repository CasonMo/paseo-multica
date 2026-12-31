import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { asList, asRecord, num, str, useQuery } from "../../data/api";
import { Bars, Btn, Divider, ErrorNote, Field, LoadingRow, Select, Stat, Tag, useUi, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { fmtDateTime, relTime, runtimeName, type Agent, type AgentRuntime } from "../../data/model";
import { Confirm, jobLabel, useJob, useMembers, useTeamWrite } from "./Controls";
import { concurrency, redacted, runtimeSkillChange, validUpdateVersion, type AgentInfo } from "./logic";
import { CONCURRENCY_OPTIONS } from "../../data/presets";

interface ActivityPoint {
  hour: number;
  count: number;
}

interface UsageRow {
  runtime_id?: string;
  date?: string;
  provider?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  cost_usd_ticks?: number;
}

interface AgentUsageRow extends UsageRow {
  agent_id?: string;
  task_count?: number;
}

function compact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

export function RuntimeDetailModal({
  runtime,
  agents,
  onClose,
}: {
  runtime: AgentRuntime | null;
  agents: Agent[];
  onClose(): void;
}) {
  const ctx = useWorkbench();
  const ui = useUi(ctx.theme, ctx.compact);
  const api = ctx.api;
  const key = runtime?.id ?? "";

  const activity = useQuery(
    api,
    runtime ? `/api/runtimes/${runtime.id}/activity` : null,
    { select: (data) => asList<ActivityPoint>(data) },
    key,
  );
  const usage = useQuery(
    api,
    runtime ? `/api/runtimes/${runtime.id}/usage` : null,
    { select: (data) => asList<UsageRow>(data) },
    key,
  );
  const byAgent = useQuery(
    api,
    runtime ? `/api/runtimes/${runtime.id}/usage/by-agent` : null,
    { select: (data) => asList<AgentUsageRow>(data) },
    key,
  );
  const rateLimits = useQuery(
    api,
    runtime ? `/api/runtimes/${runtime.id}/rate-limits` : null,
    { select: (data) => asRecord(asRecord(data).rate_limits) },
    key,
  );

  const points = activity.data ?? [];
  const usageRows = usage.data ?? [];
  const agentRows = byAgent.data ?? [];
  const limits = rateLimits.data ?? {};
  const directory = useMembers(Boolean(runtime));
  const online = runtime?.status === "online";

  const sum = (rows: UsageRow[], field: keyof UsageRow) =>
    rows.reduce((total, row) => total + num(row[field]), 0);
  const tasks = points.reduce((total, point) => total + num(point.count), 0);
  const byHour = new Map(points.map((point) => [num(point.hour), num(point.count)]));
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ label: String(hour), value: byHour.get(hour) ?? 0 }));

  const agentName = (id: string) => agents.find((item) => item.id === id)?.name ?? id.slice(0, 8);

  const refreshAll = () => {
    activity.refresh();
    usage.refresh();
    byAgent.refresh();
    rateLimits.refresh();
  };

  return (
    <Modal
      title={runtime ? runtime.custom_name || runtime.name : t("AgentDetail.16")}
      icon={<Icon name="Server" size={16} color={ui.c.muted} />}
      open={Boolean(runtime)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Modal.Content>
        {!runtime ? null : (
          <View style={{ gap: 12 }}>
            <View style={[ui.s.rowTop, { gap: 10 }]}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: online ? `${ui.c.success}20` : ui.c.surface2,
                }}
              >
                <Icon name="Server" size={18} color={online ? ui.c.success : ui.c.muted} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: ui.c.fg, fontSize: 16, fontWeight: "700" }}>{runtime.custom_name || runtime.name}</Text>
                <Text style={ui.s.tiny}>
                  {runtime.provider || t("AgentDetail.57")} · {runtime.device_info || t("RuntimeDetail.2")}
                </Text>
                <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                  <Tag ui={ui} label={online ? t("RuntimeDetail.3") : t("RuntimeDetail.4")} tone={online ? "success" : "muted"} />
                  <Tag ui={ui} label={runtime.visibility === "private" ? t("RuntimeDetail.5") : t("Nav.47")} tone="muted" />
                  <Tag ui={ui} label={online ? t("RuntimeDetail.7") : t("RuntimeDetail.8", { a: relTime(runtime.last_seen_at) })} tone="muted" icon="Clock" />
                </View>
              </View>
            </View>

            <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
              <Stat ui={ui} label={t("RuntimeDetail.9")} value={tasks} icon="Activity" />
              <Stat ui={ui} label={t("RuntimeDetail.10")} value={compact(sum(usageRows, "input_tokens"))} icon="ArrowDown" />
              <Stat ui={ui} label={t("RuntimeDetail.11")} value={compact(sum(usageRows, "output_tokens"))} icon="ArrowUp" />
              <Stat ui={ui} label={t("RuntimeDetail.12")} value={compact(sum(usageRows, "cache_read_tokens"))} icon="Database" />
            </View>

            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
              {directory.error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={directory.refresh} /> : null}
              <RuntimeControls ui={ui} runtime={runtime} editable={directory.canManage(runtime.owner_id)} />
              <Divider ui={ui} />
              <Text style={ui.s.label}>{t("RuntimeDetail.29")}</Text>
              {rateLimits.loading && !rateLimits.data ? <LoadingRow ui={ui} /> :
                rateLimits.error && rateLimits.status !== 404 ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={rateLimits.refresh} /> :
                  <Quota ui={ui} limits={limits} />}
              <Divider ui={ui} />
              {activity.error ? <ErrorNote ui={ui} message={activity.error} onRetry={activity.refresh} /> : null}
              <View style={{ gap: 8 }}>
                <View style={[ui.s.row, { justifyContent: "space-between" }]}>
                  <Text style={ui.s.label}>{t("RuntimeDetail.13")}</Text>
                  <Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={refreshAll} />
                </View>
                {activity.loading && !activity.data ? (
                  <LoadingRow ui={ui} label={t("RuntimeDetail.15")} />
                ) : tasks === 0 ? (
                  <Text style={ui.s.muted}>{t("RuntimeDetail.16")}</Text>
                ) : (
                  <Bars ui={ui} points={hourly} height={56} />
                )}
              </View>

              <Divider ui={ui} />

              <View style={{ gap: 6 }}>
                <Text style={ui.s.label}>{t("RuntimeDetail.17")}</Text>
                {usage.loading && !usage.data ? (
                  <LoadingRow ui={ui} label={t("RuntimeDetail.18")} />
                ) : usageRows.length === 0 ? (
                  <Text style={ui.s.muted}>{t("RuntimeDetail.19")}</Text>
                ) : (
                  usageRows.map((row, index) => (
                    <View
                      key={`${str(row.date)}-${str(row.model)}-${index}`}
                      style={{ gap: 3, padding: 9, borderRadius: 9, borderWidth: 1, borderColor: ui.c.border, backgroundColor: ui.c.surface0 }}
                    >
                      <View style={[ui.s.row, { gap: 6 }]}>
                        <Text style={[ui.s.body, { fontWeight: "600" }]}>{str(row.date) || "—"}</Text>
                        <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>{str(row.model) || t("RuntimeDetail.20")}</Text>
                      </View>
                      <Text style={ui.s.tiny}>
                        {t("RuntimeDetail.21")} {compact(num(row.input_tokens))} {t("RuntimeDetail.22")} {compact(num(row.output_tokens))} {t("RuntimeDetail.23")}{" "}
                        {compact(num(row.cache_read_tokens))}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <View style={{ gap: 6 }}>
                <Text style={ui.s.label}>{t("RuntimeDetail.24")}</Text>
                {byAgent.error ? <ErrorNote ui={ui} message={byAgent.error} onRetry={byAgent.refresh} /> : null}
                {byAgent.loading && !byAgent.data ? (
                  <LoadingRow ui={ui} label={t("RuntimeDetail.25")} />
                ) : agentRows.length === 0 ? (
                  <Text style={ui.s.muted}>{t("RuntimeDetail.26")}</Text>
                ) : (
                  agentRows.map((row, index) => (
                    <View key={`${str(row.agent_id)}-${index}`} style={[ui.s.row, { gap: 8, paddingVertical: 4 }]}>
                      <Icon name="Bot" size={14} color={ui.c.muted} />
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={[ui.s.body, { fontWeight: "600" }]}>{agentName(str(row.agent_id))}</Text>
                        <Text style={ui.s.tiny}>
                          {num(row.task_count)} {t("RuntimeDetail.27")} {compact(num(row.input_tokens))} {t("RuntimeDetail.22")}{" "}
                          {compact(num(row.output_tokens))}
                        </Text>
                      </View>
                      <Text style={[ui.s.tiny, { fontFamily: "Menlo" }]}>{compact(num(row.cache_read_tokens))}</Text>
                    </View>
                  ))
                )}
              </View>

            </ScrollView>
          </View>
        )}
      </Modal.Content>
    </Modal>
  );
}

const QUOTA_LABELS: Record<string, string> = {
  session: "TeamOps.session", weekly: "TeamOps.week", monthly: "TeamOps.month",
  weekly_opus: "TeamOps.weekOpus", weekly_sonnet: "TeamOps.weekSonnet",
  allowed: "TeamOps.allowed", warning: "TeamOps.warning", rejected: "TeamOps.exhausted",
};

function Quota({ ui, limits }: { ui: Ui; limits: Record<string, unknown> }) {
  const windows = asList(limits.windows);
  const credits = asRecord(limits.credits);
  if (!Object.keys(limits).length) return <Text style={ui.s.muted}>{t("RuntimeDetail.30")}</Text>;
  return (
    <View style={{ gap: 8 }}>
      <View style={[ui.s.row, { flexWrap: "wrap", gap: 8 }]}>
        {limits.plan_type ? <Tag ui={ui} label={str(limits.plan_type)} /> : null}
        {limits.status ? <Tag ui={ui} label={t(QUOTA_LABELS[str(limits.status)] ?? "AgentDetail.57")} /> : null}
        {credits.has_credits ? <Text style={ui.s.tiny}>{credits.unlimited ? t("TeamOps.unlimited") :
          t("TeamOps.balance", { a: str(credits.balance, "—") })}</Text> : null}
        <Text style={ui.s.tiny}>{fmtDateTime(str(limits.observed_at))}</Text>
      </View>
      {windows.map((entry, index) => {
        const percent = num(entry.used_percent, NaN);
        const color = entry.status === "rejected" ? ui.c.danger : entry.status === "warning" ? ui.c.warning : ui.c.accent;
        return (
          <View key={index} style={{ gap: 4 }}>
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              <Text style={[ui.s.body, ui.s.grow]}>{str(entry.label) || t(QUOTA_LABELS[str(entry.kind)] ?? "TeamOps.other")}</Text>
              {entry.resets_at ? <Text style={ui.s.tiny}>{t("TeamOps.resetAt", { a: fmtDateTime(str(entry.resets_at)) })}</Text> : null}
              <Text style={ui.s.label}>{Number.isFinite(percent) ? Math.round(percent) + "%" : "—"}</Text>
            </View>
            {Number.isFinite(percent) ? (
              <View style={{ height: 5, backgroundColor: ui.c.surface2, borderRadius: 3 }}>
                <View style={{ height: 5, backgroundColor: color, borderRadius: 3, width: `${Math.min(100, Math.max(0, percent))}%` }} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

type Update = { id: string; status: string; target_version: string; active_tasks?: number; cancellable?: boolean };

function RuntimeControls({ ui, runtime, editable }: { ui: Ui; runtime: AgentRuntime & { max_concurrent_tasks?: number | null }; editable: boolean }) {
  const { api, user, toast } = useWorkbench();
  const path = `/api/runtimes/${runtime.id}`;
  const [limit, setLimit] = useState(String(runtime.max_concurrent_tasks ?? ""));
  const [target, setTarget] = useState("");
  const { busy, write } = useTeamWrite();
  const update = useJob<Update>(path + "/update");
  const active = useQuery<{ update: Update | null }>(api, editable ? path + "/update" : null);
  const job = update.job;
  const count = concurrency(limit);
  const online = runtime.status === "online";
  useEffect(() => {
    if (active.data?.update && !job) update.update(active.data.update);
  }, [active.data, job, update.update]);

  if (!editable) return <Text style={ui.s.muted}>{t("TeamOps.currentLimit", { a: runtime.max_concurrent_tasks ?? t("TeamOps.unlimited") })}</Text>;
  return (
    <>
      <View style={{ gap: 6 }}>
        <Text style={ui.s.label}>{t("AgentDetail.102")}</Text>
        <Select
          ui={ui}
          value={limit}
          searchable={false}
          onChange={setLimit}
          options={[...new Set(["", ...CONCURRENCY_OPTIONS, ...(limit ? [limit] : [])])].map(value => ({ value, label: value || t("TeamOps.unlimited") }))}
        />
        <Text style={ui.s.tiny}>{count === undefined ? t("TeamOps.limitRange") : t("TeamOps.limitHint")}</Text>
      </View>
      <Confirm ui={ui} label={t("AgentDetail.72")} busy={busy}
        disabled={count === undefined || count === (runtime.max_concurrent_tasks ?? null)}
        message={t("TeamOps.limitConfirm", { a: runtimeName(runtime), b: count ?? t("TeamOps.unlimited") })}
        onPress={() => write({ method: "PATCH", path, body: { max_concurrent_tasks: count } },
          () => toast.show(t("TeamOps.saved"), { variant: "success" }))} />
      {active.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={active.refresh} /> : null}
      {update.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={update.refresh} /> : null}
      {job ? (
        <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
          <Tag ui={ui} label={jobLabel(job.status)} tone={job.status === "failed" ? "danger" : "muted"} />
          <Text style={ui.s.body}>{job.target_version}</Text>
          {job.active_tasks != null ? <Text style={ui.s.tiny}>{t("TeamOps.activeTasks", { a: job.active_tasks })}</Text> : null}
          {update.pending && job.cancellable ? <Confirm ui={ui} tone="danger" label={t("AgentDetail.40")} busy={busy}
            message={t("TeamOps.cancelUpdate")} onPress={() => write({
              method: "POST", path: path + "/update/" + job.id + "/cancel",
            }, update.update)} /> : null}
        </View>
      ) : null}
      {online && !update.pending ? (
        <>
          <Field ui={ui} label={t("TeamOps.targetVersion")} value={target} onChangeText={setTarget} maxLength={48} hint={t("TeamOps.versionHint")} />
          <Confirm ui={ui} label={t("TeamOps.update")} busy={busy} icon="ArrowUpCircle"
            disabled={active.loading || Boolean(active.error) || !validUpdateVersion(target.trim())}
            message={t("TeamOps.updateConfirm", { a: runtimeName(runtime), b: target.trim() })}
            onPress={() => write({ method: "POST", path: path + "/update", body: { target_version: target.trim(), queue_when_busy: true } }, update.update)} />
        </>
      ) : null}
      {online && user?.id && user.id === runtime.owner_id ? <LocalSkills ui={ui} runtimeId={runtime.id} /> : null}
    </>
  );
}

type LocalSkill = {
  key: string; name: string; description?: string; file_count: number; root?: string; plugin?: string; can_disable?: boolean;
};
type LocalRequest = { id: string; status: string; supported?: boolean; skills?: LocalSkill[] };

export function LocalSkills({ ui, runtimeId, agent }: { ui: Ui; runtimeId: string; agent?: AgentInfo }) {
  const path = `/api/runtimes/${runtimeId}/local-skills`;
  const { busy, write } = useTeamWrite();
  const scan = useJob<LocalRequest>(path);
  const imported = useJob<LocalRequest>(path + "/import");
  const [selected, select] = useState("");
  const [name, setName] = useState("");
  const skills = scan.job?.skills ?? [];
  const skill = skills.find(item => item.key === selected);
  const change = agent && skill ? runtimeSkillChange(agent, skill) : null;
  return (
    <View style={{ gap: 6 }}>
      <Confirm ui={ui} label={t("TeamOps.scan")} disabled={busy || imported.pending} busy={scan.pending} icon="Blocks"
        message={t("TeamOps.scanConfirm")}
        onPress={() => write({ method: "POST", path, body: {} }, data => { select(""); scan.update(data); })} />
      {scan.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={scan.refresh} /> : null}
      {scan.job && scan.job.status !== "completed" ? <Text style={ui.s.tiny}>{jobLabel(scan.job.status)}</Text> : null}
      {scan.job?.status === "completed" && !skills.length ? <Text style={ui.s.muted}>{t("Team.30")}</Text> : null}
      {skills.length ? (
        <Select ui={ui} value={selected || null} placeholder={t("AgentDetail.2")} options={skills.map(item => ({ value: item.key, label: item.name }))}
          onChange={key => { select(key); setName(skills.find(item => item.key === key)?.name ?? ""); }} />
      ) : null}
      {redacted(skill, "name", "key", "root", "plugin") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> : agent && skill ? (
        change ? <Confirm ui={ui} label={change.enabled ? t("AgentDetail.50") : t("AgentDetail.49")} busy={busy}
          message={t("TeamOps.toggleLocal", { a: agent.name, b: skill.name })}
          onPress={() => write({ method: "PUT", path: `/api/agents/${agent.id}/runtime-skills/enabled`, body: change },
            () => select(""))} /> : <Text style={ui.s.muted}>{t("TeamOps.readOnly")}</Text>
      ) : skill ? (
        <>
          <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} hint={skill.description} />
          <Confirm ui={ui} label={t("TeamOps.importSkill")} disabled={busy || !name.trim()} busy={imported.pending}
            message={t("TeamOps.localConfirm", { a: name.trim(), b: skill.file_count })}
            onPress={() => write({ method: "POST", path: path + "/import",
              body: { skill_key: skill.key, name: name.trim(), supports_conflict: true } }, imported.update)} />
        </>
      ) : null}
      {imported.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={imported.refresh} /> : null}
      {imported.job ? <Text style={ui.s.muted}>{t("TeamOps.localStatus", { a: jobLabel(imported.job.status) })}</Text> : null}
    </View>
  );
}
