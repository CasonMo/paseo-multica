import { Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { LabelPanel } from "./AgentDetail";
import { asList, asRecord, str, useQuery } from "../../data/api";
import { Btn, Card, Chips, ErrorNote, Field, LoadingRow, Select, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDateTime, type Skill } from "../../data/model";
import { AccessPicker, Confirm, useMembers, useTeamWrite, type Member } from "./Controls";
import { redacted, validSkillPath, validSkillSource, type Audience } from "./logic";

type SkillFile = { id?: string; path: string; content: string };
type SkillContent = Skill & { content: string; files: SkillFile[] };
type Detail = SkillContent & {
  revision: number;
  created_by?: string;
  config?: { origin?: { type?: string } };
  visibility: "workspace" | "members";
  visible_to: string[];
};
type Version = { version: number; created_at: string; restored_from_version?: number };
type Tab = "content" | "versions" | "labels";

export function SkillModal({ ui, target, onClose, onSaved }: {
  ui: Ui;
  target: Skill | "create" | "import";
  onClose(): void;
  onSaved(): void;
}) {
  const { api, toast } = useWorkbench();
  const id = typeof target === "object" ? target.id : null;
  const path = `/api/skills/${id}`;
  const detail = useQuery<Detail>(api, id ? path : null);
  const directory = useMembers();
  const skill = detail.data && detail.data.id === id ? detail.data : null;
  const editable = Boolean(skill && directory.canManage(skill.created_by));
  const [tab, setTab] = useState<Tab>("content");
  const [editing, setEditing] = useState<Detail | null>(null);
  const { busy, write } = useTeamWrite();

  const saved = () => {
    toast.show(t("TeamOps.saved"), { variant: "success" });
    onSaved();
    if (!id) return onClose();
    setEditing(null);
    setTab("content");
    detail.refresh();
  };
  const title = target === "create" ? t("TeamOps.newSkill") : target === "import" ? t("TeamOps.importSkill") : target.name;
  return (
    <Modal title={skill?.name || title} open onOpenChange={next => !next && onClose()}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12 }}>
          {directory.error ? <ErrorNote ui={ui} message={t("TeamOps.directoryError")} onRetry={directory.refresh} /> : null}
          {target === "create" || editing ? (
            <SkillForm ui={ui} skill={editing} members={directory.members} saved={saved} cancel={() => editing ? setEditing(null) : onClose()} />
          ) : target === "import" ? (
            <ImportSkill ui={ui} members={directory.members} saved={saved} />
          ) : detail.error || (!detail.loading && !skill) ? (
            <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={detail.refresh} />
          ) : !skill ? <LoadingRow ui={ui} /> : (
            <>
              <Chips<Tab> ui={ui} value={tab} onChange={setTab} options={[
                { value: "content", label: t("IssueDetail.78") },
                { value: "versions", label: t("Docs.56") },
                { value: "labels", label: t("AgentDetail.5") },
              ]} />
              {tab === "versions" ? (
                <SkillVersions ui={ui} path={path} editable={editable} saved={saved} />
              ) : tab === "labels" ? (
                <LabelPanel ui={ui} resource="skill" id={skill.id} editable={editable} />
              ) : (
                <>
                  <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                    <Tag ui={ui} label={skill.visibility === "members" ? t("TeamOps.members") : t("Nav.47")} />
                    <Tag ui={ui} label={t("TeamOps.revision", { a: skill.revision })} />
                    {editable ? (
                      <>
                        {redacted(skill, "name", "description", "content") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
                          <Btn ui={ui} label={t("AgentDetail.33")} icon="Pencil" disabled={busy} onPress={() => setEditing(skill)} />}
                        {["github", "skills_sh", "clawhub"].includes(skill.config?.origin?.type ?? "") ? (
                          <Confirm ui={ui} label={t("TeamOps.syncSource")} icon="RefreshCw" busy={busy}
                            message={t("TeamOps.syncConfirm", { a: skill.name })}
                            onPress={() => write({ method: "POST", path: path + "/refresh" }, saved)} />
                        ) : null}
                        <Confirm ui={ui} tone="danger" label={t("SquadDetail.21")} busy={busy}
                          message={t("TeamOps.deleteSkill", { a: skill.name })}
                          onPress={() => write({ method: "DELETE", path }, () => { onSaved(); onClose(); })} />
                      </>
                    ) : null}
                  </View>
                  <SkillBody ui={ui} skill={skill} />
                  {editable && Number.isSafeInteger(skill.revision) ? (
                    <SkillFiles ui={ui} skill={skill} saved={saved} />
                  ) : null}
                </>
              )}
            </>
          )}
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}

