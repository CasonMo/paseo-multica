import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { asList, asRecord, usePagedQuery, useQuery, type ApiFn } from "../../data/api";
import {
  Btn,
  Card,
  Chips,
  Divider,
  Empty,
  ErrorNote,
  Field,
  IconBtn,
  LoadingRow,
  LoadMore,
  nearBottom,
  Tag,
  useUi,
  type Ui,
  Select } from "../../ui/bits";
import { Confirm, useTeamWrite } from "./Controls";
import { localTimezone, timezoneOptions } from "../../data/presets";
import { CronSelect } from "../../ui/CronSelect";
import { EVENT_LABELS, redacted } from "./logic";
import { Collaborators, Deliveries, type Collaborator, type Pilot } from "./Autopilot";
import { useWorkbench, type WorkbenchValue } from "../../app/context";
import { fmtDateTime, relTime, type Agent, type Autopilot, type Squad } from "../../data/model";

const RUN_STATUS: Record<string, { label: string; tone: "success" | "danger" | "muted" | "warning" | "accent" }> = {
  issue_created: { label: "Automation.1", tone: "accent" },
  running: { label: "AgentDetail.10", tone: "accent" },
  completed: { label: "AgentDetail.6", tone: "success" },
  failed: { label: "AgentDetail.7", tone: "danger" },
  skipped: { label: "Automation.5", tone: "warning" },
};

const TRIGGER_LABEL: Record<string, string> = { schedule: "Automation.6", webhook: "Automation.133", api: "Automation.134" };

function automationStatus(status: string) {
  return t(status === "active" ? "AgentDetail.10" : status === "paused" ? "Nav.43" : status === "archived" ? "AgentDetail.28" : "AgentDetail.57");
}

export type Filter = "all" | "active" | "paused";

interface AutopilotTrigger {
  id: string;
  kind: string;
  enabled: boolean;
  cron_expression?: string | null;
  timezone?: string | null;
  next_run_at?: string | null;
  provider?: string | null;
  event_filters?: { event: string; actions?: string[]; conditions?: unknown[] }[];
  has_signing_secret?: boolean;
  label?: string | null;
  last_fired_at?: string | null;
}

