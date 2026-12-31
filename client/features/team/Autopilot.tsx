import { useState } from "react";
import { Text, View } from "react-native";
import { usePagedQuery } from "../../data/api";
import { Btn, Card, ErrorNote, LoadingRow, LoadMore, Select, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime, type Autopilot } from "../../data/model";
import { Confirm, useMembers, useTeamWrite } from "./Controls";
import { canReplay } from "./logic";

export type Pilot = Autopilot & { can_manage_access?: boolean; created_by_id?: string };
export type Collaborator = { user_id: string };
type Delivery = {
  id: string;
  trigger_id: string;
  status: string;
  signature_status: string;
  event: string;
  received_at: string;
  dispatch_attempts: number;
  last_attempt_at?: string;
  response_status?: number;
  replayed_from_delivery_id?: string;
};

const LABELS: Record<string, string> = {
  queued: "TeamOps.scheduled", dispatched: "TeamOps.dispatched", rejected: "TeamOps.rejected",
  ignored: "Automation.5", failed: "AgentDetail.7", not_required: "TeamOps.noSignature",
  valid: "TeamOps.verified", invalid: "TeamOps.invalidSignature", missing: "TeamOps.missingSignature",
};

export function Deliveries({ ui, pilot, triggers, onChanged }: {
  ui: Ui;
  pilot: Pilot;
  triggers: { id: string; kind: string; enabled: boolean; label?: string | null }[];
  onChanged(): void;
}) {
  const { api, toast } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const path = `/api/autopilots/${pilot.id}/deliveries`;
  const query = usePagedQuery<Delivery>(api, path, { pageSize: 20 }, pilot.id, "deliveries");
  const [expanded, setExpanded] = useState("");
  return (
    <View style={{ gap: 8 }}>
      <Btn ui={ui} icon="RefreshCw" label={t("Nav.14")} busy={query.loading} onPress={query.refresh} />
      {query.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={query.refresh} /> : null}
      {!query.error && !query.loading && !query.items.length ? <Text style={ui.s.muted}>{t("TeamOps.noDeliveries")}</Text> : null}
      {query.items.map(row => {
        const trigger = triggers.find(item => item.id === row.trigger_id);
        const open = expanded === row.id;
        return (
          <Card ui={ui} key={row.id} style={{ gap: 6 }}>
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              <Tag ui={ui} label={t(LABELS[row.status] ?? "AgentDetail.57")}
                tone={row.status === "failed" || row.status === "rejected" ? "danger" : "muted"} />
              <Text style={[ui.s.body, ui.s.grow]}>{row.event || trigger?.label || t("Automation.133")}</Text>
              <Btn ui={ui} label={t("IssueDetail.78")} icon={open ? "ChevronUp" : "ChevronDown"}
                onPress={() => setExpanded(open ? "" : row.id)} />
            </View>
            <Text style={ui.s.tiny}>{fmtDateTime(row.received_at)}</Text>
            {open ? (
              <>
                <Text style={ui.s.muted}>{t("TeamOps.deliveryMeta", {
                  a: row.dispatch_attempts, b: row.response_status ?? "—", c: t(LABELS[row.signature_status] ?? "AgentDetail.57"),
                })}</Text>
                {row.last_attempt_at ? <Text style={ui.s.tiny}>{t("TeamOps.lastAttempt", { a: fmtDateTime(row.last_attempt_at) })}</Text> : null}
                {row.replayed_from_delivery_id ? <Tag ui={ui} label={t("TeamOps.replayed")} /> : null}
                {canReplay(pilot, triggers, row) ? (
                  <Confirm ui={ui} label={t("TeamOps.replay")} icon="RotateCcw" busy={busy}
                    message={t("TeamOps.replayConfirm", { a: pilot.title, b: fmtDateTime(row.received_at) })}
                    onPress={() => write({ method: "POST", path: path + "/" + row.id + "/replay" }, () => {
                      toast.show(t("TeamOps.replaySent"), { variant: "success" });
                      setExpanded("");
                      query.refresh();
                      onChanged();
                    })} />
                ) : <Text style={ui.s.tiny}>{t("TeamOps.replayUnavailable")}</Text>}
              </>
            ) : null}
          </Card>
        );
      })}
      <LoadMore ui={ui} loaded={query.items.length} total={query.total} hasMore={query.hasMore} loading={query.loading}
        loadingMore={query.loadingMore} onLoadMore={query.loadMore} />
    </View>
  );
}

export function Collaborators({ ui, pilot, collaborators, onChanged }: {
  ui: Ui;
  pilot: Pilot;
  collaborators: Collaborator[];
  onChanged(): void;
}) {
  const { members, error, refresh } = useMembers();
  const { busy, write } = useTeamWrite();
  const [selected, select] = useState("");
  const available = members.filter(member => member.user_id !== pilot.created_by_id &&
    !["admin", "owner"].includes(member.role) && !collaborators.some(item => item.user_id === member.user_id));
  const chosen = available.find(member => member.user_id === selected);
  const manage = pilot.can_manage_access === true;
  const path = `/api/autopilots/${pilot.id}/collaborators`;
  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.s.muted}>{manage ? t("TeamOps.manageHint") : t("TeamOps.ownerHint")}</Text>
      {error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={refresh} /> : null}
      {!members.length && !error ? <LoadingRow ui={ui} /> : null}
      {!collaborators.length ? <Text style={ui.s.tiny}>{t("TeamOps.noCollaborators")}</Text> : null}
      {collaborators.map(item => {
        const member = members.find(person => person.user_id === item.user_id);
        return (
          <View key={item.user_id} style={[ui.s.row, { gap: 8 }]}>
            <Text style={[ui.s.body, ui.s.grow]}>{member?.name || t("Execution.11")}</Text>
            {manage && member ? (
              <Confirm ui={ui} tone="danger" label={t("SettingsSections.68")} busy={busy}
                message={t("TeamOps.revoke", { a: member.name, b: pilot.title })}
                onPress={() => write({ method: "DELETE", path: path + "/" + member.user_id }, onChanged)} />
            ) : null}
          </View>
        );
      })}
      {manage && available.length ? (
        <>
          <Select ui={ui} value={chosen?.user_id ?? null} onChange={select} placeholder={t("TeamOps.chooseMember")}
            options={available.map(member => ({ value: member.user_id, label: member.name || t("Execution.11") }))} />
          {chosen ? (
            <Confirm ui={ui} label={t("SquadDetail.5")} busy={busy} tone="primary"
              message={t("TeamOps.grant", { a: chosen.name, b: pilot.title })}
              onPress={() => write({ method: "POST", path, body: { user_id: chosen.user_id } }, () => { select(""); onChanged(); })} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}
