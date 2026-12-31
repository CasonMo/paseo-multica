import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { asList, useQuery } from "../../data/api";
import { Btn, Chips, Empty, ErrorNote, IconBtn, LoadingRow, useUi, type Ui } from "../../ui/bits";
import { MarkdownWithHtml } from "../../ui/MarkdownWithHtml";
import { useWorkbench } from "../../app/context";
import {
  captureDocAnchor, childDocs, childFolders, folderAncestors, parseDoc, revealDocQuote, validDocId,
  type Doc, type DocAnchor, type DocBody, type DocTarget,
} from "./docs";
import { DocDeleteDialog, DocMoveDialog, DocNameDialog, LegacyDraftDialog } from "./DocsDialogs";
import { DocsTreePanel, MenuRow, useDocsTree } from "./DocsNav";
import { clearDraft, docBodyTooLong, draftConflict, draftKey, draftPatch, editDraft, finishDraft, readDraft, writeDraft, type DocDraft } from "./drafts";
import { DocIssueDialog, DocShareDialog } from "./DocActions";
import { useKeyboardInset } from "../../platform/use-keyboard-inset";
import { Confirm } from "../team/Controls";
import {
  displayMentions,
  relTime,
  type Agent,
  type DocComment,
  type DocTaskRun,
  type DocVersion,
} from "../../data/model";

interface MemberRow {
  id: string;
  user_id: string;
  name?: string;
  email?: string;
}

export function DocsPage({ docId, folderId, edit }: { docId?: string; folderId?: string; edit?: string }) {
  const ctx = useWorkbench();
  const { theme, compact, scopeKey } = ctx;
  const ui = useUi(theme, compact);
  if (validDocId(docId)) return <DocDetailPage key={draftKey(scopeKey, docId)} docId={docId} edit={edit === "1"} />;
  if (validDocId(folderId)) return <DocFolderPage key={folderId} folderId={folderId} />;
  return (
    <ScrollView contentContainerStyle={{ padding: compact ? 12 : 18, paddingBottom: 48 }}>
      <View style={{ maxWidth: 720, width: "100%", alignSelf: "center" }}>
        <DocsTreePanel variant="page" />
      </View>
    </ScrollView>
  );
}

function useActors() {
  const { api, workspaceId, user } = useWorkbench();
  const agents = useQuery<Agent[]>(
    api,
    "/api/agents",
    { query: { limit: 100 }, select: (data) => asList<Agent>(data, "agents") },
    `${workspaceId}:doc-agents`,
  );
  const members = useQuery<MemberRow[]>(
    api,
    workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { select: (data) => asList<MemberRow>(data, "members") },
    `${workspaceId}:doc-members`,
  );
  const name = (type: string, id: string): string => {
    if (type === "agent") {
      return agents.data?.find((agent) => agent.id === id)?.name ?? t("AgentDetail.23");
    }
    if (user?.id === id) return user.name;
    const member = members.data?.find((row) => row.user_id === id) ?? members.data?.find((row) => row.id === id);
    return member?.name ?? member?.email ?? t("Execution.11");
  };
  return { agents: agents.data ?? [], name };
}

function DocFolderPage({ folderId }: { folderId: string }) {
  const ctx = useWorkbench();
  const { theme, compact, navigate } = ctx;
  const ui = useUi(theme, compact);
  const tree = useDocsTree();
  const folders = tree.data?.folders ?? [];
  const docs = tree.data?.docs ?? [];
  const folder = folders.find((item) => item.id === folderId);
  const [nameForm, setNameForm] = useState<"doc" | "folder" | null>(null);
  const [moving, setMoving] = useState(false);
  const parentId = folderId;
  const dialogForm = useMemo(
    () => (nameForm ? { mode: nameForm === "doc" ? ("create-doc" as const) : ("create-folder" as const), parentId, visibility: folder?.visibility } : null),
    [nameForm, parentId, folder?.visibility],
  );
  const ancestors = folderAncestors(folders, folder?.parent_id ?? null);
  const children = childFolders(folders, folderId);
  const childDocumentList = childDocs(docs, folderId);

  return (
    <ScrollView contentContainerStyle={{ padding: compact ? 12 : 18, paddingBottom: 48, gap: 12 }}>
      <Breadcrumbs
        ui={ui}
        items={[
          { label: t("Docs.1"), onPress: () => navigate("docs") },
          ...ancestors.map((item) => ({
            label: item.title || t("Docs.12"),
            onPress: () => navigate("docs", { folderId: item.id }),
          })),
        ]}
        current={folder?.title ?? t("Docs.12")}
      />
      {tree.error ? (
        <ErrorNote ui={ui} message={tree.error} onRetry={tree.refresh} />
      ) : !folder && tree.loading ? (
        <LoadingRow ui={ui} label={t("Docs.37")} />
      ) : !folder ? (
        <Empty ui={ui} icon="FolderX" title={t("Docs.95")} description={t("Docs.54")} action={<Btn ui={ui} label={t("Docs.55")} onPress={() => navigate("docs")} />} />
      ) : (
        <>
          <View style={[ui.s.row, { gap: 10, flexWrap: "wrap" }]}>
            <View style={ui.s.grow}>
              <Text style={[ui.s.title, { fontSize: compact ? 18 : 21 }]}>{folder?.title || t("Docs.12")}</Text>
              <Text style={ui.s.muted}>
                {folder.visibility === "private" ? t("Docs.private") : folder.visibility ? t("Docs.workspace") : t("Docs.1")}
              </Text>
            </View>
            <Btn ui={ui} label={t("Docs.2")} icon="FilePlus2" tone="primary" onPress={() => setNameForm("doc")} />
            <Btn ui={ui} label={t("Docs.3")} icon="FolderPlus" onPress={() => setNameForm("folder")} />
            <Btn ui={ui} label={folder.visibility ? t("Docs.moveAccess") : t("Docs.5")} icon="FolderInput" onPress={() => setMoving(true)} />
          </View>
          {children.length === 0 && childDocumentList.length === 0 ? (
            <Empty
              ui={ui}
              icon="Folder"
              title={t("Docs.10")}
              description={t("Docs.11")}
              action={<Btn ui={ui} label={t("Docs.2")} icon="Plus" tone="primary" onPress={() => setNameForm("doc")} />}
            />
          ) : (
            <View style={{ gap: 2 }}>
              {children.map((item) => (
                <DocListRow
                  key={item.id}
                  ui={ui}
                  icon="Folder"
                  title={item.title || t("Docs.12")}
                  meta={t("Docs.99")}
                  onPress={() => navigate("docs", { folderId: item.id })}
                />
              ))}
              {childDocumentList.map((item) => (
                <DocListRow
                  key={item.id}
                  ui={ui}
                  icon="FileText"
                  title={item.title || t("Docs.12")}
                  meta={relTime(item.updated_at)}
                  onPress={() => navigate("docs", { id: item.id })}
                />
              ))}
            </View>
          )}
        </>
      )}
      <DocNameDialog
        form={dialogForm}
        onClose={() => setNameForm(null)}
      />
      <DocMoveDialog target={moving && folder ? { kind: "folder", item: folder } : null} folders={folders} onClose={() => setMoving(false)} />
    </ScrollView>
  );
}

