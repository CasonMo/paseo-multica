import { useState } from "react";
import { Text, View } from "react-native";
import { asRecord } from "../../../data/api";
import { Btn, Field, Select, Tag, type Ui } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import type { TaskRun } from "../Execution";
import { t } from "../../../i18n/i18n";
import type { Agent } from "../../../data/model";
import { Confirm } from "../../team/Controls";
import { activeStatus, canSupplement, commentNotice, eligibleAgents, isIssueComment, type DetailComment, type Receipt } from "./detail";
import { draftKey, readDraft, updateDraft, useDraft } from "./drafts";
import { logText } from "./logs";

function supplementMessage(issueId: string, run: TaskRun, agent: Agent, text: string, retry = false) {
  const summary = logText(text).trim().replace(/\s+/g, " ");
  return t(retry ? "Detail.confirmRetrySupplement" : "Detail.confirmSupplement", {
    a: issueId, b: run.id, c: logText(agent.name), d: summary.length > 120 ? summary.slice(0, 120) + "…" : summary,
  });
}

function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (part) => {
    const random = Math.floor(Math.random() * 16);
    return (part === "x" ? random : (random & 3) | 8).toString(16);
  });
}

export function RunActions({ ui, issueId, run, agents, onStop, onRefresh }: {
  ui: Ui;
  issueId: string;
  run: TaskRun;
  agents: Agent[];
  onStop(run: TaskRun): void;
  onRefresh(): void;
}) {
  const { api, scopeKey, user, toast } = useWorkbench();
  const key = draftKey(scopeKey, issueId, `supplement:${run.id}`);
  const draft = useDraft(key);
  const [selected, setSelected] = useState("");
  const [switching, setSwitching] = useState(false);
  const [busy, setBusy] = useState(false);
  if (run.issue_id && run.issue_id !== issueId) return null;
  const queued = run.status === "queued";
  const retryable = ["failed", "error", "cancelled"].includes(run.status) && !run.reassigned_to_task_id;
  const agent = agents.find((entry) => entry.id === run.agent_id);
  const candidates = queued ? eligibleAgents(agents, user?.id, run.agent_id).map((agent) => {
    const offline = agent.runtime_availability === "offline" || agent.status === "offline";
    const group = offline ? 2 : agent.status === "idle" ? 0 : 1;
    const label = [t("Detail.available"), t("Detail.queuedAgent"), t("RuntimeDetail.4")][group];
    return { value: agent.id, label: `${agent.name} · ${label}`, group, icon: "Bot" };
  }).sort((first, second) => first.group - second.group) : [];
  const target = candidates.find((entry) => entry.value === selected);
  const reroute = async () => {
    if (busy || (!retryable && !(queued && target))) return;
    setBusy(true);
    const result = await api(retryable
      ? { method: "POST", path: `/api/issues/${issueId}/rerun`, body: { task_id: run.id } }
      : { method: "POST", path: `/api/tasks/${run.id}/reassign`, body: { agent_id: selected } });
    setBusy(false);
    if (result.ok) {
      setSwitching(false);
      toast.show(retryable ? t("IssueDetail.24") : asRecord(result.data).assignee_updated ? t("Detail.assigneeSwitched") : t("Detail.switched"), { variant: "success" });
    } else toast.error(result.error ?? t("Automation.13"));
    if (!result.ok) onRefresh();
  };
  const send = async () => {
    const current = readDraft(key);
    if (current.sending || current.text !== draft.text || !current.text.trim() || !canSupplement(issueId, run, agent, user?.id)) return;
    const requestId = current.requestId ?? newRequestId();
    updateDraft(key, { requestId, sending: true });
    const result = await api({
      method: "POST", path: `/api/issues/${issueId}/tasks/${run.id}/supplements`,
      body: { content: current.text.trim(), client_request_id: requestId },
    });
    updateDraft(key, result.ok ? null : { sending: false });
    if (result.ok) toast.show(t("Detail.added"), { variant: "success" });
    else toast.error(result.error ?? t("Chat.2"));
    if (!result.ok) onRefresh();
  };
  if (!activeStatus(run.status) && !retryable && !draft.text) return null;
  return (
    <View style={{ gap: 8 }}>
      <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
        {retryable ? <Confirm ui={ui} icon="RotateCw" label={t("Detail.retryRun")} busy={busy}
          message={t("Detail.confirmRerun", { a: issueId + " · " + run.id })} onPress={reroute} /> : null}
        {queued ? <Btn ui={ui} label={t("Detail.switch")} icon="ArrowLeftRight" disabled={busy} onPress={() => setSwitching(!switching)} /> : null}
        {activeStatus(run.status) ? <Btn ui={ui} icon="Square" tone="danger" label={t("Execution.6")} disabled={busy} onPress={() => onStop(run)} /> : null}
      </View>
      {queued && switching ? candidates.length ? (
        <View style={{ gap: 6 }}>
          <Select ui={ui} options={candidates} value={selected} placeholder={t("Detail.chooseAgent")} disabled={busy} onChange={setSelected} />
          {target ? (
            <>
              <Text style={ui.s.muted}>{t("Detail.switchHint", { a: target.label })}</Text>
              <Btn ui={ui} label={t("Detail.confirmSwitch")} tone="primary" busy={busy} onPress={() => void reroute()} />
            </>
          ) : null}
        </View>
      ) : <Text style={ui.s.muted}>{t("Detail.noneEligible")}</Text> : null}
      {agent && canSupplement(issueId, run, agent, user?.id) ? (
        <>
          <Field ui={ui} label={t("Detail.supplement")} value={draft.text} multiline placeholder={t("Detail.supplementHint")}
            onChangeText={(text) => updateDraft(key, { text, requestId: undefined })} />
          <Confirm key={agent.id} ui={ui} icon="Send" label={t("Detail.sendSupplement")} tone="primary"
            message={supplementMessage(issueId, run, agent, draft.text)} disabled={!draft.text.trim()} busy={draft.sending} onPress={send} />
        </>
      ) : draft.text ? (
        <View style={{ gap: 4 }}>
          <Text style={ui.s.muted}>{t("Detail.unsent")}</Text>
          <Text selectable style={ui.s.body}>{draft.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Receipts({ ui, issueId, item, runs, agents, onRefresh }: {
  ui: Ui; issueId: string; item: DetailComment; runs: TaskRun[]; agents: Agent[]; onRefresh(): void;
}) {
  const { api, toast, user } = useWorkbench();
  const [busy, setBusy] = useState("");
  const receipts = Array.isArray(item.supplements) && item.supplements.length ? item.supplements :
    item.supplement_task_id && item.supplement_status ? [{ task_id: item.supplement_task_id, status: item.supplement_status }] : [];
  const retryTarget = (receipt: Receipt) => {
    if (receipt.status !== "failed" || !isIssueComment(item, issueId) || item.deleted_at || commentNotice(item)) return;
    const run = runs.find((entry) => entry.id === receipt.task_id);
    if (!run || (receipt.agent_id && receipt.agent_id !== run.agent_id)) return;
    const agent = agents.find((entry) => entry.id === run.agent_id);
    if (agent && canSupplement(issueId, run, agent, user?.id)) return { run, agent };
  };
  const retry = async (receipt: Receipt) => {
    if (busy || !retryTarget(receipt)) return;
    const taskId = receipt.task_id;
    setBusy(taskId);
    const result = await api({ method: "POST", path: `/api/issues/${issueId}/tasks/${taskId}/supplements/${item.id}/retry` });
    setBusy("");
    if (result.ok) toast.show(t("Detail.added"), { variant: "success" });
    else toast.error(result.error ?? t("Chat.2"));
    if (!result.ok) onRefresh();
  };
  return receipts.map((receipt) => {
    if (!receipt?.task_id) return null;
    const failed = receipt.status === "failed";
    const delivered = receipt.status === "delivered";
    const target = retryTarget(receipt);
    return (
      <View key={receipt.task_id} style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
        <Tag ui={ui} label={failed ? t("Detail.failed") : delivered ? t("Detail.delivered") : t("Detail.added")} tone={failed ? "danger" : delivered ? "success" : "muted"} />
        {target ? (
          <Confirm key={target.agent.id} ui={ui} label={t("bits.5")} disabled={Boolean(busy)} busy={busy === receipt.task_id}
            message={supplementMessage(issueId, target.run, target.agent, item.content, true)} onPress={() => retry(receipt)} />
        ) : null}
      </View>
    );
  });
}
