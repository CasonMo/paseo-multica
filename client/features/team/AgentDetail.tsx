import { t } from "../../i18n/i18n";
import { Icon, Markdown, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { CONCURRENCY_OPTIONS } from "../../data/presets";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { asList, asRecord, str, usePagedQuery, useQuery, useRuntimeModels } from "../../data/api";
import { Avatar, Btn, Divider, Empty, ErrorNote, Field, IconBtn, LoadingRow, LoadMore, Tag, useUi , Select } from "../../ui/bits";
import { AccessPicker, Confirm, useMembers, useTeamWrite, type Member } from "./Controls";
import { agentAudience, concurrency, environmentError, invocationAccess, redacted, type AgentInfo, type Audience } from "./logic";
import { activeStatus, runStatusLabel } from "../issues/detail/detail";
import { CreateAgentModal } from "./TeamCreate";
import { LocalSkills } from "./RuntimeDetail";
import { useWorkbench } from "../../app/context";
import { agentStatusMeta, fmtDateTime, relTime, type Agent, type AgentRuntime, type Label, type Skill } from "../../data/model";

type DetailTab = "access" | "overview" | "skills" | "tasks" | "env" | "mcp" | "labels";

const TABS: { key: DetailTab; label: string; icon: string }[] = [
  { key: "overview", label: "AgentDetail.1", icon: "Info" },
  { key: "access", label: "AgentDetail.104", icon: "Shield" },
  { key: "skills", label: "AgentDetail.2", icon: "Blocks" },
  { key: "tasks", label: "AgentDetail.3", icon: "ListChecks" },
  { key: "env", label: "AgentDetail.4", icon: "KeyRound" },
  { key: "mcp", label: "AgentDetail.112", icon: "Plug" },
  { key: "labels", label: "AgentDetail.5", icon: "Tags" },
];

type AgentTask = {
  id: string;
  status?: string;
  issue_id?: string;
  error?: string | null;
  attempt?: number;
  max_attempts?: number;
  dispatched_at?: string;
  completed_at?: string;
  result?: { output?: string; pr_url?: string } | null;
};

const TASK_STATUS: Record<string, { label: string; tone: "success" | "danger" | "accent" | "warning" | "muted" }> = {
  completed: { label: "AgentDetail.6", tone: "success" },
  failed: { label: "AgentDetail.7", tone: "danger" },
  error: { label: "AgentDetail.7", tone: "danger" },
  cancelled: { label: "AgentDetail.9", tone: "muted" },
  running: { label: "AgentDetail.10", tone: "accent" },
  started: { label: "AgentDetail.10", tone: "accent" },
  dispatched: { label: "AgentDetail.12", tone: "warning" },
  claimed: { label: "AgentDetail.13", tone: "warning" },
};

function runtimeLabelOf(agent: Agent, runtimes: AgentRuntime[]): string {
  if (!agent.runtime_id) return t("AgentDetail.14");
  const runtime = runtimes.find((item) => item.id === agent.runtime_id);
  if (!runtime) return agent.runtime_availability === "offline" ? t("AgentDetail.15") : t("AgentDetail.16");
  return t("AgentDetail.17", { a: runtime.custom_name || runtime.name, b: runtime.status === "online" ? "" : t("AgentDetail.18") });
}

export function AgentDetailModal({
  agentId,
  onClose,
  onChat,
  runtimeList,
}: {
  agentId: string | null;
  onClose(): void;
  onChat(agent: Agent): Promise<void>;
  runtimeList: AgentRuntime[];
  runtimesLoading?: boolean;
}) {
  const ctx = useWorkbench();
  const { theme, compact, api, toast } = ctx;
  const ui = useUi(theme, compact);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const directory = useMembers(Boolean(agentId));
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!agentId) {
      setTab("overview");
      setEditOpen(false);
      setArchiveOpen(false);
    }
  }, [agentId]);

  const detail = useQuery<AgentInfo | null>(
    api,
    agentId ? `/api/agents/${agentId}` : null,
    { select: (data) => (data && typeof data === "object" ? (data as Agent) : null) },
    agentId ?? "",
  );
  const agent = detail.data?.id === agentId ? detail.data : null;
  const editable = directory.canManage(agent?.owner_id);
  const masked = redacted(agent, "name", "description", "instructions", "model", "runtime_id");
  const audience = agent ? agentAudience(agent) : "private";
  const key = agentId ?? "";

  const archive = async () => {
    if (!agent || busy || !editable) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/agents/${agent.id}/archive` });
    setBusy(false);
    if (result.ok) {
      setArchiveOpen(false);
      toast.show(t("AgentDetail.19"), { variant: "success" });

      onClose();
    } else toast.error(result.error ?? t("AgentDetail.20"));
  };

  const restore = async () => {
    if (!agent || busy || !editable) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/agents/${agent.id}/restore` });
    setBusy(false);
    if (result.ok) {
      toast.show(t("AgentDetail.21"), { variant: "success" });

      detail.refresh();
    } else toast.error(result.error ?? t("AgentDetail.22"));
  };

  return (
    <>
      <Modal
        title={agent?.name ?? t("AgentDetail.23")}
        icon={<Icon name="Bot" size={16} color={ui.c.muted} />}
        open={Boolean(agentId)}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <Modal.Content>
          {detail.loading && !agent ? (
            <LoadingRow ui={ui} />
          ) : detail.error ? (
            <ErrorNote ui={ui} message={detail.error} onRetry={detail.refresh} />
          ) : agent ? (
            <View style={{ gap: 12 }}>
              <View style={[ui.s.row, { gap: 10 }]}>
                <Avatar ui={ui} name={agent.name} url={agent.avatar_url} size={42} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: ui.c.fg, fontSize: 17, fontWeight: "700" }}>{agent.name}</Text>
                  <Text style={ui.s.tiny}>
                    {agent.model || t("AgentDetail.24")} {t("AgentDetail.25")} {agent.max_concurrent_tasks ?? "—"}
                  </Text>
                </View>
                <Tag ui={ui} label={agentStatusMeta(agent.status).label} tone={agentStatusMeta(agent.status).tone} />
              </View>

              <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
                {TABS.filter(entry => editable || !["env", "mcp"].includes(entry.key)).map((entry) => {
                  const active = tab === entry.key;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      key={entry.key}
                      onPress={() => setTab(entry.key)}
                      style={({ pressed }) => [ui.s.chip, active && ui.s.chipActive, pressed && ui.s.pressed]}
                    >
                      <Icon name={entry.icon} size={12} color={active ? ui.c.accentFg : ui.c.muted} />
                      <Text style={[ui.s.chipText, active && ui.s.chipTextActive]}>{t(entry.label)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
                {tab === "overview" ? (
                  <>
                    {agent.description ? <Text style={ui.s.body}>{agent.description}</Text> : null}
                    <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                      <Tag ui={ui} label={runtimeLabelOf(agent, runtimeList)} tone="muted" icon="Server" />
                      <Tag
                        ui={ui}
                        label={audience === "private" ? t("AgentDetail.26") : audience === "members" ? t("TeamOps.members") : t("AgentDetail.27")}
                        tone="muted"
                        icon="Shield"
                      />
                      {agent.archived_at ? <Tag ui={ui} label={t("AgentDetail.28")} tone="danger" /> : null}
                    </View>

                    {agent.skills && agent.skills.length > 0 ? (
                      <View style={{ gap: 6 }}>
                        <Text style={ui.s.label}>{t("AgentDetail.2")}</Text>
                        <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                          {agent.skills.map((skill, index) => (
                            <Tag
                              key={`${skill.id ?? skill.name ?? index}`}
                              ui={ui}
                              label={skill.name ?? skill.slug ?? t("AgentDetail.2")}
                              tone="accent"
                            />
                          ))}
                        </View>
                      </View>
                    ) : null}

                    {agent.instructions ? (
                      <View style={{ gap: 6 }}>
                        <Text style={ui.s.label}>{t("AgentDetail.31")}</Text>
                        <Markdown>{agent.instructions}</Markdown>
                      </View>
                    ) : null}

                    <Text style={ui.s.tiny}>{t("AgentDetail.32")} {fmtDateTime(agent.updated_at)}</Text>
                  </>
                ) : null}

                {tab === "access" ? (
                  <AgentAccess ui={ui} agent={agent} members={directory.members} onSaved={detail.refresh} />
                ) : null}
                {tab === "skills" ? (
                  <>
                    {editable && agent.runtime_id && agent.runtime_availability !== "offline" ? (
                      <LocalSkills key={agent.runtime_id} ui={ui} runtimeId={agent.runtime_id} agent={agent} />
                    ) : null}
                    <SkillsPanel ui={ui} api={api} agentId={agent.id} toast={toast} editable={editable} />
                  </>
                ) : null}
                {tab === "tasks" ? <TasksPanel ui={ui} agent={agent} editable={editable} /> : null}
                {tab === "env" && editable ? <EnvPanel ui={ui} api={api} agentId={agent.id} toast={toast} /> : null}
                {tab === "mcp" && editable ? <McpPanel ui={ui} api={api} agentId={agent.id} toast={toast} /> : null}
                {tab === "labels" ? <LabelPanel ui={ui} resource="agent" id={agent.id} editable={editable} key={key} /> : null}
              </ScrollView>

              {directory.error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={directory.refresh} /> : null}
              <Divider ui={ui} />

              <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
                {masked ? <Tag ui={ui} label={t("TeamOps.redacted")} /> : (
                  <>
                    <Btn ui={ui} label={t("TeamOps.copy")} icon="Copy" onPress={() => setCopying(true)} />
                    {editable ? <Btn ui={ui} label={t("AgentDetail.33")} icon="Pencil" onPress={() => setEditOpen(true)} /> : null}
                  </>
                )}
                {!editable ? null : agent.archived_at ? (
                  <Confirm ui={ui} label={t("AgentDetail.34")} icon="ArchiveRestore" busy={busy}
                    message={t("TeamOps.restoreAgent", { a: agent.name })} onPress={restore} />
                ) : (
                  <Btn ui={ui} label={t("AgentDetail.35")} icon="Archive" tone="danger" busy={busy} onPress={() => setArchiveOpen(true)} />
                )}
                <Confirm ui={ui} label={t("AgentDetail.36")} icon="MessagesSquare" tone="primary"
                  message={t("Chat.createConfirm", { a: agent.name })} onPress={() => onChat(agent)} />
              </View>
            </View>
          ) : null}
        </Modal.Content>
      </Modal>

      <Modal
        title={t("AgentDetail.37")}
        icon={<Icon name="Archive" size={16} color={ui.c.danger} />}
        open={archiveOpen && Boolean(agent)}
        onOpenChange={(next) => !next && setArchiveOpen(false)}
      >
        <Modal.Content>
          <Text style={ui.s.body}>
            {t("AgentDetail.38")}{agent?.name ?? ""}{t("AgentDetail.39")}
          </Text>
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setArchiveOpen(false)} />
            <Btn ui={ui} label={t("AgentDetail.35")} tone="danger" busy={busy} onPress={() => void archive()} />
          </View>
        </Modal.Content>
      </Modal>

      {copying && agent && !masked ? (
        <CreateAgentModal open source={agent} runtimes={runtimeList} onClose={() => setCopying(false)}
          onDone={() => { toast.show(t("Team.32"), { variant: "success" }); onClose(); }} />
      ) : null}
      <EditAgentModal
        ui={ui}
        api={api}
        agent={editOpen && editable && !masked ? agent : null}
        runtimes={runtimeList}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          detail.refresh();

        }}
      />
    </>
  );
}

