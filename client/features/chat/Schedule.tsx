import { useState } from "react";
import { Text, View } from "react-native";
import { asList, useQuery } from "../../data/api";
import { Btn, Card, Chips, ErrorNote, Field, IconBtn, LoadingRow, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime } from "../../data/model";
import { useAction } from "../projects/useAction";
import { Confirm } from "../team/Controls";
import { projectSchedule, wakeupAction, wakeupTiming, type Session, type Wakeup } from "./chat";

const statusKeys: Record<string, string> = {
  active: "AgentDetail.47", cancelled: "AgentDetail.9", fired: "Chat.fired", failed: "AgentDetail.7",
  expired: "Chat.expired", completed: "AgentDetail.6", finished: "AgentDetail.6",
};

interface Props {
  ui: Ui;
  session: Session;
}

export function Schedule({ ui, session }: Props) {
  const { api, live, scopeKey, navigate } = useWorkbench();
  const [scope, setScope] = useState("session");
  const all = scope === "all";
  const path = all ? "/api/chat/my-wakeups" : `/api/chat/sessions/${session.id}/wakeups`;
  const query = useQuery(api, path, {
    pollMs: live ? 60000 : 20000, select: data => asList<Wakeup>(data, "wakeups"),
  }, scopeKey);
  return (
    <>
      <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
        <Chips ui={ui} value={scope} onChange={setScope} options={[
          { value: "session", label: t("Chat.thisChat") }, { value: "all", label: t("Chat.myWakeups") },
        ]} />
        <IconBtn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={query.refresh} busy={query.refreshing} />
      </View>
      {!all && session.is_project_main && session.status === "active" ? <ProjectSchedules ui={ui} session={session} /> : null}
      <Text style={ui.s.h2}>{t("Chat.wakeups")}</Text>
      <Text style={ui.s.muted}>{t("Chat.wakeupHint")}</Text>
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />
        : query.loading ? <LoadingRow ui={ui} />
        : !query.data?.length ? <Text style={ui.s.muted}>{t("Chat.noWakeups")}</Text> : null}
      {query.data?.map(item => item.chat_session_id === session.id ? (
        <WakeupCard key={item.id} ui={ui} item={item} readOnly={session.status === "archived"} />
      ) : all ? (
        <Card key={item.id} ui={ui} style={ui.s.gap8}>
          <Text style={ui.s.h3}>{item.title}</Text>
          <Text style={ui.s.muted}>{item.project_title || item.chat_session_title || t("Chat.10")} · {t(statusKeys[item.status] ?? "AgentDetail.57")}</Text>
          <Text style={ui.s.tiny}>{fmtDateTime(item.ended_at || item.next_eval_at)}</Text>
          <Btn ui={ui} label={t("Chat.openWakeups")} icon="ArrowRight" onPress={() =>
            navigate("chat", { sessionId: item.chat_session_id, tab: "schedule" })} />
        </Card>
      ) : null)}
    </>
  );
}