function SkillForm({ ui, skill, members, saved, cancel }: {
  ui: Ui;
  skill: Detail | null;
  members: Member[];
  saved(): void;
  cancel(): void;
}) {
  const { user } = useWorkbench();
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [content, setContent] = useState(skill?.content ?? "");
  const [audience, change] = useState<Audience>(skill?.visibility ?? "workspace");
  const [selected, select] = useState(skill?.visible_to ?? []);
  const { busy, write } = useTeamWrite();
  const invalid = !name.trim() || !content.trim() || Boolean(skill && (!Number.isSafeInteger(skill.revision) || skill.revision <= 0));
  const submit = () => {
    if (invalid) return;
    return write({
      method: skill ? "PUT" : "POST",
      path: skill ? `/api/skills/${skill.id}` : "/api/skills",
      body: {
        name: name.trim(), description: description.trim(), content, base_revision: skill?.revision,
        visibility: audience, visible_to: audience === "members" ? selected : [],
      },
    }, saved);
  };
  return (
    <>
      <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} />
      <Field ui={ui} label={t("AgentDetail.97")} value={description} onChangeText={setDescription} multiline />
      <Field ui={ui} label={t("TeamOps.skillContent")} value={content} onChangeText={setContent} multiline code />
      <AccessPicker {...{ ui, members, audience, change, selected, select }} skill owner={skill?.created_by ?? user?.id} />
      <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
        <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={cancel} />
        <Confirm ui={ui} label={t(skill ? "AgentDetail.72" : "SettingsSections.30")} disabled={invalid} busy={busy} tone="primary"
          message={skill ? t("TeamOps.updateSkill", { a: skill.name }) :
            t("TeamOps.createSkill", { a: name.trim(), b: t(audience === "workspace" ? "Nav.47" :
              selected.length ? "TeamOps.members" : "TeamOps.creatorOnly") })} onPress={submit} />
      </View>
    </>
  );
}

function SkillBody({ ui, skill }: { ui: Ui; skill: SkillContent }) {
  const [path, setPath] = useState("");
  const files = skill.files ?? [];
  const file = files.find(item => item.path === path);
  return (
    <>
      {skill.description ? <Text style={ui.s.muted}>{skill.description}</Text> : null}
      {files.length ? (
        <Select ui={ui} value={file?.path ?? ""} onChange={setPath} options={[
          { value: "", label: t("TeamOps.skillContent") },
          ...files.map(item => ({ value: item.path, label: item.path })),
        ]} />
      ) : null}
      <Card ui={ui}>
        <ScrollView style={{ maxHeight: 230 }} nestedScrollEnabled>
          <Text selectable style={ui.s.mono}>{file ? file.content : skill.content}</Text>
        </ScrollView>
      </Card>
    </>
  );
}

function SkillFiles({ ui, skill, saved }: { ui: Ui; skill: Detail; saved(): void }) {
  const { busy, write } = useTeamWrite();
  const [draft, setDraft] = useState<(SkillFile & { revision: number }) | null>(null);
  const path = `/api/skills/${skill.id}/files`;
  const done = () => { setDraft(null); saved(); };
  const valid = draft && validSkillPath(draft.path) && !skill.files?.some(item => item.path === draft.path && item.id !== draft.id);
  return draft ? (
    <>
      {draft.id ? <Text style={ui.s.label}>{draft.path}</Text> :
        <Field ui={ui} label={t("TeamOps.filePath")} value={draft.path} onChangeText={value => setDraft({ ...draft, path: value })} code />}
      {!valid ? <Text style={ui.s.tiny}>{t("TeamOps.pathHint")}</Text> : null}
      <Field ui={ui} label={t("TeamOps.fileBody")} value={draft.content} onChangeText={content => setDraft({ ...draft, content })} code multiline />
      <View style={[ui.s.row, { gap: 8 }]}>
        <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setDraft(null)} />
        <Confirm ui={ui} label={t("AgentDetail.72")} disabled={!valid} busy={busy} tone="primary"
          message={t("TeamOps.writeFile", { a: draft.path })}
          onPress={() => write({ method: "PUT", path, body: { path: draft.path, content: draft.content, base_revision: draft.revision } }, done)} />
      </View>
    </>
  ) : (
    <>
      <Btn ui={ui} label={t("TeamOps.addFile")} icon="Plus" onPress={() => setDraft({ path: "", content: "", revision: skill.revision })} />
      {skill.files?.map(file => (
        <View key={file.path} style={[ui.s.row, { gap: 6 }]}>
          <Text style={[ui.s.tiny, ui.s.grow]}>{file.path}</Text>
          {redacted(file, "path", "content") ? <Tag ui={ui} label={t("TeamOps.redacted")} /> :
            <Btn ui={ui} label={t("AgentDetail.33")} disabled={busy} onPress={() => setDraft({ ...file, revision: skill.revision })} />}
          {file.id ? <Confirm ui={ui} label={t("SquadDetail.21")} tone="danger" busy={busy} message={t("TeamOps.deleteFile", { a: file.path })}
            onPress={() => write({ method: "DELETE", path: path + "/" + file.id, query: { base_revision: skill.revision } }, done)} /> : null}
        </View>
      ))}
    </>
  );
}

