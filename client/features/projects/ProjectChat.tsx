import { Markdown } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "../../data/api";
import { Btn, Card, Chips, ErrorNote, Field, IconBtn, LoadingRow, Select, Tag, type Ui } from "../../ui/bits";
import { timeOptions, timezoneOptions } from "../../data/presets";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime, type Agent } from "../../data/model";
import { hasRedactedFields, validTime, validQuietHours, type ProjectDetails } from "./project";
import { useAction } from "./useAction";

interface Props {
  ui: Ui;
  project: ProjectDetails;
}

interface Checkin {
  status: string;
  at?: string;
  manual: boolean;
  brief?: string;
  next_at?: string;
  overdue?: boolean;
  quiet?: boolean;
  quiet_boundary?: string;
  instructions: string;
  instructions_redacted?: boolean;
  default_instructions?: string;
}

const statusKeys: Record<string, string> = {
  idle: "model.21", running: "AgentDetail.10", cancelled: "AgentDetail.9",
  offline: "RuntimeDetail.4", failed: "AgentDetail.7", timeout: "Chat.35",
  silent: "Projects.silent", reported: "Projects.reported",
};

export function ProjectChat({ ui, project, agents }: Props & { agents: Agent[] }) {
  const { api, scopeKey, live, navigate, user } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const [lead, setLead] = useState(project.lead_agent_id ?? "");
  const [editing, setEditing] = useState(false);
  const sessionId = project.chat_session_id;
  const owner = !project.chat_session_owner_id || project.chat_session_owner_id === user?.id;
  const path = `/api/projects/${project.id}`;
  const canCheck = owner && sessionId && !project.archived_at && !["completed", "cancelled"].includes(project.status ?? "");
  const check = useQuery<Checkin>(api, canCheck ? `${path}/checkin` : null, { pollMs: live ? 60000 : 15000 }, scopeKey);
  const state = check.data;
  const checkLocked = state?.instructions_redacted || project.checkin_instructions_redacted ||
    hasRedactedFields(project.checkin_daily_time) || hasRedactedFields(project.checkin_quiet_hours);
  const unchanged = lead === (project.lead_agent_id ?? "") && !!sessionId;
  const action = !lead ? t("Projects.disconnect") : project.lead_agent_id ? t("Projects.replace") : t("Projects.bind");
  if (!owner) return <Text style={ui.s.muted}>{t("Projects.notOwner")}</Text>;
  return (
    <>
      <Card ui={ui} style={ui.s.gap12}>
        <Text style={ui.s.h2}>{t("Projects.privateChat")}</Text>
        <Text style={ui.s.muted}>{t("Projects.chatHint")}</Text>
        {sessionId ? (
          <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Projects.openChat")} icon="MessagesSquare" tone="primary"
              onPress={() => navigate("chat", { sessionId })} />
            <Btn ui={ui} label={t("Projects.compact")} disabled={busy || !!project.archived_at} onPress={() => run({
              request: { method: "POST", path: `${path}/chat/compact` },
              confirm: { label: t("Projects.compact"), message: t("Projects.compactConfirm") },
              success: t("Projects.compacted"),
            })} />
          </View>
        ) : null}
        {!project.archived_at && !project.lead_agent_id_redacted ? (
          <>
            <Text style={ui.s.label}>{t("Projects.leadAgent")}</Text>
            <Select ui={ui} value={lead} onChange={setLead} placeholder={t("Chat.26")} disabled={busy} options={[
              { value: "", label: t("model.20") },
              ...agents.filter(agent => !agent.archived_at).map(agent => ({ value: agent.id, label: agent.name, icon: "Bot" })),
            ]} />
            {!unchanged && (lead || project.lead_agent_id) ? (
              <Btn ui={ui} label={action} busy={busy} onPress={() => run({
                request: { method: "PUT", path, body: { lead_agent_id: lead || null } },
                confirm: project.lead_agent_id
                  ? { label: action, message: lead ? t("Projects.swapConfirm") : t("Projects.unbindConfirm") } : undefined,
                success: t("Projects.67"),
              })} />
            ) : null}
          </>
        ) : null}
      </Card>
      {!canCheck ? <Text style={ui.s.muted}>{t("Projects.checkUnavailable")}</Text>
        : check.error ? <ErrorNote ui={ui} message={check.error} onRetry={check.refresh} />
        : !state ? <LoadingRow ui={ui} /> : (
          <>
            <Card ui={ui} style={ui.s.gap8}>
              <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
                <Text style={[ui.s.h2, ui.s.grow]}>{t("Projects.checkin")}</Text>
                <Tag ui={ui} label={t(statusKeys[state.status] ?? "AgentDetail.57")} />
                <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} onPress={check.refresh} />
              </View>
              {state.at ? <Text style={ui.s.muted}>{state.manual ? t("Execution.24") : t("Execution.25")} · {fmtDateTime(state.at)}</Text> : null}
              {state.brief ? <Markdown>{state.brief}</Markdown>
                : project.checkin_last_note ? <Text style={ui.s.body}>{project.checkin_last_note}</Text> : null}
              {state.next_at ? <Text style={ui.s.muted}>{t("Automation.94", { a: fmtDateTime(state.next_at) })}</Text> : null}
              {state.quiet ? <Text style={ui.s.muted}>{t("Projects.quietUntil", { a: fmtDateTime(state.quiet_boundary) })}</Text> : null}
              {state.overdue ? <Text style={ui.s.muted}>{t("Projects.overdue")}</Text> : null}
              {project.checkin_paused_reason ? <Text style={ui.s.muted}>{t("Projects.checkPaused")}</Text> : null}
              <Btn ui={ui} icon="Play" label={t("Projects.runCheck")} disabled={busy || state.status === "running"}
                onPress={() => run({
                  request: { method: "POST", path: `${path}/checkin/run` },
                  confirm: { label: t("Projects.runCheck"), message: t("Projects.checkConfirm") },
                  success: t("Automation.9"),
                })} />
            </Card>
            {checkLocked ? <Text style={ui.s.muted}>{t("Projects.redactedFields")}</Text>
              : editing ? <CheckinSettings ui={ui} project={project} state={state} close={() => setEditing(false)} /> : (
              <Btn ui={ui} label={project.checkin_enabled ? t("Projects.checkOn") : t("Projects.checkOff")} icon="Settings"
                onPress={() => setEditing(true)} />
            )}
          </>
        )}
      {dialog}
    </>
  );
}

