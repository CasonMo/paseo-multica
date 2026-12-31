import { useRpc } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { localRuntimeRpc, type LocalChange, type LocalInput, type LocalResult } from "../../../shared/contracts/local";
import { Btn, Card, ErrorNote, KV, useUi } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";

const labels = {
  start: "LocalRuntime.start", stop: "Docs.80", restart: "LocalRuntime.restart",
  enable: "LocalRuntime.enable", disable: "LocalRuntime.disable",
  running: "LocalRuntime.running", stopped: "LocalRuntime.stopped", starting: "LocalRuntime.starting",
  enabled: "AgentDetail.47", disabled: "AgentDetail.48", unavailable: "LocalRuntime.unmanaged",
};
const errors = {
  permission: "LocalRuntime.permission", scope: "LocalRuntime.scope", profile: "LocalRuntime.profile",
  unavailable: "LocalRuntime.unavailable", failed: "LocalRuntime.failed", busy: "LocalRuntime.busy",
};

export function LocalRuntime() {
  const { scopeKey, server } = useWorkbench();
  return <RuntimePanel key={scopeKey + server?.updatedAt} />;
}

function RuntimePanel() {
  const { theme, compact, scope, loading } = useWorkbench();
  const ui = useUi(theme, compact);
  const invoke = useRpc(localRuntimeRpc);
  const [result, setResult] = useState<LocalResult>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<LocalChange>();
  const ready = !loading && !!scope;

  async function run(action: LocalInput["action"]) {
    if (!ready || busy) return;
    setBusy(true);
    setConfirm(undefined);
    const target = { ...scope, optIn: true } as const;
    try {
      const next = await invoke(action === "status" || action === "disk" || action === "logs"
        ? { ...target, action } : { ...target, action, confirmed: true });
      setResult(previous => next.ok && previous?.ok && (action === "disk" || action === "logs")
        ? { ...next, disk: next.disk ?? previous.disk, logs: next.logs ?? previous.logs } : next);
    } catch {
      setResult({ ok: false, reason: "failed" });
    } finally {
      setBusy(false);
    }
  }

  function change(action: LocalChange, disabled = false) {
    return (
      <Btn ui={ui} label={t(labels[action])} disabled={!ready || busy || disabled}
        tone={action === "stop" || action === "disable" ? "danger" : "ghost"}
        onPress={() => setConfirm(action)} />
    );
  }

  return (
    <Card ui={ui} style={{ gap: 10 }}>
      <Text style={ui.s.h2}>{t("LocalRuntime.title")}</Text>
      <Text style={ui.s.muted}>{t("LocalRuntime.note")}</Text>
      {!ready && !loading ? <Text style={ui.s.tiny}>{t("LocalRuntime.scope")}</Text> : null}
      <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Btn ui={ui} label={result?.ok ? t("Nav.14") : t("LocalRuntime.optIn")} busy={busy} disabled={!ready}
          icon={result?.ok ? "RefreshCw" : "Terminal"} tone="primary" onPress={() => void run("status")} />
        {result?.ok ? (
          <>
            <Btn ui={ui} label={t("LocalRuntime.disk")} disabled={busy || !ready} onPress={() => void run("disk")} />
            <Btn ui={ui} label={t("LocalRuntime.logs")} disabled={busy || !ready} onPress={() => void run("logs")} />
            <Btn ui={ui} label={t("LocalRuntime.close")} disabled={busy} onPress={() => setResult(undefined)} />
          </>
        ) : null}
      </View>
      {result && !result.ok ? <ErrorNote ui={ui} message={t(errors[result.reason])} /> : null}
      {result?.ok ? (
        <>
          <View>
            <KV ui={ui} k={t("IssueDetail.65")} v={t("LocalRuntime.status", { a: t(labels[result.status]), b: result.version })} />
            <KV ui={ui} k={t("LocalRuntime.autostart")} v={t(labels[result.autostart])} />
            {result.disk ? <KV ui={ui} k={t("LocalRuntime.disk")} v={t("LocalRuntime.sizes", { a: result.disk.total, b: result.disk.artifacts })} /> : null}
            {result.logs ? <KV ui={ui} k={t("LocalRuntime.logs")} v={t("LocalRuntime.counts", { a: result.logs.lines, b: result.logs.warnings, c: result.logs.errors })} /> : null}
          </View>
          {result.status !== "starting" ? (
            <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
              {result.status === "stopped" ? change("start") : <>{change("stop")}{change("restart")}</>}
              {result.autostart === "enabled" ? change("disable") : null}
              {result.autostart === "disabled" ? change("enable", !result.updatesDisabled) : null}
            </View>
          ) : null}
          {result.autostart === "disabled" && !result.updatesDisabled ? <Text style={ui.s.tiny}>{t("LocalRuntime.updates")}</Text> : null}
        </>
      ) : null}
      {confirm ? (
        <Modal title={t("LocalRuntime.confirm", { a: t(labels[confirm]) })} open onOpenChange={open => !open && setConfirm(undefined)}>
          <Modal.Content>
            <Text style={ui.s.body}>{confirm === "enable" || confirm === "disable" ? t("LocalRuntime.login") : t("LocalRuntime.impact")}</Text>
            <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setConfirm(undefined)} />
              <Btn ui={ui} label={t(labels[confirm])} disabled={!ready || busy} tone={confirm === "start" ? "primary" : "danger"}
                onPress={() => void run(confirm)} />
            </View>
          </Modal.Content>
        </Modal>
      ) : null}
    </Card>
  );
}
