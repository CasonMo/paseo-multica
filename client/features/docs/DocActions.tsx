import type { RpcOutput } from "@getpaseo/plugin";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { copyText, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { Confirm } from "../team/Controls";
import { OFFICIAL_BASE_URL, OFFICIAL_WEB_URL, docCollaborationRpc } from "../../../shared/contracts/rpc";
import { asRecord, useQuery } from "../../data/api";
import { Btn, ErrorNote, Field, LoadingRow, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { validDocId, type Doc } from "./docs";
import { t } from "../../i18n/i18n";
import { docBacklink, docCollaboration, quoteSelection } from "./links";

interface ActionProps {
  doc: Doc;
  ui: Ui;
  onClose(): void;
}

type Collaboration = RpcOutput<typeof docCollaborationRpc>;
const collaborationLabels: Record<Collaboration, string> = {
  enabled: "Docs.collabEnabled", disabled: "Docs.collabDisabled", too_large: "Docs.liveLimit",
  denied: "Data.denied", unavailable: "Docs.collabUnavailable", unknown: "Docs.liveUnknown",
};

export function DocShareDialog({ doc, ui, onClose, onAccess, onSync }: ActionProps & {
  onAccess?: () => void;
  onSync: () => Promise<void>;
}) {
  const { server, api, toast, workspaces, workspaceId, scopeKey, scope } = useWorkbench();
  const probe = useRpc(docCollaborationRpc);
  const [checked, setChecked] = useState<Collaboration>();
  const check = async () => {
    if (!scope || doc.workspace_id !== scope.workspaceId) return;
    try {
      setChecked(await probe({ ...scope, docId: doc.id, confirmed: true }));
    } catch {
      setChecked("unknown");
    }
  };
  const slug = workspaces.find((item) => item.id === workspaceId)?.slug ?? (server?.workspaceId === workspaceId ? server.workspaceSlug : null);
  const official = server?.baseUrl === OFFICIAL_BASE_URL;
  const config = useQuery(
    api,
    server && !official ? "/api/config" : null,
    { select: (data) => asRecord(data).daemon_app_url },
    scopeKey,
  );
  const base = official ? OFFICIAL_WEB_URL : config.loading || config.error ? null : config.data;
  const { link, mode } = docCollaboration(doc, base, slug);

  const copy = async () => {
    if (!link || doc.visibility !== "workspace") return;
    try {
      await copyText(link);
      toast.show(t("Docs.copied"), { variant: "success" });
    } catch {
      toast.error(t("Docs.copyFailed"));
    }
  };

  const open = async () => {
    if (!link) return;
    try {
      await openExternalUrl(link);
      onClose();
    } catch {
      toast.error(t("Docs.openFailed"));
    }
  };

  return (
    <Modal title={t("Docs.share")} icon={<Icon name="Share2" size={16} color={ui.c.muted} />} open onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>
        <View style={{ gap: 12 }}>
          <Text style={ui.s.body}>{doc.visibility === "workspace" ? t("Docs.workspaceNote") : doc.visibility === "private" ? t("Docs.privateNote") : t("Docs.unknownAccess")}</Text>
          <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
            {doc.visibility === "workspace" && link ? <Btn ui={ui} icon="Link" label={t("Docs.copyLink")} onPress={() => void copy()} /> : null}
            {doc.visibility && onAccess ? <Btn ui={ui} icon="FolderInput" label={t("Docs.moveAccess")} onPress={onAccess} /> : null}
          </View>
          <Text style={ui.s.label}>{t("Docs.live")}</Text>
          {mode === "too_large" ? <Text style={ui.s.body}>{t("Docs.liveLimit")}</Text> : (
            <>
              {checked ? <Text style={ui.s.body}>{t(collaborationLabels[checked])}</Text> : null}
              {checked === "enabled" ? (
                <Confirm ui={ui} label={t("Docs.collabPull")} message={t("Docs.collabPullNote", { a: doc.title })} onPress={onSync} />
              ) : (
                <Confirm ui={ui} label={t("Docs.collabCheck")} disabled={!scope || doc.workspace_id !== scope.workspaceId}
                  message={t("Docs.collabCheckNote", { a: doc.title })} onPress={check} />
              )}
            </>
          )}
          {config.loading ? <LoadingRow ui={ui} label={t("Docs.37")} /> : config.error ? (
            <ErrorNote ui={ui} message={t("Docs.linkUnavailable")} onRetry={config.refresh} />
          ) : mode !== "unavailable" ? (
            <>
              <Text style={ui.s.muted}>{t("Docs.handoff")}</Text>
              <Text selectable style={ui.s.muted}>{link}</Text>
            </>
          ) : <Text style={ui.s.muted}>{t("Docs.linkUnavailable")}</Text>}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Docs.15")} onPress={onClose} />
            {link ? <Btn ui={ui} icon="ExternalLink" label={t("Docs.openApp")} tone="primary" onPress={() => void open()} /> : null}
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function DocIssueDialog({ doc, ui, quote, onClose }: ActionProps & { quote: string }) {
  const { api, navigate, toast } = useWorkbench();
  const [title, setTitle] = useState(() => Array.from(quote.trim().replace(/\s+/g, " ")).slice(0, 120).join(""));
  const [excerpt, setExcerpt] = useState(quote.trim());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = t("Docs.source", { a: docBacklink(doc, t("Docs.privateDoc"), t("Docs.12")) });
  const description = `${source}\n\n${quoteSelection(excerpt)}`;
  const tooLong = Array.from(description).length > 65_536;
  const canSubmit = title.trim() && excerpt.trim() && !tooLong;

  const create = async () => {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    const result = await api({ method: "POST", path: "/api/issues", body: { title: title.trim(), description } });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? t("CreateIssue.errorUnknown"));
    const { id } = asRecord(result.data);
    toast.show(t("Issues.36"), { variant: "success" });
    onClose();
    if (validDocId(id)) navigate("issue", { id });
  };

  return (
    <Modal title={t("Docs.toIssue")} icon={<Icon name="CirclePlus" size={16} color={ui.c.muted} />} open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <Modal.Content>
        <View style={{ gap: 12 }}>
          <Field ui={ui} label={t("Docs.45")} value={title} onChangeText={setTitle} maxLength={300} />
          <Field ui={ui} label={t("Docs.excerpt")} value={excerpt} onChangeText={setExcerpt} multiline />
          <Text style={[ui.s.muted, doc.visibility !== "workspace" && { color: ui.c.warning }]}>
            {doc.visibility === "workspace" ? t("Docs.issueNote") : t("Docs.privateIssueNote")}
          </Text>
          {tooLong ? <Text style={{ color: ui.c.danger }}>{t("Docs.issueLimit")}</Text> : null}
          {error ? <ErrorNote ui={ui} message={error} /> : null}
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }]}>
            <Btn ui={ui} label={t("Docs.15")} onPress={onClose} disabled={busy} />
            <Btn ui={ui} label={t("CreateIssue.create")} tone="primary" busy={busy} disabled={!canSubmit} onPress={() => void create()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}