function WakeupCard({ ui, item, readOnly }: { ui: Ui; item: Wakeup; readOnly: boolean }) {
  const { run, busy, dialog } = useAction(ui);
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState("");
  const [seconds, setSeconds] = useState("");
  const path = `/api/chat/sessions/${item.chat_session_id}/wakeups/${item.id}`;
  const action = wakeupAction(item);
  const active = item.status === "active";
  const at = item.kind === "at";
  const interval = item.kind === "check";
  const timing = editing ? wakeupTiming(item.kind, when, seconds, Date.now(), item.interval_seconds) : null;
  const change = (operation: "fire" | "cancel" | "retry" | "restore", label: string) => run({
    request: { method: "POST", path: `${path}/${operation}` },
    confirm: { label, message: operation === "cancel" ? t("Chat.cancelWakeupConfirm", { a: item.title })
      : operation === "restore" ? t("Chat.restoreConfirm", { a: item.title }) : t("Chat.fireConfirm", { a: item.title }) },
  });
  return (
    <Card ui={ui} style={ui.s.gap8}>
      <View style={[ui.s.row, ui.s.gap8]}>
        <Text style={[ui.s.h3, ui.s.grow]}>{item.title}</Text>
        <Tag ui={ui} label={t(statusKeys[item.status] ?? "AgentDetail.57")} tone={active ? "accent" : "muted"} />
      </View>
      <Text style={ui.s.body}>{item.instruction}</Text>
      <Text style={ui.s.muted}>
        {at ? t("Chat.once") : interval ? t("Chat.every", { a: item.interval_seconds ?? 0 }) : t("Chat.condition")}
        {" · "}{fmtDateTime(item.ended_at || item.next_eval_at)}
      </Text>
      {active && !at ? <Text style={ui.s.tiny}>{t("Chat.expires", { a: fmtDateTime(item.expires_at) })}</Text> : null}
      {item.last_check_note ? <Text style={ui.s.tiny}>{item.last_check_note}</Text> : null}
      {!readOnly && active && editing ? (
        <>
          <Field ui={ui} label={at ? t("Chat.fireAt") : t("Chat.expireAt")} value={when} onChangeText={setWhen}
            maxLength={16} hint={at ? t("Chat.limitAt") : t("Chat.limitUntil")} />
          {interval ? <Field ui={ui} label={t("Chat.interval")} value={seconds} onChangeText={setSeconds} maxLength={6} /> : null}
          <View style={[ui.s.row, ui.s.gap8]}>
            <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setEditing(false)} />
            <Btn ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={!timing} onPress={() => timing && run({
              request: { method: "PATCH", path, body: timing }, done: () => setEditing(false),
              confirm: {
                label: t("Chat.reschedule"),
                message: t("Chat.rescheduleConfirm", { a: item.title, b: t(at ? "Chat.fireAt" : "Chat.expireAt"), c: when.trim() })
                  + (interval ? " · " + t("Chat.every", { a: seconds }) : ""),
              },
            })} />
          </View>
        </>
      ) : !readOnly && active ? (
        <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
          <Btn ui={ui} label={t("Chat.reschedule")} icon="Clock" disabled={busy} onPress={() => {
            setWhen(fmtDateTime(at ? item.fire_at : item.expires_at));
            setSeconds(String(item.interval_seconds ?? ""));
            setEditing(true);
          }} />
          <Btn ui={ui} label={t("Chat.fire")} disabled={busy} onPress={() => change("fire", t("Chat.fire"))} />
          <Btn ui={ui} label={t("Chat.cancelWakeup")} tone="danger" disabled={busy} onPress={() => change("cancel", t("Chat.cancelWakeup"))} />
        </View>
      ) : !readOnly && action ? (
        <Btn ui={ui} busy={busy} label={action === "restore" ? t("AgentDetail.34") : t("bits.5")}
          onPress={() => change(action, action === "restore" ? t("AgentDetail.34") : t("bits.5"))} />
      ) : null}
      {dialog}
    </Card>
  );
}

interface ScheduleEntry {
  id: string;
  title: string;
  target_chat_session_id?: string;
  status: string;
  next_run_at?: string;
  can_write?: boolean;
  schedules?: { cron_expression: string; timezone: string }[];
}

function ProjectSchedules({ ui, session }: Props) {
  const { api, scopeKey, navigate } = useWorkbench();
  const { busy, run, dialog } = useAction(ui);
  const [creating, setCreating] = useState(false);
  const query = useQuery(api, "/api/autopilots", {
    select: data => asList<ScheduleEntry>(data, "autopilots").filter(item => item.target_chat_session_id === session.id),
  }, scopeKey);
  return (
    <Card ui={ui} style={ui.s.gap12}>
      <Text style={ui.s.h2}>{t("Chat.projectSchedule")}</Text>
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {query.loading ? <LoadingRow ui={ui} /> : null}
      {query.data?.map(item => {
        const active = item.status === "active";
        const label = active ? t("Automation.40") : t("Chat.resume");
        return (
          <View key={item.id} style={ui.s.gap6}>
            <Text style={ui.s.h3}>{item.title}</Text>
            {item.schedules?.map((schedule, index) => (
              <Text key={index} style={ui.s.tiny}>{schedule.cron_expression} · {schedule.timezone}</Text>
            ))}
            <View style={[ui.s.row, ui.s.gap8]}>
              <Text style={[ui.s.muted, ui.s.grow]}>{active ? t("Automation.94", { a: fmtDateTime(item.next_run_at) })
                : item.status === "paused" ? t("Nav.43") : t("AgentDetail.28")}</Text>
              {item.can_write === true && (active || item.status === "paused") ? (
                <Btn ui={ui} label={label} disabled={busy} onPress={() => run({
                  request: { method: "PATCH", path: `/api/autopilots/${item.id}`, body: { status: active ? "paused" : "active" } },
                  confirm: { label, message: t("Chat.toggleSchedule", { a: label, b: item.title }) },
                })} />
              ) : null}
            </View>
          </View>
        );
      })}
      {creating ? <NewSchedule ui={ui} session={session} close={() => setCreating(false)} /> : (
        <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
          <Btn ui={ui} label={t("Chat.addSchedule")} icon="Plus" onPress={() => setCreating(true)} />
          <Btn ui={ui} label={t("Nav.41")} icon="ArrowRight" onPress={() => navigate("autopilot")} />
        </View>
      )}
      {dialog}
    </Card>
  );
}

