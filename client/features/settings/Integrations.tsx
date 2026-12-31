import { useState } from "react";
import { Text, View } from "react-native";
import { Modal } from "@getpaseo/plugin/client/ui";
import { asList, asRecord, str, useQuery } from "../../data/api";
import { Btn, Card, Empty, ErrorNote, LoadingRow, SectionHeader, Tag, useUi } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { relTime } from "../../data/model";

const connectionStatus: Record<string, string> = {
  active: "Data.appConnected", connected: "Data.appConnected", pending: "TeamOps.pending",
  initiated: "Data.appConnecting", initializing: "Data.appConnecting", connecting: "Data.appConnecting",
  inactive: "Data.appInactive", disconnected: "Data.appDisconnected", disabled: "AgentDetail.48",
  expired: "SettingsSections.28", revoked: "Data.appRevoked", failed: "AgentDetail.7", error: "AgentDetail.7",
  needs_reauth: "Data.appReauthorize", reauth_required: "Data.appReauthorize",
};

const callOutcome: Record<string, string> = {
  success: "Data.callSucceeded", succeeded: "Data.callSucceeded", ok: "Data.callSucceeded",
  failed: "AgentDetail.7", error: "AgentDetail.7", blocked: "Data.callBlocked", denied: "TeamOps.rejected",
  rejected: "TeamOps.rejected", pending: "TeamOps.pending", pending_approval: "Data.callApproval",
  approval_required: "Data.callApproval", approved: "Data.callApproved", expired: "SettingsSections.28",
  cancelled: "AgentDetail.9", timeout: "TeamOps.timeout",
};

function statusLabel(keys: Record<string, string>, value: unknown) {
  const status = str(value).toLowerCase();
  return t(Object.hasOwn(keys, status) ? keys[status] : "AgentDetail.57");
}

function scopeLabel(scope: string) {
  return t(scope === "personal" ? "Data.personal" : scope === "team" ? "Data.team" : "AgentDetail.57");
}

interface Approval {
  id: string;
  summary: string;
  tool_slug: string;
  toolkit_slug: string;
  can_decide: boolean;
  redacted: boolean;
  summary_redacted?: boolean;
  status: string;
  expires_at?: string;
  account_scope: string;
}

