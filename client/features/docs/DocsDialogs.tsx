import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Btn, Chips, ErrorNote, Field, Select, useUi } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { docParent, folderChoices, folderSelfAndDescendants, moveDocBody, validDocId, type Doc, type DocFolder, type DocTarget, type DocVisibility } from "./docs";
import { claimLegacyDraft, draftKey, previewLegacyDraft, type DocDraft } from "./drafts";

export type DocNameForm = {
  mode: "create-doc" | "create-folder" | "rename-doc" | "rename-folder";
  parentId?: string | null;
  target?: DocTarget;
  visibility?: DocVisibility;
};

function AccessPicker({ value, onChange }: { value: DocVisibility; onChange(value: DocVisibility): void }) {
  const { theme, compact } = useWorkbench();
  const ui = useUi(theme, compact);
  return (
    <Chips
      ui={ui}
      options={[
        { value: "workspace", label: t("Docs.workspace") },
        { value: "private", label: t("Docs.private") },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

function formTitle(form: DocNameForm): string {
  if (form.mode === "create-doc") return t("Docs.2");
  if (form.mode === "create-folder") return t("Docs.3");
  return t("Docs.4");
}

export function DocNameDialog({ form, onClose }: { form: DocNameForm | null; onClose(): void }) {
  const ctx = useWorkbench();
  const { theme, compact, api, navigate } = ctx;
  const ui = useUi(theme, compact);
  const [name, setName] = useState("");
  const locked = form?.target?.item.title_redacted;
  const [visibility, setVisibility] = useState<DocVisibility>("workspace");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!form) return;
    setName(form.target?.item.title ?? "");
    setVisibility(form.visibility ?? "workspace");
    setError(null);
  }, [form]);

  const submit = async () => {
    if (!form || busy || locked) return;
    const title = name.trim();
    if (!title) return setError(t("Docs.17"));
    if (form.mode === "rename-doc" && (form.target?.kind !== "doc" || !form.target.item.revision)) {
      return setError(t("Docs.renameConflict"));
    }
    const access = form.visibility ? { visibility } : {};
    setBusy(true);
    setError(null);
    let result;
    if (form.mode === "create-doc") {
      result = await api({ method: "POST", path: "/api/docs", body: { title, content: "", folder_id: form.parentId ?? null, ...access } });
    } else if (form.mode === "create-folder") {
      result = await api({ method: "POST", path: "/api/doc-folders", body: { title, parent_id: form.parentId ?? null, ...access } });
    } else if (form.mode === "rename-doc") {
      if (!form.target || form.target.kind !== "doc") return;
      result = await api({
        method: "PATCH",
        path: `/api/docs/${form.target.item.id}`,
        body: { title, base_revision: form.target.item.revision },
      });
    } else {
      if (!form.target || form.target.kind !== "folder") return;
      result = await api({ method: "PATCH", path: `/api/doc-folders/${form.target.item.id}`, body: { title } });
    }
    setBusy(false);
    if (!result.ok) return setError(result.status === 409 ? t("Docs.renameConflict") : result.error ?? t("Docs.31"));

    if (form.mode === "create-doc") {
      const created = result.data as { id?: string } | null;
      if (validDocId(created?.id)) navigate("docs", { id: created.id, edit: "1" });
    }
    onClose();
  };

  return (
    <Modal
      title={form ? formTitle(form) : t("Docs.1")}
      icon={<Icon name="FileText" size={16} color={ui.c.muted} />}
      open={Boolean(form)}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Modal.Content>
        <View style={{ gap: 12 }}>
          {form?.visibility && !form.parentId ? <AccessPicker value={visibility} onChange={setVisibility} /> : null}
          {form && !form.target ? (
            <Text style={ui.s.tiny}>{!form.visibility ? t("Docs.unknownAccess") : visibility === "private" ? t("Docs.privateNote") : t("Docs.workspaceNote")}</Text>
          ) : null}
          {locked ? <Text style={[ui.s.body, { color: ui.c.warning }]}>{t("Docs.redacted", { a: t("Docs.45") })}</Text> : <Field
            ui={ui}
            label={form?.mode.includes("folder") ? t("Docs.98") : t("Docs.45")}
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={form?.mode.includes("folder") ? 200 : 300}
            placeholder={form?.mode.includes("folder") ? t("Docs.98") : t("Docs.12")}
          />}
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
            <Btn ui={ui} label={t("Docs.15")} onPress={onClose} disabled={busy} />
            <Btn
              ui={ui}
              label={form?.target ? t("Docs.4") : t("Docs.16")}
              tone="primary"
              busy={busy}
              disabled={locked || !name.trim() || name.trim() === form?.target?.item.title}
              onPress={() => void submit()}
            />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function LegacyDraftDialog({ doc, onClaim, onClose }: {
  doc: Doc;
  onClaim(draft: DocDraft): void;
  onClose(): void;
}) {
  const { theme, compact, server, user, workspaces, scopeKey, workspaceId } = useWorkbench();
  const ui = useUi(theme, compact);
  const workspace = workspaces.find(item => item.id === doc.workspace_id);
  const [preview, setPreview] = useState<ReturnType<typeof previewLegacyDraft>>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = server && user?.id && workspace && workspaceId === doc.workspace_id;

  const proceed = () => {
    if (!ready) return;
    if (!preview) {
      const source = previewLegacyDraft(doc);
      setPreview(source);
      setError(source ? null : t("Docs.legacyUnavailable"));
      return;
    }
    const draft = claimLegacyDraft(draftKey(scopeKey, doc.id), doc, preview);
    if (!draft) return setError(t("Docs.legacyBlocked"));
    onClaim(draft);
  };

  return (
    <Modal title={t("Docs.legacy")} open onOpenChange={next => { if (!next) onClose(); }}>
      <Modal.Content>
        <View style={ui.s.gap12}>
          {ready ? <Text style={ui.s.label}>{server.name} · {user.name} · {workspace.name} · {doc.title || t("Docs.12")}</Text> : null}
          <Text style={[ui.s.body, { color: ui.c.warning }]}>{t(preview ? "Docs.legacyReview" : "Docs.legacySource")}</Text>
          {preview ? (
            <ScrollView style={{ maxHeight: 260 }}>
              <Text style={ui.s.label}>{t("Docs.latest", { a: doc.revision })}</Text>
              <Text style={ui.s.body} selectable>{doc.title}</Text>
              <Text style={ui.s.body} selectable>{doc.content}</Text>
              <Text style={[ui.s.label, { marginTop: 12 }]}>{t("Docs.local")}</Text>
              <Text style={ui.s.body} selectable>{preview.title}</Text>
              <Text style={ui.s.body} selectable>{preview.content}</Text>
            </ScrollView>
          ) : null}
          {error || !ready ? <ErrorNote ui={ui} message={error ?? t("Docs.legacyUnavailable")} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Docs.15")} onPress={onClose} />
            <Btn ui={ui} label={t(preview ? "Docs.legacyClaim" : "Docs.legacyPreview")} tone="primary" disabled={!ready} onPress={proceed} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

interface MoveProps {
  folders: readonly DocFolder[];
  onClose(): void;
}

export function DocMoveDialog({ target, ...props }: MoveProps & { target: DocTarget | null }) {
  return target ? <MoveForm key={`${target.item.id}:${target.item.visibility}:${docParent(target)}`} target={target} {...props} /> : null;
}

function MoveForm({ target, folders, onClose }: MoveProps & { target: DocTarget }) {
  const { theme, compact, api, toast } = useWorkbench();
  const ui = useUi(theme, compact);
  const [visibility, setVisibility] = useState(target.item.visibility);
  const [destination, setDestination] = useState(docParent(target) ?? "__root__");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = useMemo(() => {
    const exclude = target.kind === "folder" ? folderSelfAndDescendants(folders, target.item.id) : undefined;
    return folderChoices(folders.filter((folder) => folder.visibility === visibility), exclude, t("Docs.23"));
  }, [folders, visibility, target]);
  const parent = destination === "__root__" ? null : destination;
  const choice = choices.find((option) => option.value === destination);
  const changeAccess = visibility !== target.item.visibility;
  const publishing = visibility === "workspace";
  const accessAction = publishing ? t("Docs.publish") : t("Docs.reclaim");
  const canMove = choice && (changeAccess || parent !== docParent(target));

  const submit = async () => {
    if (!canMove || busy) return;
    if (changeAccess && !confirming) return setConfirming(true);
    setBusy(true);
    setError(null);
    const result = await api({
      method: "POST",
      path: target.kind === "doc" ? `/api/docs/${target.item.id}/move` : `/api/doc-folders/${target.item.id}/move`,
      body: moveDocBody(target, parent, visibility),
    });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? t("Docs.30"));

    toast.show(t("Docs.96"), { variant: "success" });
    onClose();
  };

  return (
    <Modal
      title={t("Docs.21", { a: target.item.title || t("Docs.12") })}
      icon={<Icon name="FolderInput" size={16} color={ui.c.muted} />}
      open
      onOpenChange={(next) => { if (!next && !busy) onClose(); }}
    >
      <Modal.Content>
        <View style={{ gap: 12 }}>
          {confirming ? (
            <>
              <Text style={ui.s.label}>{t("Docs.accessDestination", { a: accessAction, b: choice?.label ?? "" })}</Text>
              <Text style={[ui.s.body, { color: ui.c.warning }]}>
                {publishing ? t("Docs.publishWarning") : t("Docs.reclaimWarning")}
              </Text>
              {target.kind === "folder" ? <Text style={ui.s.body}>{t("Docs.subtreeWarning")}</Text> : null}
            </>
          ) : (
            <>
              {visibility ? (
                <AccessPicker value={visibility} onChange={(next) => {
                  setVisibility(next);
                  setDestination(next === target.item.visibility ? docParent(target) ?? "__root__" : "__root__");
                  setError(null);
                }} />
              ) : null}
              <View style={ui.s.gap6}>
                <Text style={ui.s.label}>{t("Docs.22")}</Text>
                <Select ui={ui} value={destination} options={choices} onChange={setDestination} disabled={busy} />
              </View>
            </>
          )}
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Docs.15")} disabled={busy} onPress={confirming ? () => setConfirming(false) : onClose} />
            <Btn ui={ui} label={changeAccess ? accessAction : t("Docs.24")} tone={confirming ? "danger" : "primary"} busy={busy} disabled={!canMove} onPress={() => void submit()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function DocDeleteDialog({ target, onClose }: { target: DocTarget | null; onClose(): void }) {
  const ctx = useWorkbench();
  const { theme, compact, api, toast, navigate, page, params } = ctx;
  const ui = useUi(theme, compact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setError(null), [target]);

  const remove = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    const result = await api({
      method: "DELETE",
      path: target.kind === "doc" ? `/api/docs/${target.item.id}` : `/api/doc-folders/${target.item.id}`,
    });
    setBusy(false);
    if (!result.ok) {
      const message = result.code === "folder_not_empty" ? t("Docs.28", { a: target.item.title }) : result.error ?? t("Docs.29");
      return setError(message);
    }

    toast.show(t("Docs.97"), { variant: "success" });
    if (target.kind === "doc" && page === "docs" && params.id === target.item.id) navigate("docs");
    if (target.kind === "folder" && page === "docs" && params.folderId === target.item.id) navigate("docs");
    onClose();
  };

  return (
    <Modal
      title={target?.kind === "folder" ? t("Docs.27") : t("Docs.25")}
      icon={<Icon name="Trash2" size={16} color={ui.c.danger} />}
      open={Boolean(target)}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Modal.Content>
        <View style={{ gap: 12 }}>
          <Text style={ui.s.body}>
            {target?.kind === "folder"
              ? t("Docs.28", { a: target.item.title || t("Docs.12") })
              : t("Docs.26", { a: target?.item.title || t("Docs.12") })}
          </Text>
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
            <Btn ui={ui} label={t("Docs.15")} onPress={onClose} disabled={busy} />
            <Btn ui={ui} label={t("Docs.6")} tone="danger" busy={busy} onPress={() => void remove()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}