function NewSchedule({ ui, session, close }: Props & { close(): void }) {
  const { api, toast } = useWorkbench();
  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [preview, setPreview] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState("");
  const [error, setError] = useState("");
  const body = projectSchedule(session, title, instruction);
  const submit = async () => {
    if (!body || busy || !cron.trim() || !zone.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (!preview.length) {
        const result = await api({ method: "GET", path: "/api/autopilots/cron-preview", query: { expr: cron.trim(), tz: zone.trim() } });
        const times = asList<string>(result.data, "next_runs");
        if (!result.ok || !times.length) return setError(result.error ?? t("Automation.13"));
        return setPreview(times);
      }
      let id = created;
      if (!id) {
        const result = await api({ method: "POST", path: "/api/autopilots", body });
        id = (result.data as { id?: string } | null)?.id ?? "";
        if (!result.ok || !/^[\w-]{1,256}$/.test(id)) return setError(result.error ?? t("Automation.13"));
        setCreated(id);
      }
      const result = await api({ method: "POST", path: `/api/autopilots/${id}/triggers`,
        body: { kind: "schedule", cron_expression: cron.trim(), timezone: zone.trim() } });
      if (!result.ok) return setError(result.error ?? t("Automation.44"));
      toast.show(t("Automation.80"), { variant: "success" });
      close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={ui.s.gap8}>
      <Text style={ui.s.muted}>{t("Chat.scheduleHint")}</Text>
      {!created && !busy ? (
        <>
          <Field ui={ui} label={t("AgentDetail.95")} value={title} maxLength={160} onChangeText={setTitle} />
          <Field ui={ui} label={t("Automation.56")} value={instruction} maxLength={4000} onChangeText={setInstruction} multiline />
        </>
      ) : <Text style={ui.s.body}>{title}</Text>}
      {created && !busy ? <Text style={ui.s.muted}>{t("Chat.partialSchedule")}</Text> : null}
      {!busy ? (
        <>
          <Field ui={ui} label={t("Automation.67")} value={cron} maxLength={128} code onChangeText={value => { setCron(value); setPreview([]); }} />
          <Field ui={ui} label={t("Automation.69")} value={zone} maxLength={80} onChangeText={value => { setZone(value); setPreview([]); }} />
        </>
      ) : null}
      {preview.length ? <Text style={ui.s.tiny}>{t("Chat.nextLocal", { a: preview.map(fmtDateTime).join(" · ") })}</Text> : null}
      {error ? <ErrorNote ui={ui} message={error} /> : null}
      <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
        <Btn ui={ui} label={created ? t("Execution.32") : t("AgentDetail.40")} disabled={busy} onPress={close} />
        {preview.length ? (
          <Confirm ui={ui} label={t(created ? "Automation.108" : "Chat.createSchedule")} disabled={!body} busy={busy}
            tone="primary" message={t("Chat.scheduleConfirm", { a: title.trim(), b: fmtDateTime(preview[0]) })} onPress={submit} />
        ) : (
          <Btn ui={ui} label={t("Chat.preview")} disabled={!body || !cron.trim() || !zone.trim()}
            busy={busy} tone="primary" onPress={submit} />
        )}
      </View>
    </View>
  );
}
