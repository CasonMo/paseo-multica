import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { attachmentUploadRpc } from "../../../../shared/contracts/rpc";
import { isFilePickerSupported, pickFilesForUpload } from "../../../platform/web";
import { asRecord } from "../../../data/api";
import { Avatar, IconBtn, enterToSend, type Ui } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import { t } from "../../../i18n/i18n";
import { displayMentions, type Agent, type Comment } from "../../../data/model";
import { validId, webUrl, type Attachment } from "./detail";
import { commentBody, draftKey, readDraft, updateDraft, useDraft } from "./drafts";

export function AttachmentList({ ui, files }: { ui: Ui; files?: Attachment[] }) {
  const { api, server, toast } = useWorkbench();
  const [opening, setOpening] = useState("");
  const download = async (id: string) => {
    setOpening(id);
    try {
      const result = await api({ method: "GET", path: `/api/attachments/${encodeURIComponent(id)}` });
      const data = asRecord(result.data);
      const url = webUrl(data.attachment_download_url || data.download_url || data.markdown_url, server?.baseUrl);
      if (result.ok && url && data.id === id) await openExternalUrl(url);
      else toast.error(t("Detail.downloadFailed"));
    } catch {
      toast.error(t("Detail.downloadFailed"));
    } finally {
      setOpening("");
    }
  };
  if (!Array.isArray(files) || !files.length) return null;
  return (
    <View style={{ gap: 4 }}>
      {files.map((file) => validId(file?.id) ? (
        <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={t("Detail.download", { a: file.filename ?? file.name ?? "" })}
          disabled={Boolean(opening)} onPress={() => void download(file.id)}
          style={({ pressed }) => [ui.s.row, { gap: 6, backgroundColor: ui.c.fill, padding: 8, borderRadius: 6,
            minHeight: ui.compact ? 44 : undefined }, pressed && ui.s.pressed]}>
          <Icon name="Paperclip" size={14} color={ui.c.muted} />
          <Text style={[ui.s.body, { flex: 1 }]} numberOfLines={1}>{file.filename ?? file.name ?? t("Detail.file")}</Text>
          {file.size_bytes ? <Text style={ui.s.tiny}>{t("Detail.kb", { a: Math.ceil(file.size_bytes / 1024) })}</Text> : null}
          <Icon name={opening === file.id ? "Loader" : "Download"} color={ui.c.brand} size={14} />
        </Pressable>
      ) : null)}
    </View>
  );
}

