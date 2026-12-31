import { useEffect } from "react";
import { Text, View } from "react-native";
import { useQuery } from "../../data/api";
import { Btn, Card, ErrorNote, LoadingRow, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime } from "../../data/model";
import { Confirm, jobLabel, useJob, useTeamWrite } from "./Controls";
import { environmentActions } from "./logic";

type Declaration = { name: string; label: string; repo: string };
type Command = Declaration & { id: string; status: string; action: string; task_id?: string };
type Environment = Declaration & {
  id: string; task_id: string; state: string; source: string; kind: string; port?: number;
  started_at: string; ended_at?: string; pending_action?: Command; last_action?: Command;
  controllable: boolean; can_control: boolean;
};
type Snapshot = {
  environments: Environment[];
  configs: { task_id: string; can_control: boolean; environments: Declaration[] }[];
  pending_starts: Command[];
  failed_starts: Command[];
};

const LABELS: Record<string, string> = {
  start: "TeamOps.start", stop: "Docs.80", restart: "TeamOps.restart",
  starting: "TeamOps.starting", running: "AgentDetail.10", stopped: "TeamOps.stopped",
  unreachable: "TeamOps.unreachable", exited: "TeamOps.exited",
};

export function Environments({ ui, issueId }: { ui: Ui; issueId: string }) {
  const { api } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const path = `/api/issues/${issueId}`;
  const { job, pending, update, error, refresh } = useJob<Command>(path + "/environment-commands");
  const query = useQuery<Snapshot>(api, path + "/environments");
  const reload = query.refresh;
  useEffect(() => {
    if (job && !pending) reload();
  }, [job, pending, reload]);
  if (query.error) return <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={reload} />;
  if (!query.data) return <LoadingRow ui={ui} />;
  const rows = query.data.environments ?? [];
  const starts = query.data.pending_starts ?? [];
  const locked = pending || busy || query.loading || query.refreshing;
  const declared = (query.data.configs ?? []).flatMap(config => (config.environments ?? []).flatMap(item => {
    const same = (row: Declaration & { task_id?: string }) =>
      config.task_id === row.task_id && item.name === row.name && item.repo === row.repo;
    if (!config.task_id || !item.name || starts.some(same) || rows.some(row => !row.ended_at && same(row))) return [];
    return [{ ...item, taskId: config.task_id, allowed: config.can_control === true }];
  }));
  return (
    <View style={{ gap: 8 }}>
      <Btn ui={ui} icon="RefreshCw" label={t("Nav.14")} onPress={reload} busy={query.refreshing} />
      {error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={refresh} /> : null}
      {job ? <Text style={ui.s.label}>{t(LABELS[job.action] ?? "AgentDetail.57")} · {jobLabel(job.status)}</Text> : null}
      {[...starts, ...(query.data.failed_starts ?? [])].map(item => (
        <Text key={item.id} style={ui.s.tiny}>{item.name} · {jobLabel(item.status)}</Text>
      ))}
      {!rows.length && !declared.length && !starts.length ? <Text style={ui.s.muted}>{t("TeamOps.noEnvs")}</Text> : null}
      {rows.map(row => {
        const name = row.label || row.name;
        const last = row.pending_action ?? row.last_action;
        return (
          <Card key={row.id} ui={ui} style={{ gap: 6 }}>
            <View style={[ui.s.row, { gap: 6 }]}>
              <Text style={[ui.s.label, ui.s.grow]}>{name}{row.port ? " · " + row.port : ""}</Text>
              <Tag ui={ui} label={t(LABELS[row.state] ?? "AgentDetail.57")} />
            </View>
            <Text style={ui.s.tiny}>{fmtDateTime(row.started_at)}</Text>
            {last ? <Text style={ui.s.tiny}>{t(LABELS[last.action] ?? "AgentDetail.57")} · {jobLabel(last.status)}</Text> : null}
            <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
              {environmentActions(row).map(action => (
                <Confirm ui={ui} key={action} label={t(LABELS[action])} tone="danger" disabled={locked}
                  message={t("TeamOps.controlConfirm", { a: t(LABELS[action]), b: name })}
                  onPress={() => write({ method: "POST", path: path + "/environments/" + row.id + "/" + action }, update)} />
              ))}
            </View>
          </Card>
        );
      })}
      {declared.map(item => (
        <View key={item.taskId + ":" + item.repo + ":" + item.name} style={[ui.s.row, { gap: 8 }]}>
          <Text style={[ui.s.body, ui.s.grow]}>{item.label || item.name}</Text>
          {item.allowed ? <Confirm ui={ui} label={t("TeamOps.start")} disabled={locked} tone="primary"
            message={t("TeamOps.startConfirm", { a: item.label || item.name })}
            onPress={() => write({ method: "POST", path: path + "/environments/start",
              body: { task_id: item.taskId, name: item.name, repo: item.repo },
            }, update)} /> : <Tag ui={ui} label={t("TeamOps.readOnly")} />}
        </View>
      ))}
    </View>
  );
}