function DocListRow({ ui, icon, title, meta, onPress }: { ui: Ui; icon: string; title: string; meta: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        ui.s.row,
        {
          gap: 10,
          paddingHorizontal: 12,
          paddingVertical: 9,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: ui.c.border,
          backgroundColor: ui.c.surface0,
        },
        hovered && { borderColor: ui.c.faint },
        pressed && ui.s.pressed,
      ]}
    >
      <Icon name={icon} size={16} color={ui.c.muted} />
      <Text numberOfLines={1} style={{ flex: 1, color: ui.c.fg, fontSize: 13.5 }}>
        {title}
      </Text>
      <Text style={{ color: ui.c.faint, fontSize: 11 }}>{meta}</Text>
    </Pressable>
  );
}

function Breadcrumbs({ ui, items, current }: { ui: Ui; items: { label: string; onPress(): void }[]; current: string }) {
  return (
    <View style={[ui.s.row, { gap: 5, flexWrap: "wrap" }]}>
      {items.map((item, index) => (
        <View key={`${item.label}:${index}`} style={[ui.s.row, { gap: 5 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={item.label} onPress={item.onPress}>
            <Text style={{ color: ui.c.muted, fontSize: 12 }}>{item.label}</Text>
          </Pressable>
          <Icon name="ChevronRight" size={11} color={ui.c.faint} />
        </View>
      ))}
      <Text numberOfLines={1} style={{ color: ui.c.fg, fontSize: 12, fontWeight: "500" }}>{current}</Text>
    </View>
  );
}

function DocDetailPage({ docId, edit }: { docId: string; edit: boolean }) {
  const ctx = useWorkbench();
  const { theme, compact, stacked, narrow, api, workspaceId, scopeKey, navigate, toast } = ctx;
  const ui = useUi(theme, compact);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const bodyRef = useRef<ComponentRef<typeof View>>(null);
  const bodyElement = () => Platform.OS === "web" ? bodyRef.current as unknown as DocBody | null : null;
  const keyboardInset = useKeyboardInset(rootRef);
  const tree = useDocsTree();
  const folders = tree.data?.folders ?? [];
  const path = `/api/docs/${docId}`;
  const doc = useQuery<Doc>(
    api,
    path,
    { pollMs: ctx.live ? 60000 : 15000, select: (data) => {
      const parsed = parseDoc(data, docId, workspaceId);
      if (!parsed) throw new Error(t("Docs.13"));
      return parsed;
    } },
    `${scopeKey}:${docId}`,
  );
  const current = doc.data;
  const key = draftKey(scopeKey, docId);
  const [draft, setDraft] = useState(() => readDraft(key));
  const [editing, setEditing] = useState(edit || Boolean(draft));
  const [memoryOnly, setMemoryOnly] = useState(false);
  const [previewContent, setPreviewContent] = useState(draft?.content ?? "");
  const [saving, setSaving] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [review, setReview] = useState<Doc | null>(null);
  const [editorTab, setEditorTab] = useState<"edit" | "preview">("edit");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [selectionAnchor, setSelectionAnchor] = useState<DocAnchor | null>(null);
  const [issueQuote, setIssueQuote] = useState<string | null>(null);
  const title = draft?.title ?? current?.title ?? "";
  const content = draft?.content ?? current?.content ?? "";
  const titleLocked = !!current?.title_redacted;
  const contentLocked = !!current?.content_redacted;
  const conflict = Boolean(draft && current && (rejected || draftConflict(draft, current)));
  const patch = current && draft && !conflict ? draftPatch(current, draft) : null;
  const mergePatch = current && draft && conflict && !rejected ? draftPatch(current, draft, true) : null;
  const blocked = draft && current && !conflict && !patch && (title !== current.title || content !== current.content);
  const tooLong = docBodyTooLong(content, current?.content ?? "");

  useEffect(() => {
    if (edit) navigate("docs", { id: docId });
  }, [edit, docId, navigate]);

  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(() => setPreviewContent(content), 150);
    return () => clearTimeout(timer);
  }, [content, editing]);

  useEffect(() => {
    setSelectionAnchor(null);
    if (editing || Platform.OS !== "web") return;
    type DomEvent = { target?: unknown };
    const dom = (globalThis as {
      document?: {
        addEventListener(type: string, listener: (event: DomEvent) => void): void;
        removeEventListener(type: string, listener: (event: DomEvent) => void): void;
      };
    }).document;
    if (!dom) return;
    const capture = () => {
      const anchor = captureDocAnchor(bodyElement());
      if (anchor) setSelectionAnchor(anchor);
    };
    const reset = (event: DomEvent) => {
      if (bodyElement()?.contains(event.target)) setSelectionAnchor(null);
    };
    dom.addEventListener("selectionchange", capture);
    dom.addEventListener("pointerdown", reset);
    return () => {
      dom.removeEventListener("selectionchange", capture);
      dom.removeEventListener("pointerdown", reset);
    };
  }, [editing, current?.revision]);

  const persist = (next: DocDraft) => {
    setDraft(next);
    setMemoryOnly(!writeDraft(key, next));
  };

  const change = (values: { title?: string; content?: string }) => {
    if (!current || saving || (titleLocked && values.title !== undefined) || (contentLocked && values.content !== undefined)) return;
    setSelectionAnchor(null);
    const next = editDraft(current, draft, values);
    if (next.title === undefined && next.content === undefined) {
      if (draft) clearDraft(key, draft);
      setDraft(null);
    } else persist(next);
  };

  const beginEdit = () => {
    if (!current) return;
    setEditing(true);
    setPreviewContent(content);
    setEditorTab("edit");
  };

  const discard = () => {
    if (draft) clearDraft(key, draft);
    setDraft(null);
    setDiscardOpen(false);
    setEditing(false);
    setRejected(false);
  };

  const save = async (body: typeof patch) => {
    if (!current || !draft || !body || saving || tooLong) return;
    setSaving(true);
    const result = await api({
      method: "PATCH",
      path,
      body,
    });
    setSaving(false);
    if (!result.ok) {
      if (result.status === 409) {
        setRejected(true);
        doc.refresh();
      } else {
        toast.error(result.error ?? t("Docs.31"));
      }
      return;
    }
    const saved = parseDoc(result.data, docId, workspaceId);
    if (!saved) return toast.error(t("Docs.31"));
    finishDraft(key, draft, saved);
    doc.setData(saved);
    setDraft(null);
    setEditing(false);
    setRejected(false);

    toast.show(t((result.data as { merged?: boolean }).merged ? "Data.merged" : "Docs.44"), { variant: "success" });
  };

  const reviewLatest = async () => {
    if (!current || saving) return;
    setSaving(true);
    const result = await api({ method: "GET", path, query: { flush: true } });
    setSaving(false);
    const latest = result.ok && parseDoc(result.data, docId, workspaceId);
    if (!latest) return toast.error(result.error ?? t("Docs.13"));
    doc.setData(latest);
    setShareOpen(false);
    if (draft) setReview(latest);
    else toast.show(t("Docs.collabPulled", { a: latest.revision }), { variant: "success" });
  };

  const keepMine = () => {
    if (!review || !draft) return;
    persist({ ...draft, baseRevision: review.revision, visibility: review.visibility ?? null });
    setRejected(false);
    setReview(null);
  };

  const docTarget: DocTarget | null = useMemo(() => (current ? { kind: "doc", item: current } : null), [current]);
  const ancestors = folderAncestors(folders, current?.folder_id ?? null);
  const titleForHeader = current?.title || t("Docs.12");

  return (
    <View ref={rootRef} style={[{ flex: 1 }, keyboardInset > 0 ? { marginBottom: keyboardInset } : null]}>
      <View
        style={[
          ui.s.row,
          {
            gap: 8,
            paddingHorizontal: compact ? 12 : 18,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: ui.c.line,
            flexWrap: "wrap",
          },
        ]}
      >
        {compact || stacked ? (
          <IconBtn ui={ui} icon="ArrowLeft" label={t("Docs.55")} onPress={() => navigate("docs")} size={16} />
        ) : null}
        <View style={{ flex: 1, minWidth: 160 }}>
          <Breadcrumbs
            ui={ui}
            items={[
              { label: t("Docs.1"), onPress: () => navigate("docs") },
              ...ancestors.map((folder) => ({
                label: folder.title || t("Docs.12"),
                onPress: () => navigate("docs", { folderId: folder.id }),
              })),
            ]}
            current={titleForHeader}
          />
        </View>
        {editing ? (
          <>
            <Btn ui={ui} label={t("Docs.15")} onPress={() => draft ? setDiscardOpen(true) : discard()} disabled={saving} />
            <Confirm ui={ui} label={t("Docs.42")} icon="Save" tone="primary" busy={saving} disabled={!patch || tooLong}
              message={t("Docs.saveConfirm", { a: titleForHeader })} onPress={() => save(patch)} />
          </>
        ) : (
          <Btn ui={ui} label={t("Docs.40")} icon="Pencil" onPress={beginEdit} disabled={!current} />
        )}
        {current ? <Btn ui={ui} icon="Share2" label={t("Docs.share")} onPress={() => setShareOpen(true)} /> : null}
        <IconBtn
          ui={ui}
          icon="MessageSquare"
          label={t("Docs.61")}
          color={commentsOpen ? ui.c.accent : ui.c.muted}
          onPress={() => {
            if (commentsOpen) setSelectionAnchor(null);
            setCommentsOpen(!commentsOpen);
          }}
        />
        {current && !editing ? <IconBtn ui={ui} icon="RefreshCw" label={t("Docs.52")} onPress={doc.refresh} /> : null}
        {current && !editing ? <IconBtn ui={ui} icon="History" label={t("Docs.56")} onPress={() => setHistoryOpen(true)} /> : null}
        {current && !editing ? <IconBtn ui={ui} icon="MoreHorizontal" label={t("Docs.18")} onPress={() => setMoreOpen(true)} /> : null}
      </View>

      {conflict ? (
        <View style={[ui.s.row, { gap: 8, paddingHorizontal: 18, paddingVertical: 8, backgroundColor: `${ui.c.warning}18`, flexWrap: "wrap" }]}>
          <Icon name="TriangleAlert" size={14} color={ui.c.warning} />
          <Text style={{ flex: 1, minWidth: 160, color: ui.c.fg, fontSize: 12.5 }}>{t("Docs.51")}</Text>
          {mergePatch ? <Confirm ui={ui} label={t("Data.merge")} disabled={saving || tooLong}
            message={t("Docs.mergeConfirm", { a: titleForHeader })} onPress={() => save(mergePatch)} /> : null}
          <Btn ui={ui} label={t("Docs.compare")} disabled={saving} onPress={() => void reviewLatest()} />
        </View>
      ) : null}
      {current && selectionAnchor ? (
        <View style={[ui.s.row, { gap: 8, paddingHorizontal: 14, paddingVertical: 6, flexWrap: "wrap", backgroundColor: ui.c.surface1 }]}>
          <Text style={[ui.s.muted, ui.s.grow]} numberOfLines={1}>{selectionAnchor.quote}</Text>
          {!editing && !commentsOpen ? <Btn ui={ui} icon="Quote" label={t("Docs.61")} onPress={() => setCommentsOpen(true)} /> : null}
          <Btn ui={ui} icon="CirclePlus" label={t("Docs.toIssue")} onPress={() => setIssueQuote(selectionAnchor.quote)} />
          <IconBtn ui={ui} icon="X" label={t("Docs.15")} onPress={() => setSelectionAnchor(null)} />
        </View>
      ) : null}

      <View style={{ flex: 1, flexDirection: compact ? "column" : "row", minHeight: 0 }}>
        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {doc.loading && !current ? (
            <LoadingRow ui={ui} label={t("Docs.37")} />
          ) : !current && doc.error && doc.status !== 404 ? (
            <View style={{ padding: 18 }}>
              <ErrorNote ui={ui} message={doc.error} onRetry={doc.refresh} />
            </View>
          ) : !current && doc.error ? (
            <View style={{ padding: 18 }}>
              <Empty ui={ui} icon="FileQuestion" title={t("Docs.53")} description={t("Docs.54")} action={<Btn ui={ui} label={t("Docs.55")} onPress={() => navigate("docs")} />} />
            </View>
          ) : !current ? null : editing ? (
            <ScrollView contentContainerStyle={{ padding: compact ? 12 : 18, paddingBottom: 48, gap: 12 }}>
              <Text style={ui.s.tiny}>{t(ctx.live ? "Data.liveDocs" : "Docs.solo")}</Text>
              {titleLocked ? <Text style={[ui.s.tiny, { color: ui.c.warning }]}>{t("Docs.redacted", { a: t("Docs.45") })}</Text> : null}
              {contentLocked ? <Text style={[ui.s.tiny, { color: ui.c.warning }]}>{t("Docs.redacted", { a: t("Docs.46") })}</Text> : null}
              {blocked ? <Text style={[ui.s.tiny, { color: ui.c.warning }]}>{t("Docs.blockedDraft")}</Text> : null}
              {memoryOnly && draft ? <Text style={[ui.s.tiny, { color: ui.c.warning }]}>{t("Docs.memoryOnly")}</Text> : null}
              {tooLong ? <Text style={[ui.s.tiny, { color: ui.c.danger }]}>{t("Docs.bodyLimit")}</Text> : null}
              <TextInput
                value={title}
                accessibilityLabel={t("Docs.45")}
                onChangeText={(value) => change({ title: value })}
                editable={!saving && !titleLocked}
                placeholder={t("Docs.12")}
                placeholderTextColor={ui.c.faint}
                maxLength={300}
                style={[
                  ui.s.input,
                  { fontSize: compact ? 18 : 22, fontWeight: "600", paddingVertical: 8 },
                ]}
              />
              <View style={[ui.s.row, { gap: 6 }]}>
                {narrow ? (
                  <Chips
                    ui={ui}
                    options={[
                      { value: "edit", label: t("Docs.40") },
                      { value: "preview", label: t("Docs.41") },
                    ]}
                    value={editorTab}
                    onChange={(value) => setEditorTab(value)}
                  />
                ) : null}
                <View style={ui.s.grow} />
                <Text style={ui.s.tiny}>{draft ? t("Docs.47") : t("Docs.44")}</Text>
              </View>
              <View style={{ flexDirection: narrow ? "column" : "row", gap: 12 }}>
                {(narrow ? editorTab === "edit" : true) ? (
                  <TextInput
                    value={content}
                    accessibilityLabel={t("Docs.46")}
                    editable={!saving && !contentLocked}
                    onChangeText={(value) => change({ content: value })}
                    onSelectionChange={({ nativeEvent }) => {
                      const { start, end } = nativeEvent.selection;
                      const quote = content.slice(start, end);
                      if (quote.trim()) setSelectionAnchor({ quote, prefix: "", suffix: "" });
                    }}
                    multiline
                    textAlignVertical="top"
                    placeholder={t("Docs.46")}
                    placeholderTextColor={ui.c.faint}
                    style={[
                      ui.s.input,
                      ui.s.inputCode,
                      { minHeight: 420, flex: 1, fontSize: 13, lineHeight: 20, padding: 12 },
                    ]}
                  />
                ) : null}
                {(!narrow || editorTab === "preview") ? (
                  <View
                    style={[
                      ui.s.card,
                      { flex: 1, minHeight: 420, padding: 14, backgroundColor: ui.c.surface0 },
                    ]}
                  >
                    {previewContent.trim() ? <MarkdownWithHtml ui={ui}>{previewContent}</MarkdownWithHtml> : <Text style={ui.s.tiny}>{t("Docs.46")}</Text>}
                  </View>
                ) : null}
              </View>
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={{ padding: compact ? 12 : 18, paddingBottom: 48, alignItems: "center" }}>
              <View style={{ width: "100%", maxWidth: 900, gap: 12 }}>
                <Text style={{ color: ui.c.fg, fontSize: compact ? 20 : 24, fontWeight: "600" }}>
                  {current.title || t("Docs.12")}
                </Text>
                <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
                  {current.visibility ? <Text style={ui.s.tiny}>{current.visibility === "private" ? t("Docs.private") : t("Docs.workspace")}</Text> : null}
                  <Text style={ui.s.tiny}>{t("Docs.82", { a: relTime(current.updated_at) })}</Text>
                </View>
                <View ref={bodyRef}>
                  <MarkdownWithHtml ui={ui}>{current.content || ""}</MarkdownWithHtml>
                </View>
              </View>
            </ScrollView>
          )}
        </View>
        {current && commentsOpen ? (
          <DocCommentsDrawer
            docId={docId}
            ui={ui}
            compact={compact || stacked}
            canAnchor={!editing && Platform.OS === "web"}
            selectionAnchor={editing ? null : selectionAnchor}
            onAnchorConsumed={() => setSelectionAnchor(null)}
            onClose={() => {
              setCommentsOpen(false);
              setSelectionAnchor(null);
            }}
            bodyElement={bodyElement}
          />
        ) : null}
      </View>

      {current && issueQuote ? (
        <DocIssueDialog doc={current} ui={ui} quote={issueQuote} onClose={() => { setIssueQuote(null); setSelectionAnchor(null); }} />
      ) : null}
      {current && shareOpen ? (
        <DocShareDialog
          key={ctx.scope?.connectionVersion}
          doc={current}
          onSync={reviewLatest}
          ui={ui}
          onAccess={editing ? undefined : () => { setShareOpen(false); setMoveOpen(true); }}
          onClose={() => setShareOpen(false)}
        />
      ) : null}
      {current && historyOpen ? (
        <DocHistoryDialog
          doc={current}
          onClose={() => setHistoryOpen(false)}
          onConflict={doc.refresh}
          onRestored={(restored) => {
            doc.setData(restored);

            setHistoryOpen(false);
          }}
        />
      ) : null}
      <DocMoveDialog target={moveOpen ? docTarget : null} folders={folders} onClose={() => setMoveOpen(false)} />
      <DocDeleteDialog target={deleteOpen ? docTarget : null} onClose={() => setDeleteOpen(false)} />
      {current && legacyOpen && !draft ? (
        <LegacyDraftDialog key={`${current.revision}:${current.visibility}`} doc={current} onClose={() => setLegacyOpen(false)} onClaim={next => {
          setLegacyOpen(false);
          setDraft(next);
          setMemoryOnly(false);
          setEditing(true);
          setEditorTab("edit");
          setPreviewContent(next.content ?? current.content);
        }} />
      ) : null}
      <Modal
        title={t("Docs.18")}
        icon={<Icon name="MoreHorizontal" size={16} color={ui.c.muted} />}
        open={moreOpen}
        onOpenChange={setMoreOpen}
      >
        <Modal.Content>
          <View style={{ gap: 2 }}>
            <MenuRow ui={ui} icon="FileClock" label={t("Docs.legacy")} onPress={() => { setMoreOpen(false); setLegacyOpen(true); }} />
            <MenuRow ui={ui} icon="FolderInput" label={current?.visibility ? t("Docs.moveAccess") : t("Docs.5")} onPress={() => { setMoreOpen(false); setMoveOpen(true); }} />
            <MenuRow ui={ui} icon="Trash2" label={t("Docs.6")} tone="danger" onPress={() => { setMoreOpen(false); setDeleteOpen(true); }} />
          </View>
        </Modal.Content>
      </Modal>
      <Modal
        title={t("Docs.48")}
        icon={<Icon name="TriangleAlert" size={16} color={ui.c.warning} />}
        open={discardOpen}
        onOpenChange={(next) => { if (!next) setDiscardOpen(false); }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>{t("Docs.48")}</Text>
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("Docs.50")} onPress={() => setDiscardOpen(false)} />
              <Btn ui={ui} label={t("Docs.49")} tone="danger" onPress={discard} />
            </View>
          </View>
        </Modal.Content>
      </Modal>
      <Modal
        title={t("Docs.compare")}
        icon={<Icon name="TriangleAlert" size={16} color={ui.c.warning} />}
        open={Boolean(review && current)}
        onOpenChange={(next) => { if (!next) setReview(null); }}
      >
        <Modal.Content>
          {review && current ? (
            <View style={{ gap: 12 }}>
              <Text style={ui.s.body}>{t("Docs.compareNote")}</Text>
              <ScrollView style={{ maxHeight: 240 }}>
                <Text style={ui.s.label}>{t("Docs.latest", { a: review.revision })}</Text>
                <Text style={ui.s.body} selectable>{review.title}</Text>
                <Text style={ui.s.body} selectable>{review.content}</Text>
                <Text style={[ui.s.label, { marginTop: 12 }]}>{t("Docs.local")}</Text>
                <Text style={ui.s.body} selectable>{title}</Text>
                <Text style={ui.s.body} selectable>{content}</Text>
              </ScrollView>
              {review.visibility === "workspace" ? <Text style={ui.s.muted}>{t("Docs.workspaceNote")}</Text> : null}
              <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
                <Btn ui={ui} label={t("Docs.15")} onPress={() => setReview(null)} />
                <Btn ui={ui} label={t("Docs.keepMine")} tone="danger" disabled={review.revision !== current.revision || review.visibility !== current.visibility} onPress={keepMine} />
              </View>
            </View>
          ) : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}

interface DocThread {
  root: DocComment;
  replies: DocComment[];
}

function groupThreads(comments: readonly DocComment[]): DocThread[] {
  const map = new Map<string, DocThread>();
  for (const comment of comments) if (!comment.parent_id) map.set(comment.id, { root: comment, replies: [] });
  for (const comment of comments) {
    if (comment.parent_id) map.get(comment.parent_id)?.replies.push(comment);
  }
  return [...map.values()];
}

function DocCommentsDrawer({
  docId,
  ui,
  compact,
  canAnchor,
  selectionAnchor,
  onAnchorConsumed,
  onClose,
  bodyElement,
}: {
  docId: string;
  ui: Ui;
  compact: boolean;
  canAnchor: boolean;
  selectionAnchor: DocAnchor | null;
  onAnchorConsumed(): void;
  onClose(): void;
  bodyElement(): DocBody | null;
}) {
  const { api, scopeKey, user, toast, live } = useWorkbench();
  const actors = useActors();
  const comments = useQuery<DocComment[]>(
    api,
    `/api/docs/${docId}/comments`,
    { select: (data) => asList<DocComment>(data, "comments").filter((item) => item.doc_id === docId && validDocId(item.id)), pollMs: live ? undefined : 10000 },
    `${scopeKey}:${docId}:comments`,
  );
  const runs = useQuery<DocTaskRun[]>(
    api,
    `/api/docs/${docId}/task-runs`,
    { select: (data) => asList<DocTaskRun>(data, "tasks").filter((item) => validDocId(item.id)), pollMs: live ? 15000 : 5000 },
    `${scopeKey}:${docId}:runs`,
  );
  const [tab, setTab] = useState<"open" | "resolved">("open");
  const [anchor, setAnchor] = useState<DocAnchor | null>(selectionAnchor);
  const [replyTo, setReplyTo] = useState<DocComment | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteComment, setDeleteComment] = useState<DocComment | null>(null);
  const [stopRun, setStopRun] = useState<DocTaskRun | null>(null);
  const listRef = useRef<ScrollView | null>(null);
  const threads = useMemo(() => groupThreads(comments.data ?? []), [comments.data]);
  const visible = threads.filter((thread) => (tab === "open" ? !thread.root.resolved_at : Boolean(thread.root.resolved_at)));

  useEffect(() => {
    if (!anchor) return;
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(timer);
  }, [anchor]);

  const startDiscussion = () => {
    const next = selectionAnchor ?? captureDocAnchor(bodyElement());
    if (!next) return toast.error(t("Docs.73"));
    setTab("open");
    setAnchor(next);
    setReplyTo(null);
    setText("");
    setError(null);
  };

  const send = async () => {
    const content = text.trim();
    if (!content || busy || (!replyTo && !anchor)) return;
    if (anchor && Array.from(anchor.quote).length > 4000) return setError(t("Docs.quoteLimit"));
    setBusy("send");
    setError(null);
    const result = await api({
      method: "POST",
      path: `/api/docs/${docId}/comments`,
      body: {
        content,
        ...(replyTo ? { parent_id: replyTo.id } : anchor ? { anchor_quote: anchor.quote, anchor_prefix: anchor.prefix, anchor_suffix: anchor.suffix } : {}),
      },
    });
    setBusy(null);
    if (!result.ok) return setError(result.error ?? t("Docs.75"));
    setText("");
    setAnchor(null);
    setReplyTo(null);
    onAnchorConsumed();

  };

  const setResolution = async (comment: DocComment, resolve: boolean) => {
    setBusy(comment.id);
    const result = await api({
      method: "POST",
      path: `/api/docs/${docId}/comments/${comment.id}/${resolve ? "resolve" : "reopen"}`,
    });
    setBusy(null);
    if (!result.ok) return toast.error(result.error ?? t("Docs.102"));
  };

  const removeComment = async (comment: DocComment) => {
    setBusy(comment.id);
    const result = await api({ method: "DELETE", path: `/api/docs/${docId}/comments/${comment.id}` });
    setBusy(null);
    if (!result.ok) return toast.error(result.error ?? t("Docs.103"));
  };

  const cancelRun = async (run: DocTaskRun) => {
    setBusy(run.id);
    const result = await api({ method: "POST", path: `/api/tasks/${run.id}/cancel` });
    setBusy(null);
    if (!result.ok) return toast.error(result.error ?? t("Docs.81"));
    runs.refresh();
  };

  const runsFor = (threadId: string) => (runs.data ?? []).filter((run) => run.doc_thread_id === threadId);

  return (
    <View
      style={[
        compact
          ? { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 20 }
          : { width: 330, borderLeftWidth: 1, borderLeftColor: ui.c.line },
        { backgroundColor: ui.c.canvas, minHeight: 0 },
      ]}
    >
      <View style={[ui.s.row, { gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: ui.c.line }]}>
        <Text style={[ui.s.h2, { flex: 1 }]}>{t("Docs.61")}</Text>
        <Btn ui={ui} label={t("Docs.discuss")} icon="Quote" disabled={!canAnchor || Boolean(text.trim())} onPress={startDiscussion} />
        <IconBtn ui={ui} icon="X" label={t("Docs.15")} onPress={onClose} size={16} />
      </View>
      <ScrollView ref={listRef} style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 10, gap: 8, paddingBottom: 24 }}>
        {Platform.OS !== "web" ? <Text style={ui.s.tiny}>{t("Docs.74")}</Text> : null}
        <Chips
          ui={ui}
          options={[
            { value: "open", label: `${t("Docs.62")} ${threads.filter((thread) => !thread.root.resolved_at).length}` },
            { value: "resolved", label: `${t("Docs.63")} ${threads.filter((thread) => thread.root.resolved_at).length}` },
          ]}
          value={tab}
          onChange={(value) => setTab(value)}
        />
        {comments.error ? <ErrorNote ui={ui} message={comments.error} onRetry={comments.refresh} /> : null}
        {runs.error ? <ErrorNote ui={ui} message={runs.error} onRetry={runs.refresh} /> : null}
        {comments.loading && !comments.data ? <LoadingRow ui={ui} label={t("Docs.37")} /> : null}
        {!comments.loading && visible.length === 0 ? (
          <Text style={[ui.s.tiny, { paddingVertical: 12 }]}>{tab === "open" ? t("Docs.64") : t("Docs.65")}</Text>
        ) : null}
        {visible.map((thread) => (
          <View
            key={thread.root.id}
            style={[
              ui.s.card,
              { padding: 10, gap: 8 },
            ]}
          >
            {thread.root.anchor_quote ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Docs.72", { a: thread.root.anchor_quote.slice(0, 40) })}
                onPress={() => {
                  const found = revealDocQuote(bodyElement(), {
                    quote: thread.root.anchor_quote,
                    prefix: thread.root.anchor_prefix ?? "",
                    suffix: thread.root.anchor_suffix ?? "",
                  });
                  if (!found) toast.error(t("Docs.quoteMissing"));
                  else if (compact) onClose();
                }}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  { borderLeftWidth: 3, borderLeftColor: ui.c.accent, paddingLeft: 7, paddingVertical: 2, borderRadius: 3 },
                  hovered && { backgroundColor: ui.c.fillHover },
                  pressed && ui.s.pressed,
                ]}
              >
                <Text numberOfLines={2} style={{ color: ui.c.muted, fontSize: 11.5, fontStyle: "italic" }}>
                  {thread.root.anchor_quote}
                </Text>
              </Pressable>
            ) : null}
            <CommentMessage
              ui={ui}
              comment={thread.root}
              author={actors.name(thread.root.author_type, thread.root.author_id)}
              canDelete={thread.root.author_id === user?.id}
              busy={busy === thread.root.id}
              onDelete={() => setDeleteComment(thread.root)}
            />
            {thread.replies.map((reply) => (
              <View key={reply.id} style={{ paddingLeft: 10 }}>
                <CommentMessage
                  ui={ui}
                  comment={reply}
                  author={actors.name(reply.author_type, reply.author_id)}
                  canDelete={reply.author_id === user?.id}
                  busy={busy === reply.id}
                  onDelete={() => setDeleteComment(reply)}
                />
              </View>
            ))}
            {runsFor(thread.root.id).map((run) => (
              <View key={run.id} style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
                <Icon name="Bot" size={12} color={ui.c.muted} />
                <Text style={ui.s.tiny}>{actors.name("agent", run.agent_id)}</Text>
                <Text style={[ui.s.tiny, { color: run.status === "failed" ? ui.c.danger : run.status === "completed" ? ui.c.success : ui.c.accent }]}>
                  {runStatusLabel(run.status)}
                </Text>
                {run.can_cancel ? (
                  <Btn ui={ui} label={t("Docs.80")} busy={busy === run.id} onPress={() => setStopRun(run)} />
                ) : null}
              </View>
            ))}
            <View style={[ui.s.row, { gap: 4, flexWrap: "wrap" }]}>
              <Btn ui={ui} label={t("Docs.66")} icon="Reply" disabled={Boolean(text.trim())} onPress={() => { setReplyTo(thread.root); setAnchor(null); setText(""); setError(null); }} />
              {!thread.root.resolved_at ? (
                <Btn ui={ui} label={t("Docs.69")} icon="Check" onPress={() => void setResolution(thread.root, true)} busy={busy === thread.root.id} />
              ) : (
                <Btn ui={ui} label={t("Docs.70")} icon="RotateCcw" onPress={() => void setResolution(thread.root, false)} busy={busy === thread.root.id} />
              )}
            </View>
            {replyTo?.id === thread.root.id ? (
              <CommentComposer
                ui={ui}
                text={text}
                onChangeText={setText}
                busy={busy === "send"}
                error={error}
                mentionOpen={mentionOpen}
                agents={actors.agents}
                onMention={() => setMentionOpen((open) => !open)}
                onPickAgent={(agent) => {
                  setText((value) => `${value}${value && !value.endsWith(" ") ? " " : ""}${agentMention(agent)} `);
                  setMentionOpen(false);
                }}
                onCancel={() => { setReplyTo(null); setText(""); setError(null); }}
                onSend={() => void send()}
              />
            ) : null}
          </View>
        ))}
        {anchor ? (
          <View style={[ui.s.card, { padding: 10, gap: 8 }]}>
            {Array.from(anchor.quote).length > 4000 ? <Text style={{ color: ui.c.danger }}>{t("Docs.quoteLimit")}</Text> : null}
            <View style={{ borderLeftWidth: 3, borderLeftColor: ui.c.accent, paddingLeft: 7 }}>
              <Text numberOfLines={3} style={{ color: ui.c.muted, fontSize: 11.5, fontStyle: "italic" }}>
                {anchor.quote}
              </Text>
            </View>
            <CommentComposer
              ui={ui}
              text={text}
              onChangeText={setText}
              busy={busy === "send"}
              error={error}
              mentionOpen={mentionOpen}
              agents={actors.agents}
              onMention={() => setMentionOpen((open) => !open)}
              onPickAgent={(agent) => {
                setText((value) => `${value}${value && !value.endsWith(" ") ? " " : ""}${agentMention(agent)} `);
                setMentionOpen(false);
              }}
              onCancel={() => { setAnchor(null); setText(""); setError(null); onAnchorConsumed(); }}
              onSend={() => void send()}
            />
          </View>
        ) : null}
      </ScrollView>
      <Modal
        title={t("Docs.71")}
        icon={<Icon name="Trash2" size={16} color={ui.c.danger} />}
        open={Boolean(deleteComment)}
        onOpenChange={(next) => { if (!next) setDeleteComment(null); }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>{deleteComment?.parent_id ? t("Docs.100") : t("Docs.105")}</Text>
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("Docs.15")} onPress={() => setDeleteComment(null)} />
              <Btn
                ui={ui}
                label={t("Docs.6")}
                tone="danger"
                busy={Boolean(deleteComment && busy === deleteComment.id)}
                onPress={() => {
                  if (!deleteComment) return;
                  const target = deleteComment;
                  setDeleteComment(null);
                  void removeComment(target);
                }}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
      <Modal
        title={t("Docs.80")}
        icon={<Icon name="Square" size={16} color={ui.c.warning} />}
        open={Boolean(stopRun)}
        onOpenChange={(next) => { if (!next) setStopRun(null); }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>{t("Docs.101")}</Text>
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("Docs.15")} onPress={() => setStopRun(null)} />
              <Btn
                ui={ui}
                label={t("Docs.80")}
                tone="danger"
                busy={Boolean(stopRun && busy === stopRun.id)}
                onPress={() => {
                  if (!stopRun) return;
                  const target = stopRun;
                  setStopRun(null);
                  void cancelRun(target);
                }}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