export function Composer({ ui, issueId, rootId, comments, author, agents }: {
  ui: Ui;
  issueId: string;
  rootId?: string;
  comments: Map<string, Comment>;
  author(item: Comment): string;
  agents: Agent[];
}) {
  const { scopeKey, api, scope, toast } = useWorkbench();
  const upload = useRpc(attachmentUploadRpc);
  const key = draftKey(scopeKey, issueId, rootId ?? "root");
  const draft = useDraft(key);
  const target = draft.replyId && comments.get(draft.replyId);
  const [mentionOpen, setMentionOpen] = useState(false);
  const busy = draft.sending || draft.uploading;
  const insertMention = (agent: Agent) => {
    const separator = draft.text && !/\s$/.test(draft.text) ? " " : "";
    updateDraft(key, {
      text: `${draft.text}${separator}@${agent.name} `,
      mentions: [...draft.mentions.filter((item) => item.id !== agent.id), { id: agent.id, name: agent.name }],
    });
    setMentionOpen(false);
  };

  const attach = async () => {
    if (busy || !scope) return;
    const room = 5 - draft.files.length;
    if (!room) return toast.error(t("CreateIssue.attachmentLimit", { a: 5 }));
    updateDraft(key, { uploading: true });
    try {
      const picked = await pickFilesForUpload();
      if (picked.rejected.some((item) => item.reason === "too_large")) toast.error(t("CreateIssue.attachmentTooLarge", { a: 10 }));
      if (picked.rejected.some((item) => item.reason === "read_failed")) toast.error(t("CreateIssue.attachmentPickFailed"));
      if (picked.files.length > room || picked.rejected.some((item) => item.reason === "too_many")) toast.error(t("CreateIssue.attachmentLimit", { a: 5 }));
      for (const file of picked.files.slice(0, room)) {
        const result = await upload({
          ...scope,
          filename: file.name, contentType: file.mimeType, dataBase64: file.base64,
        });
        if (result.ok && result.attachment && validId(result.attachment.id)) {
          const { id, filename } = result.attachment;
          updateDraft(key, { files: [...readDraft(key).files, { id, filename }] });
        } else toast.error(t("CreateIssue.uploadFailed"));
      }
    } catch {
      toast.error(t("CreateIssue.uploadFailed"));
    } finally {
      updateDraft(key, { uploading: false });
    }
  };

  const send = async () => {
    const current = readDraft(key);
    if (current.sending || current.uploading || (!current.text.trim() && !current.files.length)) return;
    if (current.replyId && !comments.has(current.replyId)) return toast.error(t("Detail.replyMissing"));
    updateDraft(key, { sending: true });
    const result = await api({ method: "POST", path: `/api/issues/${issueId}/comments`, body: commentBody(current, rootId) });
    if (!result.ok) {
      updateDraft(key, { sending: false });
      toast.error(result.error ?? t("Chat.2"));
      return;
    }
    updateDraft(key, null);
    setMentionOpen(false);
    toast.show(rootId ? t("IssueDetail.12") : t("IssueDetail.13"), { variant: "success" });
  };

  const label = rootId ? t("IssueDetail.134") : t("IssueDetail.63");
  return (
    <View style={rootId
      ? { paddingHorizontal: 12, paddingVertical: 6, gap: 4, backgroundColor: ui.c.dark ? `${ui.c.fill}59` : ui.c.canvas }
      : { padding: 8, gap: 6, borderRadius: 8, borderWidth: 1, borderColor: ui.c.line, backgroundColor: ui.c.card, boxShadow: ui.c.shadow }}>
      {draft.replyId ? (
        <View style={[ui.s.row, { paddingHorizontal: 6, gap: 6, borderRadius: 6, backgroundColor: `${ui.c.brand}14` }]}>
          <Icon name="CornerDownRight" size={12} color={ui.c.brand} />
          <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>
            {target ? `${t("Execution.58")} ${author(target)}${t("IssueDetail.151")}${displayMentions(target.content ?? "").slice(0, 60)}` : t("Detail.replyMissing")}
          </Text>
          <IconBtn ui={ui} icon="X" label={t("IssueDetail.37")} onPress={() => updateDraft(key, { replyId: undefined })} />
        </View>
      ) : null}
      {draft.files.map((file) => (
        <View key={file.id} style={[ui.s.row, { gap: 4 }]}>
          <Icon name="Paperclip" size={14} color={ui.c.muted} />
          <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>{file.filename}</Text>
          <IconBtn ui={ui} icon="X" label={t("CreateIssue.removeAttachment")} onPress={() =>
            updateDraft(key, { files: draft.files.filter((entry) => entry.id !== file.id) })} />
        </View>
      ))}
      <View style={rootId ? [ui.s.row, { gap: 4 }] : { gap: 4 }}>
        <TextInput
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={ui.c.faint}
          multiline
          editable={!draft.sending}
          value={draft.text}
          onChangeText={(text) => updateDraft(key, { text, mentions: draft.mentions.filter((agent) => text.includes(`@${agent.name}`)) })}
          {...enterToSend(() => void send())}
          style={{ flex: rootId ? 1 : undefined, minWidth: 0, minHeight: rootId ? 24 : 36, maxHeight: 140,
            color: ui.c.fg, fontSize: rootId ? 13 : 14, lineHeight: 20, padding: 4 }}
        />
        <View style={[ui.s.row, { gap: 2 }]}>
          {agents.length ? <IconBtn ui={ui} icon="AtSign" label={t("IssueDetail.135")} onPress={() => setMentionOpen(!mentionOpen)} color={mentionOpen ? ui.c.brand : ui.c.muted} /> : null}
          {isFilePickerSupported() ? <IconBtn ui={ui} icon="Paperclip" label={t("CreateIssue.addAttachment")} busy={draft.uploading} onPress={() => void attach()} /> : null}
          {!rootId ? <View style={ui.s.grow} /> : null}
          <IconBtn ui={ui} icon="Send" label={rootId ? t("IssueDetail.136") : t("IssueDetail.138")}
            color={!busy && (draft.text.trim() || draft.files.length) ? ui.c.primary : ui.c.faint} busy={draft.sending} onPress={() => void send()} />
        </View>
      </View>
      {mentionOpen ? <MentionPopover ui={ui} agents={agents} onPickAgent={insertMention} onClose={() => setMentionOpen(false)} /> : null}
    </View>
  );
}

function MentionPopover({
  ui,
  agents,
  onPickAgent,
  onClose,
}: {
  ui: Ui;
  agents: Agent[];
  onPickAgent(agent: Agent): void;
  onClose(): void;
}) {
  return (
    <View
      style={{
        marginBottom: 6,
        width: "100%",
        maxWidth: 288,
        maxHeight: 300,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: ui.c.border,
        backgroundColor: ui.c.card,
        boxShadow: ui.c.shadowLift,
        paddingVertical: 4,
        overflow: "hidden",
      }}
    >
      <View style={[ui.s.row, { paddingHorizontal: 12, paddingVertical: 5 }]}>
        <Text style={{ flex: 1, fontSize: 11, fontWeight: "500", color: ui.c.muted }}>{t("AgentDetail.23")}</Text>
        <IconBtn ui={ui} icon="X" size={12} label={t("IssueDetail.131")} onPress={onClose} />
      </View>
      <ScrollView style={{ maxHeight: 252 }} keyboardShouldPersistTaps="handled">
        {agents.length === 0 ? (
          <Text style={[ui.s.tiny, { paddingHorizontal: 12, paddingVertical: 8 }]}>{t("IssueDetail.132")}</Text>
        ) : (
          agents.map((agent) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("IssueDetail.133", { a: agent.name })}
              key={`mention-${agent.id}`}
              onPress={() => onPickAgent(agent)}
              style={({ pressed }) => [
                ui.s.row,
                { gap: 10, minHeight: ui.compact ? 44 : 32, paddingHorizontal: 12, paddingVertical: 6 },
                pressed && ui.s.pressed,
              ]}
            >
              <Avatar ui={ui} name={agent.name} url={agent.avatar_url} size={20} />
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: ui.c.fg }}>
                {agent.name}
              </Text>
              <Icon name="AtSign" size={12} color={ui.c.faint} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}
