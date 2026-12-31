import { useState } from "react";
import { Text, View } from "react-native";
import { Btn, Card, Field, IconBtn, Tag, type Ui } from "../../ui/bits";
import { t } from "../../i18n/i18n";
import { fmtDateTime } from "../../data/model";
import { useAction } from "../projects/useAction";
import { cancelTask, canEditQueuedMessage, movedTaskIds, type PendingTask, type QueuedTask } from "./chat";

const taskLabels: Record<string, string> = {
  running: "AgentDetail.10", queued: "Chat.queued", waiting_local_directory: "Chat.waiting",
  dispatched: "Chat.dispatched", deferred: "Chat.deferred",
};

export function Queue({ ui, sessionId, pending, refresh }: {
  ui: Ui;
  sessionId: string;
  pending: PendingTask;
  refresh(): void;
}) {
  const { run, busy, dialog } = useAction(ui);
  const [editing, setEditing] = useState("");
  const [content, setContent] = useState("");
  const tasks = pending.queued_tasks ?? [];
  const path = `/api/chat/sessions/${sessionId}/queued-tasks`;
  const move = (index: number, direction: -1 | 1) => {
    const ids = movedTaskIds(tasks, index, direction);
    if (ids) run({
      request: { method: "POST", path: `${path}/reorder`, body: { task_ids: ids } },
      confirm: {
        label: t(direction < 0 ? "Chat.moveUp" : "Chat.moveDown"),
        message: t("Chat.moveConfirm", { a: index + 1, b: index + direction + 1 }),
      },
    });
  };
  const cancel = (taskId: string, position?: number) => run({
    request: cancelTask(sessionId, taskId, position !== undefined),
    confirm: position !== undefined
      ? { label: t("SettingsSections.68"), message: t("Chat.removeConfirm", { a: position }) }
      : { label: t("Chat.stop"), message: t("Chat.stopConfirm") },
    done: refresh,
  });
  const edit = (task: QueuedTask) => {
    setEditing(task.task_id);
    setContent(task.content ?? "");
  };
  const canPrioritize = ["running", "dispatched", "waiting_local_directory"].includes(pending.status ?? "");
  return (
    <>
      <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
        <Text style={[ui.s.h2, ui.s.grow]}>{t("Chat.current")}</Text>
        <Tag ui={ui} label={pending.task_id ? t(taskLabels[pending.status ?? ""] ?? "Chat.39") : t("model.21")} />
        {pending.created_at ? <Text style={ui.s.tiny}>{fmtDateTime(pending.created_at)}</Text> : null}
        {pending.task_id ? <Btn ui={ui} label={t("Chat.stop")} tone="danger" disabled={busy}
          onPress={() => pending.task_id && cancel(pending.task_id)} /> : null}
      </View>
      <View style={[ui.s.row, ui.s.gap8]}>
        <Text style={[ui.s.h3, ui.s.grow]}>{t("Chat.queue", { a: tasks.length })}</Text>
        {tasks.length ? <Btn ui={ui} label={t("Chat.clear")} tone="danger" disabled={busy} onPress={() => run({
          request: { method: "DELETE", path },
          confirm: { label: t("Chat.clear"), message: t("Chat.clearConfirm", { a: tasks.length }) },
        })} /> : null}
      </View>
      {!tasks.length ? <Text style={ui.s.muted}>{t("Chat.noQueue")}</Text> : null}
      {tasks.map((task, index) => (
        <Card key={task.task_id} ui={ui} style={ui.s.gap8}>
          {editing === task.task_id && canEditQueuedMessage(task) ? (
            <>
              <Field ui={ui} multiline label={t("Chat.editQueue")} value={content} onChangeText={setContent} />
              <View style={[ui.s.row, ui.s.gap8]}>
                <Btn ui={ui} disabled={busy} label={t("AgentDetail.40")} onPress={() => setEditing("")} />
                <Btn ui={ui} disabled={!content.trim()} busy={busy} label={t("AgentDetail.72")} tone="primary" onPress={() => run({
                  request: { method: "PATCH", path: `${path}/${task.task_id}`, body: { content: content.trim() } },
                  confirm: { label: t("AgentDetail.72"), message: t("Chat.editQueueConfirm", { a: index + 1 }) },
                  done: () => setEditing(""),
                })} />
              </View>
            </>
          ) : (
            <>
              <Text style={ui.s.body}>{task.content || (task.wakeup_id ? t("Chat.wakeup") : t("Chat.queued"))}</Text>
              <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
                {index > 0 ? <IconBtn ui={ui} label={t("Chat.moveUp")} icon="ArrowUp" busy={busy} onPress={() => move(index, -1)} /> : null}
                {index < tasks.length - 1 ? <IconBtn ui={ui} label={t("Chat.moveDown")} icon="ArrowDown" busy={busy} onPress={() => move(index, 1)} /> : null}
                {canPrioritize && index > 0 ? <Btn ui={ui} label={t("Chat.prioritize")} disabled={busy} onPress={() => run({
                  request: { method: "POST", path: `${path}/${task.task_id}/prioritize` },
                  confirm: { label: t("Chat.prioritize"), message: t("Chat.prioritizeConfirm", { a: index + 1 }) },
                })} /> : null}
                {task.content_redacted ? <Tag ui={ui} label={t("TeamOps.redacted")} /> : canEditQueuedMessage(task) ? (
                  <IconBtn ui={ui} label={t("Chat.editQueue")} icon="Pencil" busy={busy} onPress={() => edit(task)} />
                ) : null}
                <IconBtn ui={ui} label={t("SettingsSections.68")} icon="Trash2" busy={busy} color={ui.c.danger}
                  onPress={() => cancel(task.task_id, index + 1)} />
              </View>
            </>
          )}
        </Card>
      ))}
      {dialog}
    </>
  );
}
