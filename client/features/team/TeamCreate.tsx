import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Btn, ErrorNote, Field, useUi , Select } from "../../ui/bits";
import { AccessPicker, Confirm, useMembers } from "./Controls";
import { copySettings, invocationAccess, type AgentInfo, type Audience } from "./logic";
import { useRuntimeModels } from "../../data/api";
import { useWorkbench } from "../../app/context";
import { runtimeName, type Agent, type AgentRuntime } from "../../data/model";

export function CreateAgentModal({
  open,
  runtimes,
  source,
  onClose,
  onDone,
}: {
  open: boolean;
  runtimes: AgentRuntime[];
  source?: AgentInfo;
  onClose(): void;
  onDone(): void;
}) {
  const { theme, compact, api, user, workspaceId } = useWorkbench();
  const ui = useUi(theme, compact);
  const [name, setName] = useState(source ? t("TeamOps.copyName", { a: source.name }) : "");
  const [audience, change] = useState<Audience>("private");
  const [selected, select] = useState<string[]>([]);
  const directory = useMembers(open && audience === "members");
  const access = invocationAccess(audience, selected, workspaceId);
  const [description, setDescription] = useState(source?.description ?? "");
  const [model, setModel] = useState(source?.model ?? "");
  const [instructions, setInstructions] = useState(source?.instructions ?? "");
  const [runtimeId, setRuntimeId] = useState(source?.runtime_id);
  const selectedRuntime = runtimeId ?? runtimes[0]?.id ?? "";
  const { models: modelOptions, loading, runtimeId: modelsRuntime } =
    useRuntimeModels(api, open && selectedRuntime ? selectedRuntime : null);
  const currentModels = modelsRuntime === selectedRuntime ? modelOptions : [];
  const modelsPending = Boolean(selectedRuntime) && (loading || modelsRuntime !== selectedRuntime);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || model || modelsPending || !currentModels.length) return;
    const preferred = currentModels.find((entry) => entry.default) ?? currentModels[0];
    if (preferred) setModel(preferred.id);
  }, [open, model, modelsPending, currentModels]);

  const reset = () => {
    setName("");
    setDescription("");
    setModel("");
    setInstructions("");
    setError(null);
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (busy || !open || !access || !runtimes.some(runtime => runtime.id === selectedRuntime)) return;
    if (!trimmed) {
      setError(t("TeamCreate.1"));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api({
      method: "POST",
      path: "/api/agents",
      body: {
        name: trimmed,
        description: description.trim() || undefined,
        model: model.trim() || undefined,
        instructions: instructions.trim() || undefined,
        runtime_id: selectedRuntime,
        ...(source ? copySettings(source) : access),
      },
    });
    setBusy(false);
    if (result.ok) {
      reset();
      onClose();
      onDone();
    } else {
      setError(result.error ?? t("TeamCreate.2"));
    }
  };

  return (
    <Modal
      title={source ? t("TeamOps.copy") : t("TeamCreate.3")}
      icon={<Icon name="Bot" size={16} color={ui.c.muted} />}
      open={open}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12 }}>
          {source ? <Text style={ui.s.muted}>{t("TeamOps.copyHint")}</Text> : null}
          <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} placeholder={t("TeamCreate.5")} autoFocus />
          <Field
            ui={ui}
            label={t("AgentDetail.97")}
            maxLength={255}
            value={description}
            onChangeText={setDescription}
            placeholder={t("TeamCreate.7")}
          />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("AgentDetail.16")}</Text>
            {runtimes.length === 0 ? (
              <Text style={ui.s.muted}>{t("TeamOps.needRuntime")}</Text>
            ) : (
              <Select
                ui={ui}
                value={selectedRuntime || null}
                placeholder={t("AgentDetail.108")}
                onChange={(next) => { setRuntimeId(next); setModel(""); }}
                options={runtimes.map((runtime) => ({ value: runtime.id, label: runtimeName(runtime) }))}
              />
            )}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("AgentDetail.99")}</Text>
            {modelsPending ? <Text style={ui.s.tiny}>{t("bits.4")}</Text> : null}
            {currentModels.length > 0 ? (
              <Select
                ui={ui}
                value={model || null}
                placeholder={t("TeamCreate.11")}
                onChange={setModel}
                options={[
                  ...currentModels.map((m) => ({ value: m.id, label: m.label })),
                  ...(model && !currentModels.some((m) => m.id === model) ? [{ value: model, label: model }] : []),
                ]}
              />
            ) : !modelsPending ? (
              <Field ui={ui} label="" value={model} onChangeText={setModel} placeholder={t("TeamCreate.11")} />
            ) : null}
          </View>
          {!source ? <AccessPicker {...{ ui, audience, change, selected, select }} members={directory.members} owner={user?.id} /> : null}
          {directory.error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={directory.refresh} /> : null}
          <Field
            ui={ui}
            label={t("TeamCreate.12")}
            value={instructions}
            onChangeText={setInstructions}
            placeholder={t("TeamCreate.13")}
            multiline
          />
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end" }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
            <Confirm ui={ui} label={t("SettingsSections.30")} tone="primary" busy={busy}
              disabled={!name.trim() || !access || !runtimes.some(runtime => runtime.id === selectedRuntime)}
              message={t("TeamOps.createAgent", { a: name.trim(), b: t(source || audience === "private" ? "AgentDetail.106" :
                audience === "members" ? "TeamOps.members" : "Nav.47") })} onPress={submit} />
          </View>
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