export function Integrations() {
  const { theme, compact, api, toast, server, user } = useWorkbench();
  const ui = useUi(theme, compact);
  const [selection, setSelection] = useState<{ request: Approval; approve: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = Boolean(server && user);
  const overview = useQuery(api, active ? "/api/apps" : null, { select: asRecord });
  const requests = useQuery(api, active ? "/api/app-requests" : null, {
    select: data => asList<Approval>(data, "requests"),
  });
  const [activity, setActivity] = useState<{scope: string; toolkit_slug: string} | null>(null);
  const calls = useQuery(api, activity ? "/api/apps/activity" : null, {
    query: activity ?? {}, select: data => asList(data, "calls"),
  });
  const pending = (requests.data ?? []).filter(item =>
    item.status === "pending" && item.can_decide === true && !item.redacted && !item.summary_redacted);
  const decide = async () => {
    if (!selection || busy) return;
    const { request, approve } = selection;
    if (!pending.some(entry => entry.id === request.id && entry.summary === request.summary &&
        entry.toolkit_slug === request.toolkit_slug && entry.tool_slug === request.tool_slug &&
        entry.account_scope === request.account_scope && entry.expires_at === request.expires_at) ||
        (request.expires_at && !(Date.parse(request.expires_at) > Date.now()))) {
      setSelection(null);
      requests.refresh();
      toast.error(t("Data.expired"));
      return;
    }
    setBusy(true);
    const result = await api({
      method: "POST", path: `/api/app-requests/${encodeURIComponent(request.id)}/${approve ? "approve" : "reject"}`, body: {},
    });
    setBusy(false);
    setSelection(null);
    if (result.ok) {
      overview.refresh();
      calls.refresh();
      toast.show(t("Data.decided"), { variant: "success" });
    } else toast.error(result.error ?? t("Data.invalid"));
  };
  if (!active) return <Empty ui={ui} icon="Plug" title={t("Nav.46")} />;
  return (
    <>
      <Card ui={ui} style={{ gap: 12 }}>
        <SectionHeader ui={ui} title={t("Data.apps")} trailing={<Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={overview.refresh} />} />
        {overview.loading ? <LoadingRow ui={ui} /> : null}
        {overview.error ? <ErrorNote ui={ui} message={overview.status === 404 ? t("Data.unsupported") : overview.error} onRetry={overview.refresh} /> : null}
        {["personal", "team"].map(scope => {
          const connections = asList(overview.data?.[scope]);
          return (
            <View key={scope} style={{ gap: 6 }}>
              <Text style={ui.s.label}>{scopeLabel(scope)} · {connections.length}</Text>
              {connections.map(entry => (
                <View key={str(entry.id)} style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
                  <Text style={[ui.s.body, ui.s.grow]}>{str(entry.toolkit_slug)}</Text>
                  <Tag ui={ui} label={statusLabel(connectionStatus, entry.status)} tone={entry.actions_blocked ? "warning" : "muted"} />
                  <Btn ui={ui} label={t("Data.activity")} icon="History"
                    onPress={() => setActivity({ scope, toolkit_slug: str(entry.toolkit_slug) })} />
                </View>
              ))}
            </View>
          );
        })}
        {activity ? (
          <View style={{ gap: 6 }}>
            <Text style={ui.s.h3}>{activity.toolkit_slug} · {t("Data.activity")}</Text>
            {calls.error ? <ErrorNote ui={ui} message={calls.error} onRetry={calls.refresh} /> : null}
            {calls.loading ? <LoadingRow ui={ui} /> : null}
            {calls.data?.map(entry => <Text key={str(entry.id)} style={ui.s.body}>
              {str(entry.tool_slug)} · {statusLabel(callOutcome, entry.outcome)} · {relTime(str(entry.created_at))}
            </Text>)}
            {!calls.loading && !calls.error && !calls.data?.length ? <Text style={ui.s.muted}>{t("Desk.noMatch")}</Text> : null}
          </View>
        ) : null}
      </Card>
      <Card ui={ui} style={{ gap: 12 }}>
        <SectionHeader ui={ui} title={t("Data.approvals")} trailing={<Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={requests.refresh} />} />
        {requests.error ? <ErrorNote ui={ui} message={requests.error} onRetry={requests.refresh} />
          : requests.loading ? <LoadingRow ui={ui} /> : !pending.length ? <Text style={ui.s.muted}>{t("Desk.clearQueue")}</Text> : null}
        {pending.map(request => (
          <View key={request.id} style={{ gap: 5 }}>
            <Text style={ui.s.h3}>{request.toolkit_slug} · {request.tool_slug} · {scopeLabel(request.account_scope)}</Text>
            <Text style={ui.s.body}>{request.summary}</Text>
            <View style={[ui.s.row, { gap: 7 }]}>
              <Btn ui={ui} disabled={!request.summary} label={t("Data.approve")} onPress={() => setSelection({ request, approve: true })} />
              <Btn ui={ui} label={t("Data.reject")} onPress={() => setSelection({ request, approve: false })} />
            </View>
          </View>
        ))}
      </Card>
      <Modal title={t("Data.confirm")} open={!!selection} onOpenChange={open => { if (!open && !busy) setSelection(null); }}>
        <Modal.Content>
          <Text style={ui.s.body}>{t("Data.real", { a: server?.name ?? "" })}</Text>
          <Text style={ui.s.h3}>{selection?.request.toolkit_slug} · {selection?.request.tool_slug} · {selection && scopeLabel(selection.request.account_scope)}</Text>
          <Text style={ui.s.body}>{selection?.request.summary}</Text>
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setSelection(null)} />
            <Btn ui={ui} label={t(selection?.approve ? "Data.approve" : "Data.reject")} tone="primary" busy={busy} onPress={() => void decide()} />
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
