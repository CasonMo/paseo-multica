import { Modal } from "@getpaseo/plugin/client/ui";
import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useWorkbench } from "../../app/context";
import { usePagedQuery, useQuery, type ApiFn } from "../../data/api";
import { CATEGORY_META, statusLabel } from "../../data/model";
import { t } from "../../i18n/i18n";
import { Btn, Card, Chips, Divider, Dot, ErrorNote, Field, IconBtn, LoadingRow, SectionHeader, Select, Tag, useUi, type Ui } from "../../ui/bits";
import { ColorSelect } from "../../ui/ColorSelect";
import { Confirm, useMembers } from "../team/Controls";
import { validId } from "../issues/detail/detail";
import {
  actionTargets, archiveRequest, blank, canPark, categories, definitionBody, paths, propertyIcons, propertyTypes, readCatalog,
  reorder, statusIcons, type Draft, type Entry, type Kind, type Option,
} from "./issueSettingsModel";

const titles = { property: "Fields.properties", status: "Fields.statuses", action: "Detail.quick" };
const failureKeys: Record<string, string> = {
  issue_status_in_use: "Fields.inUse", issue_status_in_workflow: "Fields.inWorkflow",
  status_has_workflow_handoff: "Fields.handoff",
};

export function IssueSettings() {
  const { theme, compact, api, server, workspaceId, scopeKey, user, toast, bootstrapError } = useWorkbench();
  const ui = useUi(theme, compact);
  const [kind, setKind] = useState<Kind>("property");
  const [editing, setEditing] = useState<Entry | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const ready = !!(server && user && validId(workspaceId) && !bootstrapError);
  const directory = useMembers(ready);
  const admin = !directory.error && directory.canManage();
  const member = !directory.error && directory.members.some(item => item.user_id === user?.id && item.role === "member");
  const writable = admin || (kind === "action" && member);
  const query = useQuery(api, ready ? paths[kind] : null, {
    query: { include_archived: true }, select: data => readCatalog(kind, data, workspaceId, user?.id ?? ""),
  }, scopeKey);
  if (!ready) return <Card ui={ui}><Text style={ui.s.muted}>{t("LocalRuntime.scope")}</Text></Card>;

  const entries = query.data ?? [];
  const active = entries.filter(item => !item.archived);
  const archived = entries.filter(item => item.archived);
  const full = (kind === "property" && active.length >= 20) || (kind === "action" && active.length >= 30);
  const allowed = (item: Entry) => writable && (admin || (item.kind === "action" && item.visibility === "private"));
  const write = async (request: Parameters<ApiFn>[0]) => {
    if (!writable || writing.current || query.error) return;
    writing.current = true;
    setBusy(true);
    try {
      const result = await api(request);
      if (result.ok) {
        setEditing(null);
        toast.show(t("TeamOps.saved"), { variant: "success" });
      } else if (result.code && Object.hasOwn(failureKeys, result.code)) toast.error(t(failureKeys[result.code]));
      else if (result.status === 409) toast.error(t(kind === "property" ? "Fields.optionConflict" : "TeamOps.conflict"));
      else if (result.status === 400 && kind === "action") toast.error(t("Fields.actionRejected"));
      else toast.error(result.error ?? t("TeamOps.failed", { a: result.status }));
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const row = (item: Entry) => {
    const system = item.kind === "status" && item.is_system;
    const name = system ? statusLabel(item) : item.name;
    const path = paths[item.kind] + "/" + item.id;
    const archive = archiveRequest(item);
    const editable = allowed(item) && !!archive;
    const broken = item.kind === "action" && (item.target_missing || (item.visibility === "public" && !item.target_public));
    return (
      <View key={item.id} style={{ gap: 6 }}>
        <Divider ui={ui} />
        <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
          {item.kind === "status" ? <Dot color={item.color} size={10} /> : null}
          <Text style={[ui.s.h3, { flexShrink: 1 }]}>{name}</Text>
          {item.kind === "property" ? (
            <>
              <Tag ui={ui} label={t("Fields." + item.type)} tone="muted" />
              <Text style={ui.s.tiny}>{t("Fields.usage", { a: item.usage_count })}</Text>
            </>
          ) : item.kind === "status" ? (
            <>
              <Text style={ui.s.idText}>{item.key}</Text>
              {system ? <Tag ui={ui} label={t("Fields.system")} tone="muted" /> : null}
              {item.parks_agent ? <Tag ui={ui} label={t("Fields.parked")} tone="warning" /> : null}
              {item.archived ? <Text style={ui.s.tiny}>{t(CATEGORY_META[item.category].label)}</Text> : null}
            </>
          ) : (
            <>
              <Tag ui={ui} label={t(item.visibility === "public" ? "Nav.47" : "Docs.private")} tone="muted" />
              {broken ? <Tag ui={ui} label={t("Fields.broken")} tone="warning" /> : null}
              {item.target_name || !item.target ? <Text style={ui.s.tiny}>{item.target_name || t("Fields.commentOnly")}</Text> : null}
              <Text style={ui.s.tiny}>{t("Fields.uses", { a: item.use_count })}</Text>
            </>
          )}
        </View>
        {item.description ? <Text style={ui.s.muted} numberOfLines={2}>{item.description}</Text> : null}
        {item.kind === "action" ? <Text style={ui.s.body} numberOfLines={3}>{item.prompt}</Text> : null}
        {item.kind === "property" && item.options.length ? (
          <View style={[ui.s.row, { flexWrap: "wrap", gap: 5 }]}>
            {item.options.map(option => <Tag key={option.id} ui={ui} label={option.name} color={option.color} />)}
          </View>
        ) : null}
        {allowed(item) && (editable || (system && !item.archived)) ? (
          <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
            {editable ? <Btn ui={ui} icon="Pencil" label={t("AgentDetail.33")} disabled={busy} onPress={() => setEditing(item)} /> : null}
            {item.kind === "status" && !item.archived ? (
              <>
                {system && item.key === "backlog" ? (
                  <Confirm ui={ui} disabled={busy} label={t(item.parks_agent ? "Fields.resume" : "Fields.park")}
                    message={t(item.parks_agent ? "Fields.resumeConfirm" : "Fields.parkConfirm", { a: name })}
                    onPress={() => write({ method: "PATCH", path, body: { parks_agent: !item.parks_agent } })} />
                ) : null}
                {([-1, 1] as const).map(step => {
                  const body = reorder(active, item, step);
                  const label = t(step < 0 ? "Chat.moveUp" : "Chat.moveDown");
                  return body ? <Confirm key={step} ui={ui} label={label} icon={step < 0 ? "ArrowUp" : "ArrowDown"}
                    disabled={busy} message={t("Fields.moveConfirm", { a: name, b: label })}
                    onPress={() => write({ method: "PATCH", path: "/api/issue-statuses/reorder", body })} /> : null;
                })}
              </>
            ) : null}
            {editable && archive ? (
              <Confirm ui={ui} disabled={busy || broken || (item.archived && full)} tone={item.archived ? "ghost" : "danger"}
                label={t(item.archived ? "AgentDetail.34" : "AgentDetail.35")} icon={item.archived ? "History" : "Archive"}
                message={t(item.archived ? "Fields.restore" : "Fields.archive_" + item.kind, { a: name })}
                onPress={() => write(archive)} />
            ) : null}
            {item.kind === "action" ? <Confirm ui={ui} disabled={busy} tone="danger" label={t("SquadDetail.21")} icon="Trash2"
              message={t("Fields.deleteAction", { a: name })} onPress={() => write({ method: "DELETE", path })} /> : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Card ui={ui} style={{ gap: 10 }}>
      <SectionHeader ui={ui} title={t("Fields.title")} trailing={
        <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} busy={query.refreshing} onPress={query.refresh} />
      } />
      <Chips<Kind> ui={ui} value={kind} onChange={next => { setEditing(null); setKind(next); }} options={[
        { value: "property", label: t(titles.property), icon: "ListChecks" },
        { value: "status", label: t(titles.status), icon: "CircleDot" },
        { value: "action", label: t(titles.action), icon: "Zap" },
      ]} />
      {directory.error ? <ErrorNote ui={ui} message={directory.error} onRetry={directory.refresh} /> : null}
      {query.error ? <ErrorNote ui={ui} message={query.status === 404 ? t("Data.unsupported") : query.error} onRetry={query.refresh} />
        : !query.data ? <LoadingRow ui={ui} /> : (
          <>
            <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
              <Text style={[ui.s.muted, ui.s.grow]}>{t(full ? "Fields.full" : "Fields.hint_" + kind)}</Text>
              {writable ? <Btn ui={ui} tone="primary" label={t("SettingsSections.30")} icon="Plus"
                disabled={busy || full} onPress={() => setEditing("new")} /> : null}
            </View>
            {!active.length ? <Text style={ui.s.tiny}>{t("Fields.empty")}</Text> : null}
            {kind === "status" ? categories.map(value => {
              const group = active.filter(item => item.kind === "status" && item.category === value);
              return group.length ? <View key={value} style={{ gap: 8 }}>
                <Text style={ui.s.label}>{t(CATEGORY_META[value].label)}</Text>
                {group.map(row)}
              </View> : null;
            }) : active.map(row)}
            {archived.length ? <Text style={ui.s.label}>{t("AgentDetail.28")}</Text> : null}
            {archived.map(row)}
          </>
        )}
      {editing && !query.error && (editing === "new" ? writable : allowed(editing)) ? (
        <Editor ui={ui} kind={kind} original={editing === "new" ? undefined : editing} admin={admin}
          busy={busy} close={() => setEditing(null)} save={body => write(editing === "new"
            ? { method: "POST", path: paths[kind], body }
            : { method: "PATCH", path: paths[editing.kind] + "/" + editing.id, body })} />
      ) : null}
    </Card>
  );
}

function Editor({ ui, kind, original, admin, busy, close, save }: {
  ui: Ui; kind: Kind; original?: Entry; admin: boolean; busy: boolean; close(): void; save(body: object): Promise<void>;
}) {
  const { api, scopeKey, user } = useWorkbench();
  const [draft, update] = useState<Draft>(() => original ?? blank(kind));
  const selecting = draft.kind === "action";
  const agents = usePagedQuery(api, selecting ? "/api/agents" : null, { pageSize: 100, autoExhaust: true }, scopeKey, "agents");
  const squads = usePagedQuery(api, selecting ? "/api/squads" : null, { pageSize: 100, autoExhaust: true }, scopeKey, "squads");
  const targets = useMemo(() => actionTargets(agents.items, squads.items), [agents.items, squads.items]);
  const checked = definitionBody(draft, original, targets);
  const removed = original?.kind === "property" && draft.kind === "property"
    ? original.options.filter(option => !draft.options.some(current => current.id === option.id)) : [];
  const message = draft.kind === "action" ? t(draft.visibility === "public" ? "Fields.share" : "Fields.privateSave", { a: draft.name })
    : t(draft.kind === "status" && !original ? "Fields.newStatus" : "Fields.save", { a: draft.name });
  const title = t(titles[kind]);
  return (
    <Modal open title={title} onOpenChange={open => !open && !busy && close()}>
      <Modal.Content>
        <View style={{ gap: 10 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={draft.name} autoFocus maxLength={kind === "status" ? 64 : 32}
            onChangeText={name => update({ ...draft, name })} />
          <Field ui={ui} label={t("AgentDetail.97")} value={draft.description} maxLength={kind === "status" ? 256 : kind === "action" ? 200 : 500}
            onChangeText={description => update({ ...draft, description })} />
          {draft.kind === "property" ? (
            <>
              <Text style={ui.s.label}>{t("IssueDetail.82")}</Text>
              <Select ui={ui} value={draft.type} disabled={!!original} onChange={type => update({ ...draft, type })}
                options={propertyTypes.map(value => ({ value, label: t("Fields." + value) }))} />
              <Text style={ui.s.label}>{t("Fields.icon")}</Text>
              <Select ui={ui} value={draft.icon} onChange={icon => update({ ...draft, icon })}
                options={propertyIcons.map(value => ({
                  value, label: value ? t("Fields.icon_" + value.replaceAll("-", "_")) : t("Workflows.22"),
                  icon: value.replace(/(^|-)(\w)/g, match => match.slice(-1).toUpperCase()),
                }))} />
              {draft.type === "select" || draft.type === "multi_select" ? (
                <Options ui={ui} options={draft.options} change={options => update({ ...draft, options })} />
              ) : null}
            </>
          ) : draft.kind === "status" ? (
            <>
              <Text style={ui.s.label}>{t("Fields.category")}</Text>
              <Select ui={ui} value={draft.category} disabled={!!original} searchable={false}
                options={categories.map(value => ({ value, label: t(CATEGORY_META[value].label) }))}
                onChange={category => update({ ...draft, category })} />
              {original ? <Text style={ui.s.idText}>{draft.key}</Text> :
                <Field ui={ui} code label={t("Fields.key")} hint={t("Fields.keyHint")} maxLength={32}
                  value={draft.key} onChangeText={key => update({ ...draft, key })} />}
              <ColorSelect ui={ui} label={t("Fields.hex")} value={draft.color} onChange={color => update({ ...draft, color })} />
              <Text style={ui.s.label}>{t("Fields.icon")}</Text>
              <Select ui={ui} value={draft.icon} onChange={icon => update({ ...draft, icon })} searchable={false}
                options={statusIcons.map(value => ({ value, label: value ? t("Fields.icon_" + value) : t("Workflows.22") }))} />
              {canPark(draft.category) ? (
                <>
                  <Text style={ui.s.label}>{t("Fields.park")}</Text>
                  <Chips ui={ui} value={String(draft.parks_agent)} onChange={value => update({ ...draft, parks_agent: value === "true" })}
                    options={[{ value: "false", label: t("Views.no") }, { value: "true", label: t("Views.yes") }]} />
                  <Text style={ui.s.tiny}>{t("Fields.parkingHint")}</Text>
                </>
              ) : null}
            </>
          ) : (
            <>
              <Text style={ui.s.label}>{t("TeamOps.visibility")}</Text>
              <Chips<"public" | "private"> ui={ui} value={draft.visibility} onChange={visibility => update({ ...draft, visibility })}
                options={admin ? [{ value: "private", label: t("Fields.creator") }, { value: "public", label: t("Nav.47") }]
                  : [{ value: "private", label: t("Docs.private") }]} />
              {original?.kind === "action" && original.created_by_id !== user?.id && draft.visibility === "private"
                ? <Text style={[ui.s.muted, { color: ui.c.warning }]}>{t("Fields.loseAccess")}</Text> : null}
              <Text style={ui.s.label}>{t("Fields.target")}</Text>
              <Select ui={ui} value={draft.target} placeholder={t("CreateIssue.pickCreator")} onChange={target => update({ ...draft, target })}
                options={[
                  { value: "", label: t("Fields.commentOnly"), icon: "MessageSquare" },
                  ...targets.filter(item => draft.visibility === "private" || item.public).map(item => ({
                    value: item.value, label: item.name, icon: item.type === "squad" ? "Users" : "Bot",
                  })),
                ]} />
              {agents.loading || squads.loading ? <LoadingRow ui={ui} /> : null}
              {agents.error ? <ErrorNote ui={ui} message={agents.error} onRetry={agents.refresh} /> : null}
              {squads.error ? <ErrorNote ui={ui} message={squads.error} onRetry={squads.refresh} /> : null}
              {draft.visibility === "public" ? <Text style={ui.s.tiny}>{t("Fields.publicHint")}</Text> : null}
              <Field ui={ui} multiline label={t("Fields.prompt")} value={draft.prompt} maxLength={4000}
                hint={t("Fields.promptHint")} onChangeText={prompt => update({ ...draft, prompt })} />
            </>
          )}
          {typeof checked === "string" ? <Text style={ui.s.muted}>{t(checked)}</Text> : null}
          <View style={[ui.s.row, { flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={close} />
            <Confirm ui={ui} tone={removed.length ? "danger" : "primary"} busy={busy} disabled={typeof checked === "string"}
              label={t(original ? "AgentDetail.72" : "SettingsSections.30")}
              message={removed.length ? t("Fields.removeOptions", { a: draft.name, b: removed.map(item => item.name).join(", ") }) : message}
              onPress={() => { if (typeof checked !== "string") return save(checked); }} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

function Options({ ui, options, change }: { ui: Ui; options: Option[]; change(items: Option[]): void }) {
  return (
    <View style={{ gap: 8 }}>
      {options.map((option, index) => {
        const replace = (next: Option) => change(options.map(item => item === option ? next : item));
        return (
          <View key={option.id ?? index} style={[ui.s.row, { gap: 6, alignItems: "flex-end" }]}>
            <View style={ui.s.grow}>
              <Field ui={ui} label={t("Fields.option", { a: index + 1 })} value={option.name} maxLength={32}
                onChangeText={name => replace({ ...option, name })} />
            </View>
            <View style={{ width: 128 }}>
              <ColorSelect ui={ui} label={t("Labels.42")} value={option.color} onChange={color => replace({ ...option, color })} />
            </View>
            <IconBtn ui={ui} label={t("SquadDetail.12", { a: option.name || index + 1 })} icon="Trash2" color={ui.c.danger}
              onPress={() => change(options.filter(item => item !== option))} />
          </View>
        );
      })}
      <Btn ui={ui} label={t("Fields.addOption")} icon="Plus" disabled={options.length >= 200}
        onPress={() => change([...options, { name: "", color: "#3b82f6" }])} />
    </View>
  );
}