export function CreateSquadModal({
  open,
  agents,
  onClose,
  onDone,
}: {
  open: boolean;
  agents: Agent[];
  onClose(): void;
  onDone(): void;
}) {
  const { theme, compact, api } = useWorkbench();
  const ui = useUi(theme, compact);
  const active = agents.filter((agent) => !agent.archived_at);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [handoff, setHandoff] = useState<"leader" | "direct">("leader");
  const [leaderId, setLeaderId] = useState<string | null>(null);
  const selectedLeader = leaderId ?? active[0]?.id ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("SquadDetail.22"));
      return;
    }
    if (!selectedLeader) {
      setError(t("TeamCreate.17"));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api({
      method: "POST",
      path: "/api/squads",
      body: {
        name: trimmed,
        leader_id: selectedLeader,
        handoff_mode: handoff,
        description: description.trim() || undefined,
        instructions: instructions.trim() || undefined,
      },
    });
    setBusy(false);
    if (result.ok) {
      setName("");
      setDescription("");
      setInstructions("");
      setError(null);
      onClose();
      onDone();
    } else {
      setError(result.error ?? t("TeamCreate.18"));
    }
  };

  return (
    <Modal
      title={t("TeamCreate.19")}
      icon={<Icon name="UsersRound" size={16} color={ui.c.muted} />}
      open={open}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} placeholder={t("TeamCreate.21")} autoFocus />
          <Field
            ui={ui}
            label={t("AgentDetail.97")}
            value={description}
            onChangeText={setDescription}
            placeholder={t("SquadDetail.27")}
          />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("SquadDetail.10")}</Text>
            {active.length === 0 ? (
              <Text style={ui.s.muted}>{t("TeamCreate.25")}</Text>
            ) : (
              <Select
                ui={ui}
                value={selectedLeader || null}
                placeholder={t("TeamCreate.17")}
                onChange={(next) => setLeaderId(next)}
                options={active.map((agent) => ({ value: agent.id, label: agent.name }))}
              />
            )}
          </View>
          <SquadHandoff value={handoff} onChange={setHandoff} />
          <Field
            ui={ui}
            label={t("SquadDetail.13")}
            value={instructions}
            onChangeText={setInstructions}
            placeholder={t("TeamCreate.27")}
            multiline
          />
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end" }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
            <Confirm ui={ui} label={t("SettingsSections.30")} tone="primary" busy={busy} disabled={!name.trim() || !selectedLeader}
              message={t("TeamOps.createSquad", { a: name.trim(), b: active.find(agent => agent.id === selectedLeader)?.name ?? "" })}
              onPress={submit} />
          </View>
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

export function SquadHandoff({ value, onChange }: { value: "leader" | "direct"; onChange(value: "leader" | "direct"): void }) {
  const { theme, compact } = useWorkbench();
  const ui = useUi(theme, compact);
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.s.label}>{t("TeamOps.handoff")}</Text>
      <Select<"leader" | "direct"> ui={ui} value={value} onChange={onChange} searchable={false} options={[
        { value: "leader", label: t("TeamOps.viaLeader") },
        { value: "direct", label: t("TeamOps.direct") },
      ]} />
    </View>
  );
}