function runStatusLabel(status: string): string {
  if (status === "queued" || status === "dispatched") return t("Docs.77");
  if (status === "completed") return t("Docs.79");
  if (status === "failed" || status === "cancelled") return t("Docs.78");
  return t("Docs.76");
}

function agentMention(agent: Agent): string {
  const label = agent.name.replace(/[\[\]\r\n]/g, " ").trim() || t("AgentDetail.23");
  return `[@${label}](mention://agent/${agent.id})`;
}

function CommentMessage({
  ui,
  comment,
  author,
  canDelete,
  busy,
  onDelete,
}: {
  ui: Ui;
  comment: DocComment;
  author: string;
  canDelete: boolean;
  busy: boolean;
  onDelete(): void;
}) {
  return (
    <View style={{ gap: 3 }}>
      <View style={[ui.s.row, { gap: 6 }]}>
        <Text numberOfLines={1} style={{ color: ui.c.fg, fontSize: 12, fontWeight: "600" }}>{author}</Text>
        <Text style={{ color: ui.c.faint, fontSize: 10.5 }}>{relTime(comment.created_at)}</Text>
        <View style={ui.s.grow} />
        {canDelete ? <IconBtn ui={ui} icon="Trash2" label={t("Docs.71")} size={12} busy={busy} onPress={onDelete} /> : null}
      </View>
      <MarkdownWithHtml ui={ui} transformMarkdown={displayMentions}>
        {comment.content}
      </MarkdownWithHtml>
    </View>
  );
}