function AgentAccess({ ui, agent, members, onSaved }: {
  ui: ReturnType<typeof useUi>;
  agent: AgentInfo;
  members: Member[];
  onSaved(): void;
}) {
  const { api, workspaceId, user, toast } = useWorkbench();
  const targets = agent.invocation_targets ?? [];
  const [audience, change] = useState<Audience>(agentAudience(agent));
  const [selected, select] = useState(targets.flatMap(target =>
    target.target_type === "member" && target.target_id ? [target.target_id] : []));
  const access = invocationAccess(audience, selected, workspaceId);
  if (redacted(agent, "permission_mode", "visibility") || targets.some(target => redacted(target, "target_id", "target_type"))) {
    return <Text style={ui.s.muted}>{t("TeamOps.redacted")}</Text>;
  }
  if (!user?.id || user.id !== agent.owner_id || targets.some(target => !["member", "workspace"].includes(target.target_type))) {
    return <Text style={ui.s.muted}>{t("TeamOps.accessReadOnly")}</Text>;
  }
  return (
    <View style={{ gap: 10 }}>
      <AccessPicker {...{ ui, members, audience, change, selected, select }} owner={agent.owner_id} />
      <Confirm ui={ui} label={t("AgentDetail.72")} disabled={!access} message={t("TeamOps.replaceAccess", { a: agent.name })}
        onPress={async () => {
          if (!access) return;
          const result = await api({ method: "PUT", path: `/api/agents/${agent.id}`, body: access });
          if (!result.ok) return toast.error(t("AgentDetail.64"));
          toast.show(t("TeamOps.saved"), { variant: "success" });
          onSaved();
        }} />
    </View>
  );
}

