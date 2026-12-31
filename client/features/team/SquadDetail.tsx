import { t } from "../../i18n/i18n";
import { copyText, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { asList, asRecord, str, useQuery } from "../../data/api";
import { Avatar, Btn, Divider, ErrorNote, Field, LoadingRow, Tag, useUi, Select, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import type { Agent, Squad } from "../../data/model";
import { SquadHandoff } from "./TeamCreate";
import { Confirm, useMembers, useTeamWrite } from "./Controls";
import { redacted } from "./logic";

type SquadInfo = Squad & { creator_id?: string; handoff_mode?: "leader" | "direct" };

interface SquadMember {
  id?: string;
  member_type?: string;
  member_id?: string;
  role?: string;
}

export function SquadDetailModal({
  squadId,
  agents,
  onClose,
  onChanged,
}: {
  squadId: string | null;
  agents: Agent[];
  onClose(): void;
  onChanged(): void;
}) {
  const { theme, compact, api, toast } = useWorkbench();
  const ui = useUi(theme, compact);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const [panel, setPanel] = useState<"briefs" | "export" | null>(null);
  const [editingRole, setEditingRole] = useState<SquadMember | null>(null);
  const [role, setRole] = useState("");
  const directory = useMembers(Boolean(squadId));
  const action = useTeamWrite();
  const squad = useQuery<SquadInfo | null>(
    api,
    squadId ? `/api/squads/${squadId}` : null,
    { select: (data) => (data && typeof data === "object" ? (data as Squad) : null) },
    squadId ?? "",
  );
  const members = useQuery(
    api,
    squadId ? `/api/squads/${squadId}/members` : null,
    { query: { limit: 50 }, select: (data) => asList<SquadMember>(data, "members") },
    squadId ?? "",
  );

  const editable = directory.canManage(squad.data?.creator_id);
  const masked = redacted(squad.data, "name", "description", "instructions", "leader_id", "handoff_mode");
  const rows = members.data ?? [];
  const leaderId = squad.data?.leader_id;
  const memberIds = new Set(rows.map((row) => String(row.member_id ?? "")));
  const candidates = [
    ...agents.filter(agent => !agent.archived_at && !memberIds.has(agent.id)).map(agent => ({ ...agent, type: "agent" })),
    ...directory.members.filter(member => !memberIds.has(member.user_id)).map(member => ({
      id: member.user_id, type: "member", name: member.name || t("Execution.11"), description: t("Execution.11"), avatar_url: null,
    })),
  ];
  const nameOf = (id: unknown) => {
    const value = String(id ?? "");
    return agents.find((agent) => agent.id === value)?.name ?? directory.members.find(member => member.user_id === value)?.name ?? t("Execution.11");
  };

  const addMember = async (agent: { type: string; id: string }) => {
    if (!squadId || !editable || busy) return;
    setBusy(true);
    const result = await api({
      method: "POST",
      path: `/api/squads/${squadId}/members`,
      body: { member_type: agent.type, member_id: agent.id },
    });
    setBusy(false);
    if (result.ok) {
      setAdding(false);
      members.refresh();
      squad.refresh();
      onChanged();
    } else {
      toast.error(result.error ?? t("SquadDetail.1"));
    }
  };

  const changeMember = (member: SquadMember, remove: boolean) => {
    if (!squadId || !editable || !member.member_id || (remove && member.member_id === leaderId)) return;
    return action.write({
      method: remove ? "DELETE" : "PATCH",
      path: `/api/squads/${squadId}/members${remove ? "" : "/role"}`,
      body: { member_type: member.member_type, member_id: member.member_id, role: remove ? undefined : role.trim() },
    }, () => {
      setEditingRole(null);
      members.refresh();
      squad.refresh();
      onChanged();
    });
  };

  const removeSquad = async () => {
    if (!squadId || !editable || busy) return;
    setBusy(true);
    const result = await api({ method: "DELETE", path: `/api/squads/${squadId}` });
    setBusy(false);
    if (result.ok) {
      setConfirmDelete(false);
      onChanged();
      onClose();
    } else {
      toast.error(result.error ?? t("SquadDetail.3"));
    }
  };

  return (
    <Modal
      title={squad.data?.name ?? t("Nav.36")}
      icon={<Icon name="UsersRound" size={16} color={ui.c.muted} />}
      open={Boolean(squadId)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Modal.Content>
        {squad.loading && !squad.data ? (
          <LoadingRow ui={ui} />
        ) : squad.error ? (
          <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={squad.refresh} />
        ) : squad.data && squadId === squad.data.id ? (
          <ScrollView style={{ maxHeight: 510 }} contentContainerStyle={{ gap: 12 }}>
            {directory.error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={directory.refresh} /> : null}
            {members.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={members.refresh} /> : null}
            <Text style={ui.s.tiny}>{squad.data.handoff_mode === "direct" ? t("TeamOps.direct") : t("TeamOps.viaLeader")}</Text>
            {squad.data.description ? <Text style={ui.s.body}>{squad.data.description}</Text> : null}
            <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
              <Btn ui={ui} label={t("TeamOps.export")} icon="Download" onPress={() => setPanel("export")} />
              {editable ? (
                <>
                  <Btn ui={ui} label={t("TeamOps.briefs")} icon="FileText" onPress={() => setPanel("briefs")} />
                  <Btn ui={ui} label={t("SquadDetail.5")} icon="UserPlus" onPress={() => setAdding(true)} />
                  {masked ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                    <Btn ui={ui} label={t("AgentDetail.33")} icon="Pencil" onPress={() => setEditing(true)} />}
                  <Btn ui={ui} label={t("SquadDetail.7")} icon="Trash2" tone="danger" onPress={() => setConfirmDelete(true)} />
                </>
              ) : null}
            </View>
            <Divider ui={ui} />
            <View style={{ gap: 2 }}>
              <Text style={ui.s.label}>{t("SquadDetail.8")} {rows.length}</Text>
              {rows.length === 0 ? (
                <Text style={ui.s.muted}>{t("SquadDetail.9")}</Text>
              ) : (
                rows.map((member, index) => {
                  const isLeader = leaderId ? member.member_id === leaderId : member.role === "leader";
                  return (
                    <View key={String(member.id ?? member.member_id ?? index)} style={[ui.s.row, { gap: 8, paddingVertical: 5 }]}>
                      <Avatar ui={ui} name={nameOf(member.member_id)} size={24} />
                      <Text numberOfLines={1} style={[ui.s.body, { flex: 1 }]}>
                        {nameOf(member.member_id)}
                      </Text>
                      {isLeader ? (
                        <Tag ui={ui} label={t("SquadDetail.10")} tone="accent" />
                      ) : (
                        <Tag ui={ui} label={member.role || t("Execution.11")} tone="muted" />
                      )}
                      {editable ? (
                        <Btn ui={ui} icon="Pencil" label={t("TeamOps.role")} disabled={redacted(member, "role")}
                          onPress={() => { setRole(member.role ?? ""); setEditingRole(member); }} />
                      ) : null}
                      {editable && !isLeader ? (
                        <Confirm ui={ui} label={t("SettingsSections.68")} tone="danger" busy={action.busy}
                          message={t("SquadDetail.12", { a: nameOf(member.member_id) })} onPress={() => changeMember(member, true)} />
                      ) : null}
                    </View>
                  );
                })
              )}
            </View>
            {squad.data.instructions ? (
              <View style={{ gap: 6 }}>
                <Text style={ui.s.label}>{t("SquadDetail.13")}</Text>
                <Text style={ui.s.body}>{squad.data.instructions}</Text>
              </View>
            ) : null}
          </ScrollView>
        ) : null}
      </Modal.Content>

      {squadId && panel ? <SquadTools ui={ui} id={squadId} panel={panel} nameOf={nameOf} close={() => setPanel(null)} /> : null}
      {editable && editingRole ? (
        <Modal title={nameOf(editingRole.member_id)} open onOpenChange={next => !next && setEditingRole(null)}>
          <Modal.Content>
            <Field ui={ui} label={t("TeamOps.role")} value={role} onChangeText={setRole} maxLength={255} />
            <Confirm ui={ui} label={t("AgentDetail.72")} busy={action.busy} tone="primary"
              message={t("TeamOps.saveRole", { a: nameOf(editingRole.member_id) })} onPress={() => changeMember(editingRole, false)} />
          </Modal.Content>
        </Modal>
      ) : null}
      <Modal
        title={t("SquadDetail.5")}
        icon={<Icon name="UserPlus" size={16} color={ui.c.muted} />}
        open={adding}
        onOpenChange={(next) => !next && setAdding(false)}
      >
        <Modal.Content>
          {candidates.length === 0 ? (
            <Text style={ui.s.muted}>{t("SquadDetail.15")}</Text>
          ) : (
            <ScrollView style={{ maxHeight: 430 }} contentContainerStyle={{ gap: 2 }}>
              {candidates.map((agent) => (
                <View key={agent.id} style={ui.s.listRow}>
                  <Avatar ui={ui} name={agent.name} url={agent.avatar_url} size={26} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[ui.s.body, { fontWeight: "600" }]}>{agent.name}</Text>
                    <Text numberOfLines={1} style={ui.s.tiny}>
                      {agent.description || "—"}
                    </Text>
                  </View>
                  <Confirm ui={ui} label={t("SquadDetail.16", { a: agent.name })} icon="Plus" busy={busy}
                    message={t("TeamOps.addMember", { a: agent.name, b: squad.data?.name ?? "" })} onPress={() => addMember(agent)} />
                </View>
              ))}
            </ScrollView>
          )}
        </Modal.Content>
      </Modal>

      <EditSquadModal
        squad={editable && editing && !masked ? squad.data ?? null : null}
        agents={agents}
        onClose={() => setEditing(false)}
        onSaved={() => {
          squad.refresh();
          onChanged();
        }}
      />

      <Modal
        title={t("SquadDetail.7")}
        icon={<Icon name="Trash2" size={16} color={ui.c.danger} />}
        open={confirmDelete}
        onOpenChange={(next) => !next && setConfirmDelete(false)}
      >
        <Modal.Content>
          <Text style={ui.s.body}>{t("SquadDetail.18")}{squad.data?.name}{t("SquadDetail.19")}</Text>
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setConfirmDelete(false)} />
            <Btn ui={ui} label={t("SquadDetail.21")} tone="danger" busy={busy} onPress={() => void removeSquad()} />
          </View>
        </Modal.Content>
      </Modal>
    </Modal>
  );
}

function EditSquadModal({
  squad,
  agents,
  onClose,
  onSaved,
}: {
  squad: SquadInfo | null;
  agents: Agent[];
  onClose(): void;
  onSaved(): void;
}) {
  const { theme, compact, api } = useWorkbench();
  const ui = useUi(theme, compact);
  const [form, setForm] = useState<{ name: string; description: string; instructions: string; leaderId: string; handoff: "leader" | "direct" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(null);
  }, [squad?.id]);

  const current = form ?? (squad ? {
    name: squad.name,
    description: squad.description ?? "",
    instructions: squad.instructions ?? "",
    leaderId: squad.leader_id ?? "",
    handoff: squad.handoff_mode ?? "leader" as const,
  } : null);
  const patch = (next: Partial<NonNullable<typeof current>>) => current && setForm({ ...current, ...next });

  const save = async () => {
    if (!squad || !current) return;
    const name = current.name.trim();
    if (!name) {
      setError(t("SquadDetail.22"));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api({
      method: "PUT",
      path: `/api/squads/${squad.id}`,
      body: {
        name,
        description: current.description.trim(),
        instructions: current.instructions.trim(),
        leader_id: current.leaderId || undefined,
        handoff_mode: current.handoff,
      },
    });
    setBusy(false);
    if (result.ok) {
      setForm(null);
      onSaved();
      onClose();
    } else {
      setError(result.error ?? t("AgentDetail.64"));
    }
  };

  return (
    <Modal
      title={t("SquadDetail.24")}
      icon={<Icon name="Pencil" size={16} color={ui.c.muted} />}
      open={Boolean(squad) && Boolean(current)}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        {current ? (
          <View style={{ gap: 12 }}>
            <Field ui={ui} label={t("AgentDetail.95")} value={current.name} onChangeText={(value) => patch({ name: value })} />
            <Field
              ui={ui}
              label={t("AgentDetail.97")}
              value={current.description}
              onChangeText={(value) => patch({ description: value })}
              placeholder={t("SquadDetail.27")}
            />
            <View style={{ gap: 6 }}>
              <Text style={ui.s.label}>{t("SquadDetail.10")}</Text>
              <Select
                ui={ui}
                value={current.leaderId || null}
                placeholder={t("TeamCreate.17")}
                onChange={(next) => patch({ leaderId: next })}
                options={agents.filter((agent) => !agent.archived_at).map((agent) => ({ value: agent.id, label: agent.name }))}
              />
            </View>
            <SquadHandoff value={current.handoff} onChange={handoff => patch({ handoff })} />
            <Field
              ui={ui}
              label={t("SquadDetail.13")}
              value={current.instructions}
              onChangeText={(value) => patch({ instructions: value })}
              multiline
            />
            {error ? <ErrorNote ui={ui} message={error} /> : null}
            <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end" }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
              <Confirm ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={!current.name.trim()}
                message={t("TeamOps.saveSquad", { a: squad?.name ?? "" })} onPress={save} />
            </View>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}

type ExportMember = { key: string; name: string; role: string; is_leader: boolean; accessible: boolean; is_archived: boolean; skill_ids: string[] };
type ExportData = { squad: { name: string }; members: ExportMember[]; skills: { id: string; name: string }[] };
type Brief = { member_id: string; is_leader: boolean; brief: string };

function SquadTools({ ui, id, panel, nameOf, close }: {
  ui: Ui;
  id: string;
  panel: "briefs" | "export";
  nameOf(id: string): string;
  close(): void;
}) {
  const { api } = useWorkbench();
  const path = `/api/squads/${id}`;
  const query = useQuery<ExportData & { briefs: Brief[] }>(api, path + (panel === "briefs" ? "/briefs" : "/export-preview"));
  const [member, select] = useState("");
  const briefs = query.data?.briefs ?? [];
  const active = briefs.find(item => item.member_id === member) ?? briefs[0];
  return (
    <Modal title={panel === "briefs" ? t("TeamOps.briefs") : t("TeamOps.export")} open onOpenChange={next => !next && close()}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: 480 }} contentContainerStyle={{ gap: 10 }}>
          {query.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={query.refresh} /> :
            !query.data ? <LoadingRow ui={ui} /> : panel === "export" ? (
              <SquadExport ui={ui} data={query.data} path={path + "/export"} />
            ) : active ? (
              <>
                <Select ui={ui} value={active.member_id} onChange={select} options={briefs.map(item => ({
                  value: item.member_id, label: item.is_leader ? t("SquadDetail.10") + " · " + nameOf(item.member_id) : nameOf(item.member_id),
                }))} />
                <Text selectable style={ui.s.body}>{active.brief}</Text>
              </>
            ) : <Text style={ui.s.muted}>{t("SquadDetail.9")}</Text>}
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

function SquadExport({ ui, data, path }: { ui: Ui; data: ExportData; path: string }) {
  const { toast } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const [excluded, setExcluded] = useState<string[]>([]);
  const candidates = data.members?.filter(member => member.accessible === true && (member.is_leader || !member.is_archived)) ?? [];
  const members = candidates.filter(member => member.is_leader || !excluded.includes(member.key));
  const skillIds = new Set(members.flatMap(member => member.skill_ids ?? []));
  const skills = data.skills?.filter(skill => skillIds.has(skill.id)) ?? [];
  const selected = skills.filter(skill => !excluded.includes(skill.id));
  const choice = (key: string, label: string, fixed = false) => (
    <Btn ui={ui} key={key} label={label} icon={excluded.includes(key) ? "Square" : "CheckSquare"} disabled={fixed || busy}
      onPress={() => setExcluded(list => list.includes(key) ? list.filter(value => value !== key) : [...list, key])} />
  );
  const doc = (globalThis as { document?: { createElement(tag: "a"): { href: string; download: string; click(): void } } }).document;
  const roster = () => [
    data.squad.name, t("SquadDetail.8"),
    ...members.map(member => {
      const names = selected.filter(skill => member.skill_ids?.includes(skill.id)).map(skill => skill.name);
      return [member.name, member.is_leader ? t("SquadDetail.10") : member.role, names.join(", ")].filter(Boolean).join(" · ");
    }),
  ].join("\n");
  const download = (value: unknown) => {
    if (!doc) return;
    const base64 = str(asRecord(value).dataBase64);
    const link = doc.createElement("a");
    if (base64.length % 4 === 0 && /^UEsDB[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      link.download = "squad.zip";
      link.href = "data:application/zip;base64," + base64;
    } else {
      link.download = "squad.txt";
      link.href = "data:text/plain;charset=utf-8," + encodeURIComponent(roster());
      toast.show(t("TeamOps.binaryRequired"));
    }
    link.click();
  };
  if (!members.some(member => member.is_leader)) return <Text style={ui.s.muted}>{t("TeamOps.forbidden")}</Text>;
  return (
    <>
      <Text style={ui.s.label}>{t("SquadDetail.8")}</Text>
      <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
        {candidates.map(member => choice(member.key, member.name, member.is_leader))}
      </View>
      <Text style={ui.s.label}>{t("AgentDetail.2")}</Text>
      <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
        {skills.map(skill => choice(skill.id, skill.name))}
      </View>
      <Btn ui={ui} icon="Copy" label={t("TeamOps.copyRoster")} onPress={async () => {
        try {
          await copyText(roster());
          toast.show(t("TeamOps.copied"), { variant: "success" });
        } catch {
          toast.error(t("TeamOps.copyFailed"));
        }
      }} />
      {doc ? <Confirm ui={ui} tone="primary" icon="Download" label={t("TeamOps.downloadZip")} busy={busy}
        message={t("TeamOps.zipConfirm")} onPress={() => write({ method: "POST", path,
          body: { include_member_keys: members.map(member => member.key), include_skill_ids: selected.map(skill => skill.id) },
        }, download)} /> : null}
    </>
  );
}