function SkillVersions({ ui, path, editable, saved }: { ui: Ui; path: string; editable: boolean; saved(): void }) {
  const { api } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const versions = useQuery(api, path + "/versions", { select: data => asList<Version>(data, "versions") });
  const [selected, select] = useState("");
  const number = selected || String(versions.data?.[0]?.version ?? "");
  const versionPath = path + "/versions/" + number;
  const preview = useQuery<SkillContent & Version>(api, number ? versionPath : null);
  if (versions.error) return <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={versions.refresh} />;
  if (versions.loading && !versions.data) return <LoadingRow ui={ui} />;
  if (!number) return <Text style={ui.s.muted}>{t("TeamOps.noHistory")}</Text>;
  const snapshot = preview.data;
  return (
    <>
      <Select ui={ui} value={number} onChange={select} options={(versions.data ?? []).map(row => ({
        value: String(row.version), label: t("TeamOps.version", { a: row.version, b: fmtDateTime(row.created_at) }),
      }))} />
      {preview.error ? <ErrorNote ui={ui} message={t("TeamOps.loadFailed")} onRetry={preview.refresh} /> :
        snapshot && String(snapshot.version) === number ? (
          <>
            <Text style={ui.s.label}>{snapshot.name}</Text>
            <SkillBody key={number} ui={ui} skill={snapshot} />
            {editable ? <Confirm ui={ui} tone="danger" label={t("AgentDetail.34")} icon="History" busy={busy}
              message={t("TeamOps.restoreVersion", { a: number })}
              onPress={() => write({ method: "POST", path: versionPath + "/restore" }, saved)} /> : null}
          </>
        ) : <LoadingRow ui={ui} />}
    </>
  );
}

function ImportSkill({ ui, members, saved }: { ui: Ui; members: Member[]; saved(): void }) {
  const { api, user, toast } = useWorkbench();
  const { busy, write } = useTeamWrite();
  const [url, setUrl] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [matches, setMatches] = useState<{ name: string; url: string }[] | null>(null);
  const [audience, change] = useState<Audience>("workspace");
  const [selected, select] = useState<string[]>([]);
  const [rename, setRename] = useState("fail");
  const find = async () => {
    setLoading(true);
    setMatches(null);
    const result = await api({ method: "GET", path: "/api/skills/search", query: { q: search.trim() } });
    setLoading(false);
    if (!result.ok) return toast.error(t("TeamOps.loadFailed"));
    setMatches(asList(result.data).flatMap(item => {
      const link = str(asRecord(item).url);
      return validSkillSource(link) ? [{ name: str(item.name), url: link }] : [];
    }));
  };
  return (
    <>
      <Field ui={ui} label={t("TeamOps.searchHub")} value={search} onChangeText={setSearch} maxLength={120} hint={t("TeamOps.searchHint")} />
      <Btn ui={ui} label={t("Nav.11")} busy={loading} disabled={!search.trim()} onPress={find} />
      {matches?.length === 0 ? <Text style={ui.s.muted}>{t("Team.30")}</Text> : null}
      {matches?.length ? <Select ui={ui} value={url} onChange={setUrl}
        options={matches.map(item => ({ value: item.url, label: item.name }))} /> : null}
      <Field ui={ui} label={t("TeamOps.sourceUrl")} value={url} onChangeText={setUrl} maxLength={2048} hint={t("TeamOps.sourceHint")} />
      <Chips ui={ui} value={rename} onChange={setRename} options={[
        { value: "fail", label: t("TeamOps.stopDuplicate") },
        { value: "rename", label: t("TeamOps.renameDuplicate") },
      ]} />
      <AccessPicker {...{ ui, members, audience, change, selected, select }} skill owner={user?.id} />
      <Confirm ui={ui} label={t("TeamOps.importSkill")} tone="primary" busy={busy} disabled={!validSkillSource(url.trim())}
        message={t("TeamOps.importConfirm", { a: url.trim() })}
        onPress={() => write({ method: "POST", path: "/api/skills/import", body: {
          url: url.trim(), on_conflict: rename, visibility: audience, visible_to: audience === "members" ? selected : [],
        } }, saved)} />
    </>
  );
}