export function AutomationPage({ initialFilter }: { initialFilter?: Filter }) {
  const ctx = useWorkbench();
  const { theme, compact, api, workspaceId, toast, navigate } = ctx;
  const ui = useUi(theme, compact);
  const key = ctx.scopeKey;
  const [filter, setFilter] = useState<Filter>(initialFilter ?? "all");
  const [createOpen, setCreateOpen] = useState(false);
  const [runsFor, setRunsFor] = useState<Autopilot | null>(null);
  const [detailFor, setDetailFor] = useState<Autopilot | null>(null);
  const [editFor, setEditFor] = useState<Autopilot | null>(null);
  const [deleteFor, setDeleteFor] = useState<Autopilot | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = usePagedQuery<Autopilot>(api, "/api/autopilots", { pageSize: 30 }, key, "autopilots");
  const agentsQuery = useQuery(api, "/api/agents", { query: { limit: 50 }, select: (data) => asList<Agent>(data, "agents") }, key);
  const squadsQuery = useQuery(api, "/api/squads", { query: { limit: 50 }, select: (data) => asList<Squad>(data, "squads") }, key);
  const usageQuery = useQuery(
    api,
    "/api/autopilots/usage",
    { select: (data) => asRecord(data) },
    key,
  );
  const agents = agentsQuery.data ?? [];
  const squads = squadsQuery.data ?? [];
  const usage = usageQuery.data;
  const quotaUsed = typeof usage?.used === "number" ? usage.used : null;
  const quotaLimit = typeof usage?.limit === "number" ? usage.limit : null;

  const nameOf = (item: Autopilot) => {
    if (item.assignee_type === "squad") return squads.find((s) => s.id === item.assignee_id)?.name ?? t("Nav.36");
    return agents.find((a) => a.id === item.assignee_id)?.name ?? t("AgentDetail.23");
  };

  const list = useMemo(
    () => query.items.filter((item) => filter === "all" || item.status === filter),
    [query.items, filter],
  );

  const counts = useMemo(() => {
    const all = query.items;
    return {
      all: query.total,
      active: all.filter((item) => item.status === "active").length,
      paused: all.filter((item) => item.status === "paused").length,
    };
  }, [query.items, query.total]);

  const refreshAll = () => {
    query.refresh();
    usageQuery.refresh();

  };

  const trigger = async (item: Autopilot) => {
    if (busyId || item.can_write !== true || item.status !== "active") return;
    setBusyId(item.id);
    const result = await api({ method: "POST", path: `/api/autopilots/${item.id}/trigger` });
    setBusyId(null);
    if (result.ok) {
      toast.show(t("Automation.9"), { variant: "success" });
      refreshAll();
    } else toast.error(result.error ?? t("Automation.10"));
  };

  const toggle = async (item: Autopilot) => {
    if (busyId || item.can_write !== true || !["active", "paused"].includes(item.status)) return;
    const next = item.status === "active" ? "paused" : "active";
    setBusyId(item.id);
    const result = await api({ method: "PATCH", path: `/api/autopilots/${item.id}`, body: { status: next } });
    setBusyId(null);
    if (result.ok) {
      toast.show(next === "active" ? t("Automation.11") : t("Nav.43"), { variant: "success" });
      refreshAll();
    } else toast.error(result.error ?? t("Automation.13"));
  };

  const remove = async () => {
    if (!deleteFor || busyId || deleteFor.can_write !== true) return;
    setBusyId(deleteFor.id);
    const result = await api({ method: "DELETE", path: `/api/autopilots/${deleteFor.id}` });
    setBusyId(null);
    if (result.ok) {
      toast.show(t("Automation.14"), { variant: "success" });
      if (detailFor?.id === deleteFor.id) setDetailFor(null);
      setDeleteFor(null);
      refreshAll();
    } else toast.error(result.error ?? t("Automation.15"));
  };

  return (
    <ScrollView
      contentContainerStyle={{ padding: compact ? 12 : 20, gap: 12, paddingBottom: 40 }}
      onScroll={(e) => {
        if (nearBottom(e)) query.loadMore();
      }}
      scrollEventThrottle={200}
    >
      <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
        <View style={ui.s.grow}>
          <Text style={ui.s.title}>{t("Nav.6")}</Text>
          <Text style={ui.s.muted}>{t("Automation.17")}</Text>
        </View>
        <Btn ui={ui} label={t("Nav.10")} icon="Plus" tone="primary" onPress={() => setCreateOpen(true)} />
        <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} busy={query.loadingMore} onPress={refreshAll} />
      </View>

      {quotaUsed !== null && quotaLimit !== null ? (
        <Card ui={ui} style={{ gap: 6 }}>
          <View style={[ui.s.row, { gap: 8 }]}>
            <Icon name="Gauge" size={14} color={ui.c.muted} />
            <Text style={ui.s.label}>{t("Automation.20")}</Text>
            <View style={ui.s.grow} />
            <Text style={ui.s.tiny}>
              {quotaUsed} / {quotaLimit}
            </Text>
          </View>
          {typeof usage?.reset_at === "string" ? <Text style={ui.s.tiny}>{t("TeamOps.resetAt", { a: fmtDateTime(usage.reset_at) })}</Text> : null}
          <View style={{ height: 6, borderRadius: 3, backgroundColor: ui.c.surface2, overflow: "hidden" }}>
            <View
              style={{
                height: 6,
                width: `${Math.min(100, Math.round((quotaUsed / Math.max(quotaLimit, 1)) * 100))}%`,
                backgroundColor: ui.c.accent,
              }}
            />
          </View>
        </Card>
      ) : null}

      <Chips<Filter>
        ui={ui}
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: t("Automation.21", { a: counts.all }) },
          { value: "active", label: t("Automation.22", { a: counts.active }) },
          { value: "paused", label: t("Automation.23", { a: counts.paused }) },
        ]}
      />

      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {query.loading && query.items.length === 0 ? <LoadingRow ui={ui} /> : null}
      {!query.loading && list.length === 0 ? (
        <Card ui={ui} padded={false}>
          <Empty
            ui={ui}
            icon="Bot"
            title={counts.all === 0 ? t("Automation.24") : t("Automation.25")}
            description={
              counts.all === 0
                ? t("Automation.26")
                : t("Automation.27")
            }
            action={
              counts.all === 0 ? (
                <Btn ui={ui} label={t("Automation.28")} icon="Plus" tone="primary" onPress={() => setCreateOpen(true)} />
              ) : undefined
            }
          />
        </Card>
      ) : null}

      <View style={{ flexDirection: compact ? "column" : "row", flexWrap: "wrap", gap: 12 }}>
        {list.map((item) => (
          <Card
            key={item.id}
            ui={ui}
            style={{ width: compact ? "100%" : "48%", gap: 10, minWidth: compact ? undefined : 300 }}
          >
            <View style={[ui.s.rowTop, { gap: 10 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Automation.29", { a: item.title })}
                onPress={() => setDetailFor(item)}
                style={({ pressed }) => [{ flex: 1, gap: 4 }, pressed && ui.s.pressed]}
              >
                <Text style={[ui.s.body, { fontWeight: "600" }]}>{item.title}</Text>
                <Text numberOfLines={2} style={ui.s.muted}>
                  {item.description || t("Automation.30")}
                </Text>
              </Pressable>
              <Tag
                ui={ui}
                label={automationStatus(item.status)}
                tone={item.status === "active" ? "success" : item.status === "paused" ? "warning" : "muted"}
                icon={item.status === "active" ? "Radio" : "Pause"}
              />
            </View>

            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              <Tag ui={ui} label={nameOf(item)} icon={item.assignee_type === "squad" ? "Users" : "Bot"} />
              <Tag
                ui={ui}
                label={item.execution_mode === "create_issue" ? t("Automation.33") : t("Automation.34")}
                tone="muted"
                icon={item.execution_mode === "create_issue" ? "ListTodo" : "Play"}
              />
              {(item.trigger_kinds ?? []).map((kind) => (
                <Tag key={kind} ui={ui} label={t(Object.hasOwn(TRIGGER_LABEL, kind) ? TRIGGER_LABEL[kind] : "AgentDetail.57")} tone="accent" icon="Zap" />
              ))}
            </View>

            <View style={{ gap: 3 }}>
              <View style={[ui.s.row, { justifyContent: "space-between" }]}>
                <Text style={ui.s.tiny}>{t("Automation.35")}</Text>
                <Text style={ui.s.tiny}>{item.next_run_at ? fmtDateTime(item.next_run_at) : "—"}</Text>
              </View>
              <View style={[ui.s.row, { justifyContent: "space-between" }]}>
                <Text style={ui.s.tiny}>{t("Automation.36")}</Text>
                <Text style={ui.s.tiny}>
                  {item.last_run_status ? t(RUN_STATUS[item.last_run_status]?.label ?? "AgentDetail.57") : "—"}
                  {item.last_run_at ? ` · ${relTime(item.last_run_at)}` : ""}
                </Text>
              </View>
            </View>

            <View style={[ui.s.row, { gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }]}>
              <Btn ui={ui} label={t("IssueDetail.78")} icon="Zap" onPress={() => setDetailFor(item)} />
              {item.can_write === true ? (
                <>
                  {redacted(item, "title", "description", "assignee_id", "assignee_type") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                    <IconBtn ui={ui} icon="Pencil" label={t("Automation.37")} onPress={() => setEditFor(item)} />}
                  <IconBtn ui={ui} icon="Trash2" label={t("Automation.38")} color={ui.c.danger} onPress={() => setDeleteFor(item)} />
                  {item.status === "active" || item.status === "paused" ? (
                    <Confirm ui={ui} label={item.status === "active" ? t("Automation.40") : t("Chat.resume")}
                      icon={item.status === "active" ? "Pause" : "Play"} busy={busyId === item.id} disabled={Boolean(busyId)}
                      message={t("TeamOps.actionConfirm", { a: t(item.status === "active" ? "Automation.40" : "Chat.resume"), b: item.title })}
                      onPress={() => toggle(item)} />
                  ) : null}
                  {item.status === "active" ? (
                    <Confirm ui={ui} label={t("Automation.42")} icon="Play" tone="primary" busy={busyId === item.id}
                      disabled={Boolean(busyId)} message={t("TeamOps.runConfirm", { a: item.title })} onPress={() => trigger(item)} />
                  ) : null}
                </>
              ) : <Tag ui={ui} label={t("TeamOps.readOnly")} />}
            </View>
          </Card>
        ))}
      </View>
      <LoadMore
        ui={ui}
        loaded={query.items.length}
        total={query.total}
        hasMore={query.hasMore}
        loadingMore={query.loadingMore}
        loading={query.loading}
        onLoadMore={query.loadMore}
      />

      <CreateAutopilotModal
        ui={ui}
        api={api}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        agents={agents}
        squads={squads}
        onCreate={async (body, kind, schedule, label) => {
          const result = await api({ method: "POST", path: "/api/autopilots", body });
          if (!result.ok) {
            toast.error(result.error ?? t("SettingsSections.18"));
            return false;
          }
          const created = asRecord(result.data);
          const autopilot = asRecord(created.autopilot);
          const id = String(created.id ?? autopilot.id ?? "");
          if (id) {
            const triggerResult = await api({
              method: "POST",
              path: `/api/autopilots/${id}/triggers`,
              body:
                kind === "webhook"
                  ? { kind: "webhook", label }
                  : { kind: "schedule", label, cron_expression: schedule.cron.trim(), timezone: schedule.timezone },
            });
            if (!triggerResult.ok) toast.error(t("TeamOps.partialCreate"));
            else toast.show(t("Automation.45"), { variant: "success" });
          } else toast.error(t("TeamOps.partialCreate"));
          setCreateOpen(false);
          refreshAll();
          return true;
        }}
      />

      <AutopilotDetailModal
        key={detailFor?.id}
        ui={ui}
        api={api}
        autopilot={detailFor}
        workspaceId={workspaceId}

        toast={toast}
        onClose={() => setDetailFor(null)}
        onEdit={setEditFor}
        onDelete={setDeleteFor}
        onChanged={refreshAll}
        onRuns={() => {
          if (detailFor) setRunsFor(detailFor);
        }}
      />

      <EditAutopilotModal
        ui={ui}
        api={api}
        autopilot={editFor}
        agents={agents}
        squads={squads}
        onClose={() => setEditFor(null)}
        onSaved={() => {
          setEditFor(null);
          refreshAll();
          toast.show(t("Automation.46"), { variant: "success" });
        }}
        onError={(message) => toast.error(message)}
      />

      <Modal
        title={t("Automation.38")}
        icon={<Icon name="Trash2" size={16} color={ui.c.danger} />}
        open={Boolean(deleteFor)}
        onOpenChange={(next) => !next && setDeleteFor(null)}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>
              {t("Automation.48")}{deleteFor?.title ?? ""}{t("Automation.49")}
            </Text>
            <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end" }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setDeleteFor(null)} />
              <Btn ui={ui} label={t("SquadDetail.21")} icon="Trash2" tone="danger" busy={busyId === deleteFor?.id} onPress={() => void remove()} />
            </View>
          </View>
        </Modal.Content>
      </Modal>

      <RunsModal ui={ui} item={runsFor} onClose={() => setRunsFor(null)} onOpenIssue={(id) => navigate("issue", { id })} />
    </ScrollView>
  );
}

function CreateAutopilotModal({
  ui,
  api,
  open,
  onClose,
  agents,
  squads,
  onCreate,
}: {
  ui: Ui;
  api: ApiFn;
  open: boolean;
  onClose(): void;
  agents: Agent[];
  squads: Squad[];
  onCreate(body: Record<string, unknown>, kind: "schedule" | "webhook", schedule: { cron: string; timezone: string }, label?: string): Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"create_issue" | "run_only">("create_issue");
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<"schedule" | "webhook">("schedule");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [timezone, setTimezone] = useState(() => localTimezone());
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targets = [
    ...agents.map((agent) => ({ id: agent.id, name: agent.name, kind: "agent" as const, avatar: agent.avatar_url })),
    ...squads.map((squad) => ({ id: squad.id, name: squad.name, kind: "squad" as const, avatar: squad.avatar_url })),
  ];

  return (
    <Modal title={t("Automation.28")} icon={<Icon name="Bot" size={16} color={ui.c.muted} />} open={open} onOpenChange={(next) => !next && onClose()}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={title} onChangeText={setTitle} placeholder={t("Automation.54")} />
          <Field ui={ui} label={t("AgentDetail.97")} value={description} onChangeText={setDescription} multiline placeholder={t("Automation.56")} />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.57")}</Text>
            <Select<"create_issue" | "run_only">
              ui={ui}
              value={mode}
              onChange={setMode}
              searchable={false}
              options={[
                { value: "create_issue", label: t("Automation.58"), icon: "ListTodo" },
                { value: "run_only", label: t("Automation.34"), icon: "Play" },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.60")}</Text>
            {targets.length === 0 ? (
              <Text style={ui.s.muted}>{t("Automation.61")}</Text>
            ) : (
              <Select
                ui={ui}
                value={target || null}
                placeholder={t("Automation.60")}
                onChange={setTarget}
                options={targets.map((item) => ({ value: `${item.kind}:${item.id}`, label: item.name, icon: item.kind === "squad" ? "Users" : "Bot" }))}
              />
            )}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.65")}</Text>
            <Select<"schedule" | "webhook">
              ui={ui}
              value={kind}
              onChange={setKind}
              searchable={false}
              options={[
                { value: "schedule", label: t("Automation.6"), icon: "Clock" },
                { value: "webhook", label: t("Automation.133"), icon: "Webhook" },
              ]}
            />
          </View>
          {kind === "schedule" ? (
            <>
              <CronSelect
                ui={ui}
                label={t("Automation.67")}
                value={cron}
                onChange={setCron}
                hint={t("Automation.68")}
              />
              <View style={{ gap: 6 }}>
                <Text style={ui.s.label}>{t("Automation.69")}</Text>
                <Select ui={ui} value={timezone} onChange={setTimezone}
                  options={timezoneOptions(timezone).map((tz) => ({ value: tz, label: tz }))} />
              </View>
              <CronPreview ui={ui} api={api} cron={cron} timezone={timezone} />
            </>
          ) : (
            <Text style={ui.s.muted}>{t("TeamOps.webhookHint")}</Text>
          )}
          <Field ui={ui} label={t("Automation.71")} value={label} onChangeText={setLabel} placeholder={t("Automation.72")} />
          {error ? <ErrorNote ui={ui} message={error} /> : null}
        </ScrollView>
        <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
          <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
          <Confirm
            ui={ui}
            label={t("SettingsSections.30")}
            tone="primary"
            busy={busy}
            disabled={!title.trim() || !target || (kind === "schedule" && !cron.trim())}
            message={t("TeamOps.createAutomation", { a: title.trim(), b: t(TRIGGER_LABEL[kind]) })}
            onPress={async () => {
              if (!title.trim()) return setError(t("AgentDetail.92"));
              if (!target) return setError(t("Automation.76"));
              if (kind === "schedule" && cron.trim() === "") return setError(t("Automation.77"));
              const [targetKind, id] = target.split(":");
              setBusy(true);
              setError(null);
              const done = await onCreate(
                {
                  title: title.trim(),
                  description: description.trim() || undefined,
                  assignee_type: targetKind,
                  assignee_id: id,
                  execution_mode: mode,
                },
                kind,
                { cron, timezone },
                label.trim() || undefined,
              );
              setBusy(false);
              if (done) {
                setTitle("");
                setDescription("");
                setTarget("");
                setLabel("");
              }
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}

function CronPreview({ ui, api, cron, timezone }: { ui: Ui; api: ApiFn; cron: string; timezone: string }) {
  const [debounced, setDebounced] = useState(cron.trim());
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(cron.trim()), 600);
    return () => clearTimeout(timer);
  }, [cron]);
  const query = useQuery(
    api,
    debounced ? "/api/autopilots/cron-preview" : null,
    { query: { expr: debounced, tz: timezone }, select: (data) => asList<string>(data, "next_runs") },
    `${debounced}|${timezone}`,
  );
  const next = query.data ?? [];
  if (!debounced) return null;
  if (query.error) return <Text style={[ui.s.tiny, { color: ui.c.danger }]}>{query.error}</Text>;
  if (next.length === 0) return null;
  return (
    <View style={{ gap: 3 }}>
      <Text style={ui.s.label}>{t("Automation.78")}</Text>
      {next.slice(0, 3).map((value) => (
        <Text key={value} style={ui.s.tiny}>
          {fmtDateTime(value)} · {relTime(value)}
        </Text>
      ))}
    </View>
  );
}

function AutopilotDetailModal({
  ui,
  api,
  autopilot,
  workspaceId,
  toast,
  onClose,
  onEdit,
  onDelete,
  onChanged,
  onRuns,
}: {
  ui: Ui;
  api: ApiFn;
  autopilot: Autopilot | null;
  workspaceId: string | null;
  toast: WorkbenchValue["toast"];
  onClose(): void;
  onEdit(item: Autopilot): void;
  onDelete(item: Autopilot): void;
  onChanged(): void;
  onRuns(): void;
}) {
  const query = useQuery(
    api,
    autopilot ? `/api/autopilots/${autopilot.id}` : null,
    {
      select: (data) => {
        const record = asRecord(data);
        return {
          autopilot: asRecord(record.autopilot) as unknown as Pilot,
          collaborators: asList<Collaborator>(record, "collaborators"),
          triggers: asList<AutopilotTrigger>(record, "triggers"),
        };
      },
    },
    `${workspaceId}:${autopilot?.id ?? ""}`,
  );
  const triggers = query.data?.triggers ?? [];
  const live = query.data?.autopilot;
  const [tab, setTab] = useState<"triggers" | "deliveries" | "permissions">("triggers");
  const [editing, setEditing] = useState<AutopilotTrigger | null>(null);
  const { busy, write } = useTeamWrite();
  const afterChange = () => {
    setEditing(null);
    query.refresh();
    onChanged();
  };
  const path = `/api/autopilots/${autopilot?.id}/triggers`;
  const editable = live?.can_write === true;
  return (
    <Modal
      title={autopilot ? t("Automation.88", { a: autopilot.title }) : t("Automation.39")}
      icon={<Icon name="Zap" size={16} color={ui.c.muted} />}
      open={Boolean(autopilot)}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12 }}>
          {query.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={query.refresh} /> :
            !live || !live.id || live.id !== autopilot?.id ? <LoadingRow ui={ui} /> : (
            <>
              <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                <Tag ui={ui} label={automationStatus(live.status)} />
                <Tag ui={ui} label={live.execution_mode === "create_issue" ? t("Automation.33") : t("Automation.34")} />
                <Tag ui={ui} label={live.next_run_at ? t("Automation.94", { a: fmtDateTime(live.next_run_at) }) : t("Automation.95")} icon="Clock" />
                {!editable ? <Tag ui={ui} label={t("TeamOps.readOnly")} /> : null}
              </View>
              <Chips<"triggers" | "deliveries" | "permissions"> ui={ui} value={tab} onChange={setTab} options={[
                { value: "triggers", label: t("Automation.39") },
                { value: "deliveries", label: t("TeamOps.deliveries") },
                { value: "permissions", label: t("TeamOps.collaborators") },
              ]} />
              {tab === "deliveries" ? (
                <Deliveries ui={ui} pilot={live} triggers={triggers} onChanged={afterChange} />
              ) : tab === "permissions" ? (
                <Collaborators ui={ui} pilot={live} collaborators={query.data?.collaborators ?? []} onChanged={afterChange} />
              ) : (
                <>
                  {!triggers.length ? <Text style={ui.s.muted}>{t("Automation.97")}</Text> : null}
                  {triggers.map(item => {
                    const itemPath = path + "/" + item.id;
                    const schedule = item.kind === "schedule";
                    const name = item.label || item.cron_expression || t(TRIGGER_LABEL[item.kind] ?? "AgentDetail.57");
                    return (
                      <Card ui={ui} key={item.id} style={{ gap: 6 }}>
                        <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                          <Tag ui={ui} label={t(TRIGGER_LABEL[item.kind] ?? "AgentDetail.57")} tone="accent" />
                          <Text style={[ui.s.body, ui.s.grow]}>{name}</Text>
                          {!item.enabled ? <Tag ui={ui} label={t("AgentDetail.48")} /> : null}
                        </View>
                        {schedule ? (
                          <Text style={ui.s.tiny}>
                            {item.cron_expression} · {item.timezone || "UTC"}
                            {item.next_run_at ? t("Automation.102", { a: fmtDateTime(item.next_run_at) }) : ""}
                          </Text>
                        ) : item.kind === "webhook" ? (
                          <>
                            <Text style={ui.s.tiny}>{t("TeamOps.webhookHint")}</Text>
                            {item.has_signing_secret ? <Tag ui={ui} label={t("Automation.107")} tone="success" /> : null}
                          </>
                        ) : null}
                        {item.last_fired_at ? <Text style={ui.s.tiny}>{t("Automation.103", { a: relTime(item.last_fired_at) })}</Text> : null}
                        {editable ? (
                          <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                            {redacted(item, "label", "cron_expression", "timezone") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                              item.kind !== "api" ? <Btn ui={ui} label={t("AgentDetail.33")} disabled={busy} onPress={() => setEditing(item)} /> : null}
                            <Confirm ui={ui} label={item.enabled ? t("Automation.99") : t("Automation.100")} disabled={busy}
                              message={t("TeamOps.actionConfirm", { a: t(item.enabled ? "Automation.99" : "Automation.100"), b: name })}
                              onPress={() => write({ method: "PATCH", path: itemPath, body: { enabled: !item.enabled } }, afterChange)} />
                            <Confirm ui={ui} label={t("Automation.101")} disabled={busy} tone="danger"
                              message={t("TeamOps.deleteTrigger", { a: name })}
                              onPress={() => write({ method: "DELETE", path: itemPath }, afterChange)} />
                          </View>
                        ) : null}
                        {editable && editing?.id === item.id ? (
                          <TriggerEditor ui={ui} api={api} path={itemPath} trigger={editing} cancel={() => setEditing(null)} done={afterChange} />
                        ) : null}
                      </Card>
                    );
                  })}
                  {editable && !editing ? <TriggerEditor ui={ui} api={api} path={path} done={afterChange} /> : null}
                </>
              )}
              <Divider ui={ui} />
              <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
                <Btn ui={ui} label={t("Execution.31")} icon="History" onPress={onRuns} />
                {editable ? (
                  <>
                    {redacted(live, "title", "description", "assignee_id", "assignee_type") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                      <Btn ui={ui} label={t("AgentDetail.33")} icon="Pencil" onPress={() => onEdit(live)} />}
                    <Btn ui={ui} label={t("Automation.38")} icon="Trash2" tone="danger" onPress={() => onDelete(live)} />
                  </>
                ) : null}
              </View>
            </>
          )}
          {live?.last_run_at ? (
            <Text style={ui.s.tiny}>
              {t("Automation.36")} {relTime(live.last_run_at)}
              {live.last_run_status ? ` · ${t(RUN_STATUS[live.last_run_status]?.label ?? "AgentDetail.57")}` : ""}
            </Text>
          ) : null}
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

function EditAutopilotModal({
  ui,
  api,
  autopilot,
  agents,
  squads,
  onClose,
  onSaved,
  onError,
}: {
  ui: Ui;
  api: ApiFn;
  autopilot: Autopilot | null;
  agents: Agent[];
  squads: Squad[];
  onClose(): void;
  onSaved(): void;
  onError(message: string): void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"create_issue" | "run_only">("create_issue");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!autopilot) return;
    setTitle(autopilot.title ?? "");
    setDescription(autopilot.description ?? "");
    setMode(autopilot.execution_mode === "run_only" ? "run_only" : "create_issue");
    setTarget(autopilot.assignee_id ? `${autopilot.assignee_type}:${autopilot.assignee_id}` : "");
  }, [autopilot?.id]);

  const targets = [
    ...agents.map((agent) => ({ id: agent.id, name: agent.name, kind: "agent" as const, avatar: agent.avatar_url })),
    ...squads.map((squad) => ({ id: squad.id, name: squad.name, kind: "squad" as const, avatar: squad.avatar_url })),
  ];

  const save = async () => {
    if (autopilot?.can_write !== true || busy) return;
    if (!title.trim()) {
      onError(t("AgentDetail.92"));
      return;
    }
    const [kind, id] = target.split(":");
    setBusy(true);
    const result = await api({
      method: "PATCH",
      path: `/api/autopilots/${autopilot.id}`,
      body: {
        title: title.trim(),
        description: description.trim() || null,
        execution_mode: autopilot.execution_mode === "chat_turn" ? undefined : mode,
        ...(kind && id ? { assignee_type: kind, assignee_id: id } : {}),
      },
    });
    setBusy(false);
    if (result.ok) onSaved();
    else onError(result.error ?? t("AgentDetail.64"));
  };

  return (
    <Modal
      title={t("Automation.37")}
      icon={<Icon name="Pencil" size={16} color={ui.c.muted} />}
      open={Boolean(autopilot)}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={title} onChangeText={setTitle} />
          <Field ui={ui} label={t("AgentDetail.97")} value={description} onChangeText={setDescription} multiline />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.57")}</Text>
            <Select<"create_issue" | "run_only">
              ui={ui}
              value={mode}
              onChange={setMode}
              searchable={false}
              options={[
                { value: "create_issue", label: t("Automation.58"), icon: "ListTodo" },
                { value: "run_only", label: t("Automation.34"), icon: "Play" },
              ]}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.60")}</Text>
            <Select
              ui={ui}
              value={target || null}
              placeholder={t("Automation.60")}
              onChange={setTarget}
              options={targets.map((item) => ({ value: `${item.kind}:${item.id}`, label: item.name, icon: item.kind === "squad" ? "Users" : "Bot" }))}
            />
          </View>
        </ScrollView>
        <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
          <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
          <Confirm ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={!title.trim()}
            message={t("TeamOps.saveAutomation", { a: autopilot?.title ?? "" })} onPress={save} />
        </View>
      </Modal.Content>
    </Modal>
  );
}

function RunsModal({
  ui,
  item,
  onClose,
  onOpenIssue,
}: {
  ui: Ui;
  item: Autopilot | null;
  onClose(): void;
  onOpenIssue(id: string): void;
}) {
  const ctx = useWorkbench();
  const query = usePagedQuery<Record<string, unknown>>(
    ctx.api,
    item ? `/api/autopilots/${item.id}/runs` : null,
    { pageSize: 20 },
    item?.id,
    "runs",
  );
  return (
    <Modal title={item ? t("Automation.129", { a: item.title }) : t("Execution.31")} open={Boolean(item)} onOpenChange={(next) => !next && onClose()}>
      <Modal.Content>
        {query.loading && query.items.length === 0 ? <LoadingRow ui={ui} /> : null}
        {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
        {!query.loading && query.items.length === 0 ? (
          <Empty ui={ui} icon="History" title={t("Automation.131")} description={t("Automation.132")} />
        ) : null}
        <ScrollView
          style={{ maxHeight: 420 }}
          contentContainerStyle={{ gap: 6 }}
          onScroll={(e) => {
            if (nearBottom(e, 120)) query.loadMore();
          }}
          scrollEventThrottle={200}
        >
          {query.items.map((run) => {
            const status = String(run.status ?? "");
            const runMeta = RUN_STATUS[status];
            const meta = runMeta?.label ? { ...runMeta, label: t(runMeta.label) } : { label: t("AgentDetail.57"), tone: "muted" as const };
            const issueId = typeof run.issue_id === "string" ? run.issue_id : null;
            return (
              <View
                key={String(run.id)}
                style={[ui.s.row, { gap: 8, padding: 9, borderRadius: 9, backgroundColor: ui.c.surface0 }]}
              >
                <Tag ui={ui} label={meta.label} tone={meta.tone} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={ui.s.tiny}>{fmtDateTime(String(run.triggered_at ?? ""))}</Text>
                  {run.failure_reason ? (
                    <Text numberOfLines={2} style={[ui.s.tiny, { color: ui.c.danger }]}>
                      {String(run.failure_reason)}
                    </Text>
                  ) : null}
                </View>
                <Text style={ui.s.tiny}>{String(run.source ?? "")}</Text>
                {issueId ? (
                  <Btn ui={ui} label={t("AgentDetail.3")} onPress={() => { onClose(); onOpenIssue(issueId); }} />
                ) : null}
              </View>
            );
          })}
        </ScrollView>
        <LoadMore
          ui={ui}
          loaded={query.items.length}
          total={query.total}
          hasMore={query.hasMore}
          loadingMore={query.loadingMore}
        loading={query.loading}
          onLoadMore={query.loadMore}
        />
      </Modal.Content>
    </Modal>
  );
}

function TriggerEditor({ ui, api, path, trigger, cancel, done }: {
  ui: Ui;
  api: ApiFn;
  path: string;
  trigger?: AutopilotTrigger;
  cancel?(): void;
  done(): void;
}) {
  const [kind, setKind] = useState(trigger?.kind ?? "schedule");
  const [cron, setCron] = useState(trigger?.cron_expression ?? "0 9 * * 1-5");
  const [timezone, setTimezone] = useState(() => trigger?.timezone || localTimezone());
  const [label, setLabel] = useState(trigger?.label ?? "");
  const [provider, setProvider] = useState(trigger?.provider || "generic");
  const filters = trigger?.event_filters ?? [];
  const complex = filters.some(filter => filter.actions?.length || filter.conditions?.length || redacted(filter, "event"));
  const [events, setEvents] = useState(filters.map(filter => filter.event).join(", "));
  const { busy, write } = useTeamWrite();
  const names = [...new Set(events.split(",").map(name => name.trim()).filter(Boolean))];
  const eventLabel = (name: string) => Object.hasOwn(EVENT_LABELS, name) ? t(EVENT_LABELS[name]) : name;
  const remainingEvents = [
    ...Object.keys(EVENT_LABELS),
    ...names.filter(name => !Object.hasOwn(EVENT_LABELS, name)),
  ].filter(name => !names.includes(name));
  const schedule = kind === "schedule";
  const invalid = schedule ? !cron.trim() : !complex && names.some(name => !/^[\w.-]+$/.test(name));
  const submit = () => write({
    method: trigger ? "PATCH" : "POST", path,
    body: {
      ...(trigger ? {} : { kind }),
      label: label.trim(),
      ...(schedule ? { cron_expression: cron.trim(), timezone } : {
        provider: trigger ? undefined : provider,
        event_filters: complex ? undefined : names.map(event => ({ event })),
      }),
    },
  }, () => {
    setLabel("");
    setEvents("");
    done();
  });
  return (
    <View style={{ gap: 8 }}>
      {!trigger ? (
        <>
          <Text style={ui.s.label}>{t("Automation.108")}</Text>
          <Chips ui={ui} value={kind} onChange={setKind} options={[
            { value: "schedule", label: t("Automation.6") }, { value: "webhook", label: t("Automation.133") },
          ]} />
        </>
      ) : null}
      <Field ui={ui} label={t("Automation.71")} value={label} onChangeText={setLabel} maxLength={120} />
      {schedule ? (
        <>
          <CronSelect ui={ui} label={t("Automation.67")} value={cron} onChange={setCron} />
          <Select ui={ui} value={timezone} onChange={setTimezone}
            options={timezoneOptions(timezone).map(zone => ({ value: zone, label: zone }))} />
          <CronPreview ui={ui} api={api} cron={cron} timezone={timezone} />
        </>
      ) : (
        <>
          {!trigger ? <Chips ui={ui} value={provider} onChange={setProvider} options={[
            { value: "generic", label: t("TeamOps.generic") }, { value: "github", label: t("TeamOps.github") },
          ]} /> : null}
          {complex ? <Text style={ui.s.tiny}>{t("TeamOps.preserveFilters")}</Text> : (
            <View style={{ gap: 6 }}>
              <Text style={ui.s.label}>{t("TeamOps.events")}</Text>
              <Select
                ui={ui}
                value={null}
                placeholder={t("TeamOps.addEvent")}
                disabled={remainingEvents.length === 0}
                onChange={(next) => {
                  if (next && !names.includes(next)) setEvents([...names, next].join(", "));
                }}
                options={remainingEvents.map(name => ({ value: name, label: eventLabel(name) }))}
              />
              {names.length > 0 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {names.map(name => (
                    <Btn key={name} ui={ui} icon="X" label={eventLabel(name)}
                      onPress={() => setEvents(names.filter(item => item !== name).join(", "))} />
                  ))}
                </View>
              ) : null}
              <Text style={ui.s.tiny}>{t("TeamOps.eventsHint")}</Text>
            </View>
          )}
          <Text style={ui.s.tiny}>{t("TeamOps.webhookHint")}</Text>
        </>
      )}
      <View style={[ui.s.row, { justifyContent: "flex-end", gap: 6 }]}>
        {cancel ? <Btn ui={ui} label={t("AgentDetail.40")} onPress={cancel} disabled={busy} /> : null}
        <Confirm ui={ui} label={t(trigger ? "AgentDetail.72" : "Automation.108")} tone="primary" disabled={invalid} busy={busy}
          message={trigger ? t("TeamOps.saveTrigger") : t("TeamOps.addTriggerConfirm", { a: t(TRIGGER_LABEL[kind]) })} onPress={submit} />
      </View>
    </View>
  );
}