function CommentComposer({
  ui,
  text,
  onChangeText,
  busy,
  error,
  mentionOpen,
  agents,
  onMention,
  onPickAgent,
  onCancel,
  onSend,
}: {
  ui: Ui;
  text: string;
  onChangeText(value: string): void;
  busy: boolean;
  error: string | null;
  mentionOpen: boolean;
  agents: Agent[];
  onMention(): void;
  onPickAgent(agent: Agent): void;
  onCancel(): void;
  onSend(): void;
}) {
  return (
    <View style={{ gap: 4 }}>
      {mentionOpen ? (
        <ScrollView style={{ maxHeight: 150, borderWidth: 1, borderColor: ui.c.border, borderRadius: 8 }}>
          {agents.length === 0 ? <Text style={[ui.s.tiny, { padding: 8 }]}>{t("AgentDetail.23")}</Text> : null}
          {agents.map((agent) => (
            <Pressable
              key={agent.id}
              accessibilityRole="button"
              accessibilityLabel={agent.name}
              onPress={() => onPickAgent(agent)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                ui.s.menuItem,
                hovered && { backgroundColor: ui.c.fillHover },
                pressed && ui.s.pressed,
              ]}
            >
              <Icon name="Bot" size={13} color={ui.c.muted} />
              <Text numberOfLines={1} style={{ color: ui.c.fg, fontSize: 12 }}>{agent.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <TextInput
        value={text}
        onChangeText={onChangeText}
        multiline
        maxLength={20000}
        placeholder={t("Docs.67")}
        placeholderTextColor={ui.c.faint}
        style={[ui.s.input, { minHeight: 60, maxHeight: 160, fontSize: 13, padding: 8 }]}
      />
      {error ? <Text style={{ color: ui.c.danger, fontSize: 11.5 }}>{error}</Text> : null}
      <View style={[ui.s.row, { gap: 4 }]}>
        <IconBtn ui={ui} icon="AtSign" label={t("Docs.67")} onPress={onMention} color={mentionOpen ? ui.c.brand : ui.c.muted} />
        <View style={ui.s.grow} />
        <Btn ui={ui} label={t("Docs.15")} onPress={onCancel} />
        <Btn ui={ui} label={t("Docs.68")} icon="Send" tone="primary" busy={busy} disabled={!text.trim()} onPress={onSend} />
      </View>
    </View>
  );
}

function DocHistoryDialog({
  doc,
  onClose,
  onConflict,
  onRestored,
}: {
  doc: Doc;
  onClose(): void;
  onConflict(): void;
  onRestored(doc: Doc): void;
}) {
  const { theme, compact, api, toast, scopeKey } = useWorkbench();
  const ui = useUi(theme, compact);
  const actors = useActors();
  const [selected, setSelected] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [base] = useState({ revision: doc.revision, visibility: doc.visibility });
  const path = `/api/docs/${doc.id}/versions`;
  const list = useQuery<DocVersion[]>(
    api,
    path,
    { select: (data) => asList<DocVersion>(data, "versions").filter((version) =>
      version.doc_id === doc.id && Number.isSafeInteger(version.number) && version.number > 0) },
    `${scopeKey}:${doc.id}`,
  );
  const version = useQuery<DocVersion>(
    api,
    selected ? `${path}/${selected}` : null,
    { select: (data) => {
      const entry = data as DocVersion;
      if (entry?.doc_id !== doc.id || entry.number !== selected || typeof entry.content !== "string") {
        throw new Error(t("Docs.92"));
      }
      return entry;
    } },
    `${scopeKey}:${doc.id}:${selected}`,
  );
  const preview = version.data?.number === selected && !version.error ? version.data : null;
  const stale = doc.revision !== base.revision || doc.visibility !== base.visibility;

  const restore = async () => {
    if (!preview || busy || stale) return;
    if (!confirming) return setConfirming(true);
    setBusy(true);
    setError(null);
    const result = await api({
      method: "PATCH",
      path: `/api/docs/${doc.id}`,
      body: { base_revision: base.revision, action: "restore", action_ref: preview.number },
    });
    setBusy(false);
    if (result.status === 409) {
      onConflict();
      return setError(t("Docs.restoreConflict"));
    }
    const restored = result.ok && parseDoc(result.data, doc.id, doc.workspace_id);
    if (!restored) return setError(result.error ?? t("Docs.93"));
    toast.show(t("Docs.104"), { variant: "success" });
    onRestored(restored);
  };

  return (
    <Modal title={t("Docs.56")} icon={<Icon name="History" size={16} color={ui.c.muted} />} open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <Modal.Content>
        <View style={{ gap: 8 }}>
          {list.error ? <ErrorNote ui={ui} message={list.error} onRetry={list.refresh} /> : null}
          {list.loading && !list.data ? <LoadingRow ui={ui} label={t("Docs.37")} /> : null}
          {list.data?.length === 0 ? <Text style={ui.s.tiny}>{t("Docs.noHistory")}</Text> : null}
          {!confirming ? (
            <ScrollView style={{ maxHeight: 220, borderWidth: 1, borderColor: ui.c.border, borderRadius: 8 }}>
              {(list.data ?? []).map((entry) => (
                <Pressable
                  key={entry.number}
                  accessibilityRole="button"
                  accessibilityLabel={t("Docs.version", { a: entry.number })}
                  accessibilityState={{ selected: selected === entry.number }}
                  onPress={() => { setSelected(entry.number); setError(null); }}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    { paddingHorizontal: 10, paddingVertical: 7, gap: 2 },
                    hovered && { backgroundColor: ui.c.fillHover },
                    pressed && ui.s.pressed,
                    selected === entry.number && { backgroundColor: ui.c.fillStrong },
                  ]}
                >
                  <View style={[ui.s.row, { gap: 6 }]}>
                    <Text style={{ color: ui.c.fg, fontSize: 12, fontWeight: "500" }}>{t("Docs.version", { a: entry.number })}</Text>
                    <Text numberOfLines={1} style={{ flex: 1, color: ui.c.muted, fontSize: 11.5 }}>
                      {entry.message || entry.title || t("Docs.12")}
                    </Text>
                    <Text style={ui.s.tiny}>{relTime(entry.created_at)}</Text>
                  </View>
                  <Text numberOfLines={1} style={ui.s.tiny}>
                    {Array.isArray(entry.contributors) && entry.contributors.length
                      ? entry.contributors.map((actor) => actors.name(actor.type, actor.id)).join(", ")
                      : actors.name(entry.author_type, entry.author_id)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {version.error ? <ErrorNote ui={ui} message={version.error} onRetry={version.refresh} /> : null}
          {version.loading ? <LoadingRow ui={ui} label={t("Docs.37")} /> : null}
          {preview ? (
            <>
              <Text style={ui.s.label}>{preview.title || t("Docs.12")}</Text>
              {preview.content ? (
                <ScrollView style={{ maxHeight: 220, borderWidth: 1, borderColor: ui.c.border, borderRadius: 8, padding: 10 }}>
                  <MarkdownWithHtml ui={ui}>{preview.content}</MarkdownWithHtml>
                </ScrollView>
              ) : <Text style={ui.s.tiny}>{t("Docs.94")}</Text>}
              {confirming ? <Text style={[ui.s.body, { color: ui.c.warning }]}>{t("Docs.restoreWarning", { a: preview.number })}</Text> : null}
            </>
          ) : null}
          {stale || error ? <ErrorNote ui={ui} message={stale ? t("Docs.restoreConflict") : error!} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Docs.15")} disabled={busy} onPress={confirming ? () => setConfirming(false) : onClose} />
            <Btn ui={ui} label={t("Docs.58")} icon="RotateCcw" tone={confirming ? "danger" : "primary"} busy={busy} disabled={!preview || stale || Boolean(version.error)} onPress={() => void restore()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}