function CheckinSettings({ ui, project, state, close }: Props & { state: Checkin; close(): void }) {
  const { run, busy, dialog } = useAction(ui);
  const [enabled, setEnabled] = useState(!!project.checkin_enabled);
  const [interval, setIntervalValue] = useState(String(project.checkin_interval_seconds || 14400));
  const [instructions, setInstructions] = useState(state.instructions ?? "");
  const [daily, setDaily] = useState(project.checkin_daily_time ?? { time: "09:00", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const [quiet, setQuiet] = useState(project.checkin_quiet_hours ?? {
    enabled: true, start: "22:00", end: "08:00", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const [inherit, setInherit] = useState(!project.checkin_quiet_hours);
  const isDaily = interval === "86400";
  const invalid = (isDaily && !validTime(daily.time, daily.timezone)) || (!inherit && quiet.enabled && !validQuietHours(quiet));
  return (
    <Card ui={ui} style={ui.s.gap12}>
      <Text style={ui.s.h2}>{t("Projects.checkSettings")}</Text>
      <Chips ui={ui} value={enabled ? "on" : "off"} onChange={value => setEnabled(value === "on")} options={[
        { value: "on", label: t("AgentDetail.47") }, { value: "off", label: t("AgentDetail.48") },
      ]} />
      <Chips ui={ui} value={interval} onChange={setIntervalValue} options={[
        { value: "1800", label: t("Projects.minutes", { a: 30 }) }, { value: "3600", label: t("Projects.hourly") },
        { value: "14400", label: t("Projects.fourHours") }, { value: "86400", label: t("Projects.daily") },
      ]} />
      {isDaily ? (
        <>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Projects.dailyTime")}</Text>
            <Select ui={ui} value={daily.time} searchable={false} onChange={time => setDaily({ ...daily, time })}
              options={timeOptions(daily.time).map(time => ({ value: time, label: time }))} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.69")}</Text>
            <Select ui={ui} value={daily.timezone} onChange={timezone => setDaily({ ...daily, timezone })}
              options={timezoneOptions(daily.timezone).map(zone => ({ value: zone, label: zone }))} />
          </View>
        </>
      ) : null}
      <Text style={ui.s.label}>{t("Projects.quiet")}</Text>
      <Chips ui={ui} value={inherit ? "inherit" : quiet.enabled ? "on" : "off"} options={[
        { value: "inherit", label: t("Projects.inherit") }, { value: "on", label: t("AgentDetail.47") },
        { value: "off", label: t("AgentDetail.48") },
      ]} onChange={value => { setInherit(value === "inherit"); setQuiet({ ...quiet, enabled: value === "on" }); }} />
      {!inherit && quiet.enabled ? (
        <>
          <View style={[ui.s.row, ui.s.gap8]}>
            <View style={[ui.s.grow, { gap: 6 }]}>
              <Text style={ui.s.label}>{t("Projects.quietStart")}</Text>
              <Select ui={ui} value={quiet.start} searchable={false} onChange={start => setQuiet({ ...quiet, start })}
                options={timeOptions(quiet.start).map(time => ({ value: time, label: time }))} />
            </View>
            <View style={[ui.s.grow, { gap: 6 }]}>
              <Text style={ui.s.label}>{t("Projects.quietEnd")}</Text>
              <Select ui={ui} value={quiet.end} searchable={false} onChange={end => setQuiet({ ...quiet, end })}
                options={timeOptions(quiet.end).map(time => ({ value: time, label: time }))} />
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("Automation.69")}</Text>
            <Select ui={ui} value={quiet.timezone} onChange={timezone => setQuiet({ ...quiet, timezone })}
              options={timezoneOptions(quiet.timezone).map(zone => ({ value: zone, label: zone }))} />
          </View>
        </>
      ) : null}
      <Field ui={ui} label={t("Projects.instructions")} placeholder={state.default_instructions} hint={t("Projects.instructionsHint")}
        multiline maxLength={4000} value={instructions} onChangeText={setInstructions} />
      {invalid ? <Text style={ui.s.muted}>{t("Projects.invalidTime")}</Text> : null}
      <View style={[ui.s.row, ui.s.gap8]}>
        <Btn ui={ui} disabled={busy} label={t("AgentDetail.40")} onPress={close} />
        <Btn ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={invalid} onPress={() => run({
          request: { method: "PUT", path: `/api/projects/${project.id}`, body: {
            checkin_enabled: enabled, checkin_interval_seconds: Number(interval),
            checkin_quiet_hours: inherit ? null : validQuietHours(quiet) ? quiet : {
              enabled: false, start: "22:00", end: "08:00", timezone: "UTC",
            },
            ...(isDaily && { checkin_daily_time: daily }),
            checkin_instructions: instructions.trim(),
          } },
          confirm: { label: t("AgentDetail.72"), message: enabled ? t("Projects.enableConfirm") : t("Projects.disableConfirm") },
          done: close, success: t("Projects.67"),
        })} />
      </View>
      {dialog}
    </Card>
  );
}