function SkillsPanel({
  editable,
  ui,
  api,
  agentId,
  toast,
}: {
  editable: boolean;
  ui: ReturnType<typeof useUi>;
  api: ReturnType<typeof useWorkbench>["api"];
  agentId: string;
  toast: ReturnType<typeof useWorkbench>["toast"];
}) {
  const ctx = useWorkbench();
  const key = `${ctx.scopeKey}:${agentId}`;
  const all = useQuery(api, "/api/skills", { query: { limit: 50 }, select: (data) => asList<Skill>(data, "skills") }, key);
  const bound = useQuery(api, `/api/agents/${agentId}/skills`, { select: (data) => asList<Skill>(data, "skills") }, key);
  const [busyId, setBusyId] = useState<string | null>(null);

  const boundMap = useMemo(() => new Map((bound.data ?? []).map((skill) => [skill.id, skill])), [bound.data]);
  const items = all.data ?? [];

  const setBound = async (skill: Skill, next: boolean) => {
    setBusyId(skill.id);
    const result = next
      ? await api({ method: "POST", path: `/api/agents/${agentId}/skills/add`, body: { skill_ids: [skill.id] } })
      : await api({ method: "DELETE", path: `/api/agents/${agentId}/skills/${skill.id}` });
    setBusyId(null);
    if (result.ok) bound.refresh();
    else toast.error(result.error ?? t("AgentDetail.42"));
  };

  const setEnabled = async (skill: Skill, next: boolean) => {
    setBusyId(skill.id);
    const result = await api({
      method: "PUT",
      path: `/api/agents/${agentId}/skills/${skill.id}/enabled`,
      body: { enabled: next },
    });
    setBusyId(null);
    if (result.ok) bound.refresh();
    else toast.error(result.error ?? t("AgentDetail.42"));
  };

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.s.tiny}>{t("AgentDetail.44")}</Text>
      {bound.error || all.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={() => { all.refresh(); bound.refresh(); }} /> : null}
      {all.loading && items.length === 0 ? <LoadingRow ui={ui} /> : null}
      {!all.loading && items.length === 0 ? (
        <Empty ui={ui} icon="Blocks" title={t("AgentDetail.45")} description={t("TeamOps.skillsHint")} />
      ) : null}
      {items.map((skill) => {
        const linked = boundMap.get(skill.id);
        const enabled = linked ? linked.enabled !== false : false;
        return (
          <View key={skill.id} style={[ui.s.row, { gap: 8, padding: 9, flexWrap: "wrap", borderRadius: 9, backgroundColor: ui.c.surface0 }]}>
            <Icon name="Blocks" size={14} color={linked ? ui.c.accent : ui.c.muted} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[ui.s.body, { fontWeight: "600" }]}>
                {skill.name}
              </Text>
              <Text numberOfLines={2} style={ui.s.tiny}>
                {skill.description || skill.slug || "—"}
              </Text>
            </View>
            {linked ? <Tag ui={ui} label={enabled ? t("AgentDetail.47") : t("AgentDetail.48")} tone={enabled ? "success" : "muted"} /> : null}
            {editable && linked ? (
              <Confirm
                ui={ui}
                icon={enabled ? "ToggleRight" : "ToggleLeft"}
                label={enabled ? t("TeamOps.disable") : t("TeamOps.enable")}
                message={t("TeamOps.actionConfirm", { a: t(enabled ? "AgentDetail.49" : "AgentDetail.50"), b: skill.name })}
                busy={busyId === skill.id}
                onPress={() => setEnabled(skill, !enabled)}
              />
            ) : null}
            {editable && bound.data && !bound.error ? linked ? (
              <Confirm ui={ui} icon="Minus" tone="danger" label={t("SettingsSections.68")} busy={busyId === skill.id}
                message={t("AgentDetail.51", { a: skill.name })} onPress={() => setBound(skill, false)} />
            ) : (
              <Confirm ui={ui} icon="Plus" label={t("AgentDetail.52", { a: skill.name })}
                message={t("AgentDetail.52", { a: skill.name })} busy={busyId === skill.id} onPress={() => setBound(skill, true)} />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function TasksPanel({
  ui,
  agent,
  editable,
}: {
  editable: boolean;
  ui: ReturnType<typeof useUi>;
  agent: Agent;
}) {
  const ctx = useWorkbench();
  const { busy, write } = useTeamWrite();
  const query = usePagedQuery<AgentTask>(
    ctx.api,
    `/api/agents/${agent.id}/tasks`,
    { pageSize: 20 },
    `${ctx.scopeKey}:${agent.id}`,
    "tasks",
  );
  const items = query.items;
  const loadedActive = items.filter(({ status }) => activeStatus(status ?? "") || status === "started" || status === "claimed").length;

  return (
    <View style={{ gap: 8 }}>
      <View style={[ui.s.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
        <Text style={ui.s.tiny}>{t("AgentDetail.53")}</Text>
        {editable ? <Confirm ui={ui} label={t("TeamOps.cancelTasks")} tone="danger" busy={busy} disabled={query.loading || !!query.error}
          message={t("TeamOps.cancelTasksConfirm", { a: agent.name, b: loadedActive })} onPress={() => write({
            method: "POST", path: `/api/agents/${agent.id}/cancel-tasks`,
          }, data => {
            ctx.toast.show(t("TeamOps.cancelled", { a: str(asRecord(data).cancelled, "0") }), { variant: "success" });
            query.refresh();
          })} /> : null}
        <IconBtn ui={ui} icon="RefreshCw" label={t("AgentDetail.54")} busy={query.loadingMore} onPress={query.refresh} />
      </View>
      {query.loading && items.length === 0 ? <LoadingRow ui={ui} /> : null}
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {!query.loading && !query.error && items.length === 0 ? (
        <Empty ui={ui} icon="ListChecks" title={t("AgentDetail.55")} description={t("AgentDetail.56")} />
      ) : null}
      {items.map((task) => {
        const taskMeta = TASK_STATUS[task.status ?? ""];
        const meta = taskMeta?.label ? { ...taskMeta, label: t(taskMeta.label) } :
          { label: runStatusLabel(t, { status: task.status ?? "" }), tone: "muted" as const };
        const output = task.result?.output?.trim();
        const cost = task.completed_at
          ? Math.max(0, Math.round((Date.parse(task.completed_at) - Date.parse(task.dispatched_at ?? task.completed_at)) / 1000))
          : null;
        return (
          <View key={task.id} style={{ gap: 4, padding: 9, borderRadius: 9, backgroundColor: ui.c.surface0 }}>
            <View style={[ui.s.row, { gap: 8 }]}>
              <Tag ui={ui} label={meta.label} tone={meta.tone} />
              <Text numberOfLines={1} style={[ui.s.tiny, ui.s.grow]}>
                {task.issue_id ? t("AgentDetail.58", { a: task.issue_id.slice(0, 8) }) : t("AgentDetail.59")} {t("AgentDetail.60")} {task.attempt ?? 1}/
                {task.max_attempts ?? 1} {t("AgentDetail.61")}
              </Text>
              <Text style={ui.s.tiny}>{cost === null ? relTime(task.dispatched_at) : `${cost}s`}</Text>
            </View>
            {task.error ? (
              <Text numberOfLines={3} style={[ui.s.tiny, { color: ui.c.danger }]}>
                {task.error}
              </Text>
            ) : output ? (
              <Text numberOfLines={3} style={ui.s.tiny}>
                {output}
              </Text>
            ) : null}
          </View>
        );
      })}
      <LoadMore
        ui={ui}
        loaded={items.length}
        total={query.total}
        hasMore={query.hasMore}
        loadingMore={query.loadingMore}
        loading={query.loading}
        onLoadMore={query.loadMore}
      />
    </View>
  );
}

function EnvPanel({
  ui,
  api,
  agentId,
  toast,
}: {
  ui: ReturnType<typeof useUi>;
  api: ReturnType<typeof useWorkbench>["api"];
  agentId: string;
  toast: ReturnType<typeof useWorkbench>["toast"];
}) {
  const [rows, setRows] = useState<{ key: string; value: string | null; existing?: boolean }[]>([]);
  const [revision, setRevision] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/agents/${agentId}/env`;
  const load = async () => {
    if (busy) return;
    setBusy(true);
    const result = await api({ method: "GET", path });
    setBusy(false);
    const { names, revision } = asRecord(result.data);
    if (!result.ok || !Array.isArray(names) || !names.every(name => typeof name === "string") || typeof revision !== "string") {
      toast.error(t("TeamOps.loadFailed"));
      return;
    }
    setRows(names.map(key => ({ key, value: null, existing: true })));
    setRevision(revision);
  };
  if (!revision) return (
    <Confirm ui={ui} label={t("AgentDetail.65")} busy={busy} onPress={load} message={t("TeamOps.envLoad")} />
  );
  const invalid = environmentError(rows);
  const save = async () => {
    if (busy || invalid) return;
    const custom_env = Object.fromEntries(rows.map(row => [row.key.trim(), row.value]));
    setBusy(true);
    setError(null);
    const result = await api({ method: "PUT", path, body: { custom_env, revision } });
    setBusy(false);
    if (result.ok) {
      toast.show(t("AgentDetail.63"), { variant: "success" });
      setRows([]);
      setRevision("");
    } else setError(t(result.status === 409 || result.status === 412 ? "Data.envConflict" : "AgentDetail.64"));
  };

  const update = (index: number, patch: Partial<{ key: string; value: string }>) =>
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <View style={{ gap: 10 }}>
      <View style={[ui.s.row, { justifyContent: "space-between" }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[ui.s.body, { fontWeight: "600" }]}>{t("AgentDetail.65")}</Text>
          <Text style={ui.s.tiny}>{t("AgentDetail.66")}</Text>
          <Text style={ui.s.body}>{t("TeamOps.envConcurrent")}</Text>
        </View>
      </View>

      {rows.length === 0 ? <Text style={ui.s.muted}>{t("AgentDetail.69")}</Text> : null}

      {rows.map((row, index) => (
        <View key={index} style={[ui.s.row, { gap: 6 }]}>
          <TextInput
            value={row.key}
            editable={!row.existing && !busy}
            onChangeText={(text) => update(index, { key: text })}
            placeholder={t("TeamOps.envKey")}
            placeholderTextColor={ui.c.muted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[ui.s.input, ui.s.inputCode, { flex: 1, minWidth: 100 }]}
          />
          <TextInput
            value={row.value ?? ""}
            editable={!busy}
            onChangeText={(text) => update(index, { value: text })}
            placeholder={t(row.value === null ? "Data.keepEnv" : "TeamOps.envValue")}
            placeholderTextColor={ui.c.muted}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={[ui.s.input, ui.s.inputCode, { flex: 1.4, minWidth: 100 }]}
          />
          <IconBtn
            ui={ui}
            icon="X"
            label={t("AgentDetail.70")}
            busy={busy}
            onPress={() => setRows((list) => list.filter((_, i) => i !== index))}
          />
        </View>
      ))}

      {invalid ? <ErrorNote ui={ui} message={t(invalid)} /> : null}
      {error ? <ErrorNote ui={ui} message={error} onRetry={() => { setRevision(""); setRows([]); setError(null); }} /> : null}

      <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Btn ui={ui} label={t("AgentDetail.71")} icon="Plus" disabled={busy} onPress={() => setRows((list) => [...list, { key: "", value: "" }])} />
        <View style={ui.s.grow} />
        <Confirm ui={ui} label={t("AgentDetail.72")} icon="Save" tone="primary" busy={busy}
          disabled={!!invalid} message={t("TeamOps.envSave") + " " + t("TeamOps.envConcurrent")} onPress={save} />
      </View>
    </View>
  );
}

function McpPanel({
  ui,
  api,
  agentId,
  toast,
}: {
  ui: ReturnType<typeof useUi>;
  api: ReturnType<typeof useWorkbench>["api"];
  agentId: string;
  toast: ReturnType<typeof useWorkbench>["toast"];
}) {
  const ctx = useWorkbench();
  const query = useQuery(
    api,
    `/api/agents/${agentId}/mcp-servers`,
    { select: (data) => asList<Record<string, unknown>>(data, "servers", "mcp_servers") },
    `${ctx.scopeKey}:${agentId}`,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!query.loading) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [query.loading]);
  const items = query.data ?? [];

  const toggle = async (item: Record<string, unknown>) => {
    const serverId = str(item.id ?? item.server_id);
    if (!serverId) return;
    setBusyId(serverId);
    const next = item.enabled !== true;
    const result = await api({
      method: "PUT",
      path: `/api/agents/${agentId}/mcp-servers/${serverId}/enabled`,
      body: { enabled: next },
    });
    setBusyId(null);
    if (result.ok) query.refresh();
    else toast.error(result.error ?? t("AgentDetail.42"));
  };

  const remove = async (item: Record<string, unknown>) => {
    const serverId = str(item.id ?? item.server_id);
    if (!serverId) return;
    setBusyId(serverId);
    const result = await api({ method: "DELETE", path: `/api/agents/${agentId}/mcp-servers/${serverId}` });
    setBusyId(null);
    if (result.ok) {
      toast.show(t("AgentDetail.74"), { variant: "success" });
      query.refresh();
    } else toast.error(result.error ?? t("AgentDetail.75"));
  };

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.s.tiny}>{t("AgentDetail.76")}</Text>
      {query.loading && items.length === 0 ? <LoadingRow ui={ui} /> : null}
      {query.loading && slow && items.length === 0 ? (
        <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
          <Text style={ui.s.tiny}>{t("AgentDetail.113")}</Text>
          <Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={query.refresh} />
        </View>
      ) : null}
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {!query.loading && !query.error && items.length === 0 ? (
        <Empty ui={ui} icon="Plug" title={t("AgentDetail.77")} description={t("AgentDetail.78")} />
      ) : null}
      {items.map((item, index) => {
        const id = str(item.id ?? item.server_id ?? index);
        const name = str(item.name ?? item.server_name ?? id);
        const enabled = item.enabled === true;
        const detailText = str(item.transport);
        return (
          <View
            key={id}
            style={[ui.s.row, { gap: 8, padding: 9, flexWrap: "wrap", borderRadius: 9, backgroundColor: ui.c.surface0 }]}
          >
            <Icon name="Plug" size={14} color={enabled ? ui.c.accent : ui.c.muted} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[ui.s.body, { fontWeight: "600" }]}>
                {name}
              </Text>
              {detailText ? (
                <Text numberOfLines={1} style={[ui.s.tiny, { fontFamily: "Menlo" }]}>
                  {detailText}
                </Text>
              ) : null}
            </View>
            <Tag ui={ui} label={enabled ? t("AgentDetail.47") : t("AgentDetail.48")} tone={enabled ? "success" : "muted"} />
            <Confirm
              ui={ui}
              icon={enabled ? "ToggleRight" : "ToggleLeft"}
              label={enabled ? t("TeamOps.disable") : t("TeamOps.enable")}
              message={t("TeamOps.actionConfirm", { a: t(enabled ? "AgentDetail.81" : "AgentDetail.82"), b: name })}
              busy={busyId === id}
              onPress={() => toggle(item)}
            />
            <Confirm ui={ui} icon="Trash2" label={t("SettingsSections.68")} tone="danger" busy={busyId === id}
              message={t("AgentDetail.83")} onPress={() => remove(item)} />
          </View>
        );
      })}
    </View>
  );
}

export function LabelPanel({ ui, resource, id, editable }: {
  ui: ReturnType<typeof useUi>;
  resource: "agent" | "skill";
  id: string;
  editable: boolean;
}) {
  const ctx = useWorkbench();
  const { api, toast } = ctx;
  const key = `${ctx.scopeKey}:${id}`;
  const path = resource === "agent" ? `/api/agents/${id}/labels` : `/api/skills/${id}/labels`;
  const attached = useQuery(
    api,
    path,
    { select: (data) => asList<Label>(data, "labels") },
    key,
  );
  const all = useQuery(api, editable ? "/api/labels" : null, {
    query: { resource_type: resource }, select: data => asList<Label>(data, "labels"),
  }, key);
  const [busyId, setBusyId] = useState<string | null>(null);

  const current = attached.data ?? [];
  const currentIds = useMemo(() => new Set(current.map((label) => label.id)), [current]);
  const available = (all.data ?? []).filter(
    (label) => (label.resource_type ?? "issue") === resource && !currentIds.has(label.id),
  );

  const attach = async (label: Label) => {
    setBusyId(label.id);
    const result = await api({ method: "POST", path, body: { label_id: label.id } });
    setBusyId(null);
    if (result.ok) {
      attached.refresh();

    } else toast.error(result.error ?? t("AgentDetail.84"));
  };

  const detach = async (label: Label) => {
    setBusyId(label.id);
    const result = await api({ method: "DELETE", path: `${path}/${label.id}` });
    setBusyId(null);
    if (result.ok) {
      attached.refresh();

    } else toast.error(result.error ?? t("AgentDetail.75"));
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <Text style={ui.s.label}>{t("AgentDetail.86")}</Text>
        {current.length === 0 ? (
          <Text style={ui.s.muted}>{resource === "agent" ? t("AgentDetail.87") : t("TeamOps.noSkillLabels")}</Text>
        ) : (
          <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
            {current.map((label) => (
              editable ? <Confirm key={label.id} ui={ui} icon="X" busy={busyId === label.id} label={label.name}
                message={t("AgentDetail.88", { a: label.name })} onPress={() => detach(label)} />
                : <Tag key={label.id} ui={ui} label={label.name} />
            ))}
          </View>
        )}
      </View>

      {attached.error || all.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")}
        onRetry={() => { attached.refresh(); all.refresh(); }} /> : null}
      {editable && attached.data && !attached.error ? <View style={{ gap: 6 }}>
        <Text style={ui.s.label}>{t("AgentDetail.89")}</Text>
        {available.length === 0 ? (
          <Text style={ui.s.muted}>{resource === "agent" ? t("AgentDetail.90") : t("TeamOps.noSkillLabels")}</Text>
        ) : (
          <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
            {available.map((label) => (
              <Confirm ui={ui} key={label.id} icon="Plus" label={t("AgentDetail.91", { a: label.name })} busy={busyId === label.id}
                message={t("AgentDetail.91", { a: label.name })} onPress={() => attach(label)} />
            ))}
          </View>
        )}
      </View> : null}
    </View>
  );
}

function EditAgentModal({
  ui,
  api,
  agent,
  runtimes,
  onClose,
  onSaved,
}: {
  ui: ReturnType<typeof useUi>;
  api: ReturnType<typeof useWorkbench>["api"];
  agent: Agent | null;
  runtimes: AgentRuntime[];
  onClose(): void;
  onSaved(): void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [model, setModel] = useState("");
  const [maxTasks, setMaxTasks] = useState("");
  const [runtimeId, setRuntimeId] = useState("");
  const { models: modelOptions, loading: modelsLoading, runtimeId: modelsRuntime } =
    useRuntimeModels(api, agent && runtimeId ? runtimeId : null);
  const currentModels = modelsRuntime === runtimeId ? modelOptions : [];
  const modelsPending = Boolean(runtimeId) && (modelsLoading || modelsRuntime !== runtimeId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!agent) return;
    setName(agent.name ?? "");
    setDescription(agent.description ?? "");
    setInstructions(agent.instructions ?? "");
    setModel(agent.model ?? "");
    setMaxTasks(String(agent.max_concurrent_tasks ?? 6));
    setRuntimeId(agent.runtime_id ?? "");
    setError(null);
  }, [agent?.id]);

  const save = async () => {
    if (!agent) return;
    if (!name.trim()) {
      setError(t("AgentDetail.92"));
      return;
    }
    const limit = concurrency(maxTasks);
    if (limit == null) return setError(t("TeamOps.limitRange"));
    setBusy(true);
    setError(null);
    const result = await api({
      method: "PUT",
      path: `/api/agents/${agent.id}`,
      body: {
        name: name.trim(),
        description: description.trim(),
        instructions,
        model: model.trim() === agent.model ? undefined : model.trim(),
        max_concurrent_tasks: limit,
        runtime_id: runtimeId && runtimeId !== agent.runtime_id ? runtimeId : undefined,
      },
    });
    setBusy(false);
    if (result.ok) onSaved();
    else setError(result.error ?? t("AgentDetail.64"));
  };

  return (
    <Modal title={t("AgentDetail.94")} icon={<Icon name="Pencil" size={16} color={ui.c.muted} />} open={Boolean(agent)} onOpenChange={(next) => !next && onClose()}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} placeholder={t("AgentDetail.96")} />
          <Field ui={ui} label={t("AgentDetail.97")} value={description} onChangeText={setDescription} maxLength={255} multiline placeholder={t("AgentDetail.98")} />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("AgentDetail.99")}</Text>
            {modelsPending ? <Text style={ui.s.tiny}>{t("bits.4")}</Text> : null}
            {currentModels.length > 0 ? (
              <Select
                ui={ui}
                value={model || null}
                placeholder={t("AgentDetail.101")}
                onChange={setModel}
                options={[
                  ...currentModels.map((m) => ({ value: m.id, label: m.label })),
                  ...(model && !currentModels.some((m) => m.id === model) ? [{ value: model, label: model }] : []),
                ]}
              />
            ) : !modelsPending ? (
              <Field ui={ui} label="" value={model} onChangeText={setModel} placeholder={t("AgentDetail.100")} hint={t("AgentDetail.101")} />
            ) : null}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("AgentDetail.102")}</Text>
            <Select
              ui={ui}
              value={maxTasks}
              searchable={false}
              onChange={setMaxTasks}
              options={[...new Set([...CONCURRENCY_OPTIONS, maxTasks].filter(Boolean))].map((value) => ({ value, label: value }))}
            />
            <Text style={ui.s.tiny}>{t("TeamOps.limitRange")}</Text>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("AgentDetail.16")}</Text>
            <Select
              ui={ui}
              value={runtimeId || null}
              placeholder={t("AgentDetail.108")}
              onChange={setRuntimeId}
              options={[
                ...(!agent?.runtime_id ? [{ value: "", label: t("AgentDetail.108") }] : []),
                ...runtimes.map((runtime) => ({ value: runtime.id, label: runtime.custom_name || runtime.name })),
              ]}
            />
          </View>
          <Field ui={ui} label={t("AgentDetail.31")} value={instructions} onChangeText={setInstructions} multiline placeholder={t("AgentDetail.110")} hint={t("AgentDetail.111")} />
          {error ? <ErrorNote ui={ui} message={error} /> : null}
        </ScrollView>
        <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
          <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
          <Confirm ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={!name.trim()}
            message={t("TeamOps.saveAgent", { a: agent?.name ?? "" })} onPress={save} />
        </View>
      </Modal.Content>
    </Modal>
  );
}

