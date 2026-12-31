import { localStore } from "../../platform/storage";
import { t, errorMessage } from "../../i18n/i18n";
import { Icon, Modal, TextInput as HostTextInput } from "@getpaseo/plugin/client/ui";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Avatar, Btn, ErrorNote, Field, Select, useUi, type Ui } from "../../ui/bits";
import { DateSelect } from "../../ui/DateSelect";
import { asList, asRecord, str, useQuery, type ApiResponse } from "../../data/api";
import { useWorkbench } from "../../app/context";
import { statusLabel, type Agent, type Issue, type Project, type Squad } from "../../data/model";
import { attachmentUploadRpc, type RemoteAttachment } from "../../../shared/contracts/rpc";
import { isFilePickerSupported, pickFilesForUpload, type PickedFile } from "../../platform/web";

const KEEP_OPEN_KEY = "multica.create.keepOpen";
const ACTOR_KEY_PREFIX = "multica.create.actor.";
const MAX_ATTACHMENTS = 5;

type Mode = "agent" | "manual";
type Actor = { type: "agent" | "squad"; id: string };
type AttachmentItem = {
  key: string;
  name: string;
  size: number;
  status: "uploading" | "ready" | "failed";
  remote?: RemoteAttachment;
  error?: string;
};

function readKeepOpen(): boolean {
  try {
    return localStore()?.getItem(KEEP_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeKeepOpen(value: boolean) {
  try {
    localStore()?.setItem(KEEP_OPEN_KEY, value ? "1" : "0");
  } catch {
    // 存储不可用时只保留本次会话状态
  }
}

function actorStorageKey(workspaceId: string): string {
  return `${ACTOR_KEY_PREFIX}${workspaceId}`;
}

function readActor(workspaceId: string): Actor | null {
  try {
    const raw = localStore()?.getItem(actorStorageKey(workspaceId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { type?: unknown; id?: unknown };
    if ((parsed.type === "agent" || parsed.type === "squad") && typeof parsed.id === "string" && parsed.id) {
      return { type: parsed.type, id: parsed.id };
    }
  } catch {
    // 旧值损坏时回退到默认创建者
  }
  return null;
}

function writeActor(workspaceId: string, actor: Actor) {
  try {
    localStore()?.setItem(actorStorageKey(workspaceId), JSON.stringify(actor));
  } catch {
    // 存储不可用时只保留本次会话选择
  }
}

function parseActorValue(value: string): Actor | null {
  const [type, id] = value.split(":");
  if ((type === "agent" || type === "squad") && id) return { type, id };
  return null;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function attachmentMarkdown(attachment: RemoteAttachment): string {
  if (attachment.markdownUrl) return attachment.markdownUrl;
  const label = attachment.filename.replace(/[[\]]/g, "\\$&");
  const url = attachment.downloadUrl || attachment.url || "";
  return url ? `[${label}](${url})` : label;
}

function withAttachmentLinks(text: string, attachments: AttachmentItem[]): string {
  const links = attachments
    .filter((item) => item.status === "ready" && item.remote)
    .map((item) => attachmentMarkdown(item.remote as RemoteAttachment));
  const body = text.trim();
  if (links.length === 0) return body;
  return [body, links.join("\n")].filter(Boolean).join("\n\n");
}

function quickCreateError(result: ApiResponse): string {
  const body = asRecord(result.data);
  if (result.code === "agent_unavailable") {
    return str(body.reason) || t("CreateIssue.errorAgentUnavailable");
  }
  if (result.code === "daemon_version_unsupported") {
    return t("CreateIssue.errorDaemonVersion", {
      a: str(body.current_version) || "unknown",
      b: str(body.min_version) || "unknown",
    });
  }
  if (result.status === 404) return t("CreateIssue.errorUnsupported");
  return result.error || t("CreateIssue.errorUnknown");
}

export function CreateIssueModal({
  open,
  projectId,
  initialStatus,
  onClose,
  onCreated,
}: {
  open: boolean;
  projectId?: string | null;
  initialStatus?: string;
  onClose(): void;
  onCreated(issue: Issue | null): void;
}) {
  const { theme, compact, api, statuses, workspaceId, user, scope, scopeKey, toast } = useWorkbench();
  const ui = useUi(theme, compact);
  const uploadRpc = useRpc(attachmentUploadRpc);
  const attachmentsSupported = isFilePickerSupported();
  const listKey = scopeKey;

  const [mode, setMode] = useState<Mode>("agent");
  const [actor, setActor] = useState<Actor | null>(null);
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("none");
  const [project, setProject] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [assignee, setAssignee] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [keepOpen, setKeepOpen] = useState(readKeepOpen);
  const [sentCount, setSentCount] = useState(0);
  const [justSent, setJustSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promptKey, setPromptKey] = useState(0);
  const wasOpen = useRef(false);

  const projectsQ = useQuery(
    api,
    "/api/projects",
    { enabled: open, query: { limit: 50 }, select: (data) => asList<Project>(data, "projects") },
    `${listKey}:create-projects`,
  );
  const agentsQ = useQuery(
    api,
    "/api/agents",
    { enabled: open, query: { limit: 100 }, select: (data) => asList<Agent>(data, "agents") },
    `${listKey}:create-agents`,
  );
  const squadsQ = useQuery(
    api,
    "/api/squads",
    { enabled: open, query: { limit: 100 }, select: (data) => asList<Squad>(data, "squads") },
    `${listKey}:create-squads`,
  );
  const membersQ = useQuery(
    api,
    workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { enabled: open, select: (data) => asList<Record<string, unknown>>(data, "members") },
    `${listKey}:create-members`,
  );

  const eligibleAgents = useMemo(
    () =>
      (agentsQ.data ?? []).filter((agent) => {
        if (agent.archived_at || agent.runtime_bound === false || !agent.runtime_id) return false;
        if (agent.permission_mode === "private" && agent.owner_id && user?.id && agent.owner_id !== user.id) return false;
        return true;
      }),
    [agentsQ.data, user?.id],
  );
  const eligibleAgentIds = useMemo(() => new Set(eligibleAgents.map((agent) => agent.id)), [eligibleAgents]);
  const eligibleSquads = useMemo(
    () => (squadsQ.data ?? []).filter((squad) => !squad.archived_at && !!squad.leader_id && eligibleAgentIds.has(squad.leader_id)),
    [squadsQ.data, eligibleAgentIds],
  );

  const resolveActor = useCallback(
    (candidate: Actor | null): Actor | null => {
      if (!candidate) return null;
      if (candidate.type === "agent" && eligibleAgentIds.has(candidate.id)) return candidate;
      if (candidate.type === "squad" && eligibleSquads.some((squad) => squad.id === candidate.id)) return candidate;
      return null;
    },
    [eligibleAgentIds, eligibleSquads],
  );

  const seedActor = useCallback((): Actor | null => {
    const remembered = resolveActor(readActor(scopeKey));
    if (remembered) return remembered;
    const firstAgent = eligibleAgents[0];
    if (firstAgent) return { type: "agent", id: firstAgent.id };
    const firstSquad = eligibleSquads[0];
    if (firstSquad) return { type: "squad", id: firstSquad.id };
    return null;
  }, [eligibleAgents, eligibleSquads, resolveActor, scopeKey]);

  useEffect(() => {
    if (!open) return;
    setActor((current) => (current && resolveActor(current) ? current : seedActor()));
  }, [open, resolveActor, seedActor]);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setMode(initialStatus ? "manual" : "agent");
      setPrompt("");
      setTitle("");
      setDescription("");
      setStatus(initialStatus ?? "");
      setPriority("none");
      setProject(projectId ?? null);
      setDueDate("");
      setAssignee("");
      setAttachments([]);
      setSentCount(0);
      setJustSent(false);
      setBusy(false);
      setError(null);
      setPromptKey((value) => value + 1);
    }
    wasOpen.current = open;
    // 只在弹窗从关到开时重置；运行中的字段变化不能被清空
  }, [open]);

  useEffect(() => {
    if (!open || status) return;
    const fallback = initialStatus ?? statuses[0]?.key ?? "todo";
    if (fallback) setStatus(fallback);
  }, [open, status, initialStatus, statuses]);

  const readyAttachments = useMemo(
    () => attachments.filter((item) => item.status === "ready" && item.remote),
    [attachments],
  );
  const uploading = attachments.some((item) => item.status === "uploading");
  const failedAttachment = attachments.some((item) => item.status === "failed");

  const priorityOptions = [
    { value: "none", label: t("model.20") },
    { value: "low", label: t("model.19") },
    { value: "medium", label: t("model.18") },
    { value: "high", label: t("model.17") },
    { value: "urgent", label: t("model.16") },
  ];
  const statusOptions = (
    statuses.length > 0
      ? statuses
      : [{ key: "todo", name: t("Issues.7"), color: "#8b8b93", id: "todo", category: "unstarted" as const }]
  ).map((entry) => ({ value: entry.key, label: statusLabel(entry), color: entry.color }));
  const assigneeOptions = [
    { value: "", label: t("IssueDetail.69"), icon: "UserMinus" },
    ...eligibleAgents.map((agent) => ({ value: `agent:${agent.id}`, label: agent.name, icon: "Bot" })),
    ...eligibleSquads.map((squad) => ({ value: `squad:${squad.id}`, label: squad.name, icon: "Users" })),
    ...(membersQ.data ?? []).map((member) => {
      const person = asRecord(member.user);
      const id = str(person.id ?? member.user_id ?? member.id);
      const name = str(person.name ?? member.name ?? member.email);
      return { value: id ? `member:${id}` : "", label: name || t("Execution.11"), icon: "User" };
    }).filter((option) => option.value),
  ];

  const switchToManual = () => {
    setMode("manual");
    if (!description.trim() && prompt.trim()) setDescription(prompt);
    if (actor) setAssignee(`${actor.type}:${actor.id}`);
    if (!status) setStatus(initialStatus ?? statuses[0]?.key ?? "todo");
    setError(null);
  };

  const switchToAgent = () => {
    setMode("agent");
    if (!prompt.trim()) setPrompt(description.trim() || title.trim());
    const parsed = parseActorValue(assignee);
    if (parsed) setActor(parsed);
    setError(null);
  };

  const upload = async (file: PickedFile) => {
    if (!scope) return { ok: false, status: 0, error: t("Data.scope") };
    try {
      return await uploadRpc({
        ...scope,
        filename: file.name,
        contentType: file.mimeType,
        dataBase64: file.base64,
      });
    } catch (cause) {
      return { ok: false, status: 0, error: errorMessage(cause) };
    }
  };

  const pickAndUpload = async () => {
    if (!attachmentsSupported) return;
    if (attachments.length >= MAX_ATTACHMENTS) {
      toast.error(t("CreateIssue.attachmentLimit", { a: MAX_ATTACHMENTS }));
      return;
    }
    const picked = await pickFilesForUpload();
    if (!picked.supported) return;
    if (picked.rejected.some((item) => item.reason === "too_large")) {
      toast.error(t("CreateIssue.attachmentTooLarge", { a: 10 }));
    } else if (picked.rejected.length > 0) {
      toast.error(t("CreateIssue.attachmentPickFailed"));
    }
    const room = Math.max(0, MAX_ATTACHMENTS - attachments.length);
    const selected = picked.files.slice(0, room);
    if (picked.files.length > room) {
      toast.error(t("CreateIssue.attachmentLimit", { a: MAX_ATTACHMENTS }));
    }
    for (const file of selected) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setAttachments((current) => [...current, { key, name: file.name, size: file.size, status: "uploading" }]);
      const result = await upload(file);
      if (result.ok && result.attachment) {
        const remote = result.attachment;
        setAttachments((current) =>
          current.map((item) => (item.key === key ? { ...item, status: "ready", remote } : item)),
        );
      } else {
        setAttachments((current) =>
          current.map((item) =>
            item.key === key
              ? {
                  ...item,
                  status: "failed",
                  error: result.error ? errorMessage(result.error) : t("CreateIssue.uploadFailed"),
                }
              : item,
          ),
        );
      }
    }
  };

  const submit = async () => {
    if (busy || uploading) return;
    const due = dueDate.trim();
    if (due && !isValidDate(due)) {
      setError(t("CreateIssue.dueDateInvalid"));
      return;
    }
    if (failedAttachment) {
      setError(t("CreateIssue.attachmentFailedHint"));
      return;
    }
    setError(null);
    setBusy(true);
    if (mode === "agent") {
      if (!actor) {
        setBusy(false);
        setError(t("CreateIssue.creatorRequired"));
        return;
      }
      if (!prompt.trim()) {
        setBusy(false);
        setError(t("CreateIssue.promptRequired"));
        return;
      }
      const body: Record<string, unknown> = { prompt: withAttachmentLinks(prompt, readyAttachments) };
      if (actor.type === "agent") body.agent_id = actor.id;
      else body.squad_id = actor.id;
      if (project) body.project_id = project;
      if (priority !== "none") body.priority = priority;
      if (due) body.due_date = due;
      if (readyAttachments.length > 0) {
        body.attachment_ids = readyAttachments.map((item) => (item.remote as RemoteAttachment).id);
      }
      const result = await api({ method: "POST", path: "/api/issues/quick-create", body });
      setBusy(false);
      if (!result.ok) {
        setError(quickCreateError(result));
        return;
      }
      writeActor(scopeKey, actor);

      toast.show(t("CreateIssue.toastSent"), { variant: "success" });
      setJustSent(true);
      setTimeout(() => setJustSent(false), 1500);
      if (keepOpen) {
        setPrompt("");
        setAttachments([]);
        setSentCount((value) => value + 1);
        setPromptKey((value) => value + 1);
      } else {
        onCreated(null);
      }
      return;
    }

    if (!title.trim()) {
      setBusy(false);
      setError(t("CreateIssue.titleRequired"));
      return;
    }
    const body: Record<string, unknown> = { title: title.trim(), priority };
    const composed = withAttachmentLinks(description, readyAttachments);
    if (composed) body.description = composed;
    if (status) body.status = status;
    if (project) body.project_id = project;
    if (due) body.due_date = due;
    if (assignee) {
      const [kind, id] = assignee.split(":");
      if (kind && id) {
        body.assignee_type = kind;
        body.assignee_id = id;
      }
    }
    if (readyAttachments.length > 0) {
      body.attachment_ids = readyAttachments.map((item) => (item.remote as RemoteAttachment).id);
    }
    const result = await api({ method: "POST", path: "/api/issues", body });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? t("CreateIssue.errorUnknown"));
      return;
    }
    const created = result.data && typeof result.data === "object" ? (result.data as Issue) : null;

    toast.show(t("Issues.36"), { variant: "success" });
    setJustSent(true);
    setTimeout(() => setJustSent(false), 1500);
    if (keepOpen) {
      setTitle("");
      setDescription("");
      setAttachments([]);
    } else {
      onCreated(created);
    }
  };

  const selectKeepOpen = () => {
    setKeepOpen((value) => {
      writeKeepOpen(!value);
      return !value;
    });
  };

  const canSubmit =
    !busy &&
    !uploading &&
    !failedAttachment &&
    (mode === "agent" ? Boolean(actor && prompt.trim()) : Boolean(title.trim()));
  const submitLabel = busy
    ? t("CreateIssue.sending")
    : uploading
      ? t("CreateIssue.uploading")
      : justSent
        ? t("CreateIssue.sent")
        : t("CreateIssue.create");

  return (
    <Modal
      title={mode === "agent" ? t("CreateIssue.agentTitle") : t("CreateIssue.manualTitle")}
      icon={<Icon name={mode === "agent" ? "Sparkles" : "Plus"} size={16} color={ui.c.muted} />}
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Modal.Content>
        <View style={{ gap: 12 }}>
          {mode === "agent" ? (
            <>
              <CreatorPicker
                ui={ui}
                actor={actor}
                agents={eligibleAgents}
                squads={eligibleSquads}
                loading={agentsQ.loading || squadsQ.loading}
                onPick={(next) => {
                  setActor(next);
                  setError(null);
                }}
              />
              {agentsQ.error || squadsQ.error ? (
                <ErrorNote
                  ui={ui}
                  message={agentsQ.error ?? squadsQ.error ?? ""}
                  onRetry={() => {
                    agentsQ.refresh();
                    squadsQ.refresh();
                  }}
                />
              ) : null}
              {!agentsQ.loading && !squadsQ.loading && !actor ? (
                <Text style={[ui.s.muted, { color: ui.c.warning }]}>{t("CreateIssue.noCreators")}</Text>
              ) : null}
              <HostTextInput
                key={promptKey}
                value={prompt}
                onChangeText={(value) => {
                  setPrompt(value);
                  setError(null);
                }}
                multiline
                autoFocus={mode === "agent"}
                placeholder={t("CreateIssue.promptPlaceholder")}
                placeholderTextColor={ui.c.faint}
                style={[ui.s.input, ui.s.inputMulti, { minHeight: 150 }]}
              />
              {attachments.length > 0 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {attachments.map((item) => (
                    <AttachmentChip
                      key={item.key}
                      ui={ui}
                      item={item}
                      onRemove={() => setAttachments((current) => current.filter((entry) => entry.key !== item.key))}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <>
              <Field
                ui={ui}
                label={t("IssueDetail.110")}
                value={title}
                onChangeText={(value) => {
                  setTitle(value);
                  setError(null);
                }}
                placeholder={t("IssueDetail.111")}
                autoFocus
              />
              <Field
                ui={ui}
                label={t("AgentDetail.97")}
                value={description}
                onChangeText={setDescription}
                placeholder={t("IssueDetail.113")}
                multiline
              />
              {attachments.length > 0 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {attachments.map((item) => (
                    <AttachmentChip
                      key={item.key}
                      ui={ui}
                      item={item}
                      onRemove={() => setAttachments((current) => current.filter((entry) => entry.key !== item.key))}
                    />
                  ))}
                </View>
              ) : null}
            </>
          )}

          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("CreateIssue.project")}</Text>
            <Select
              ui={ui}
              value={project ?? ""}
              placeholder={t("CreateIssue.noProject")}
              onChange={(next) => setProject(next || null)}
              options={[
                { value: "", label: t("CreateIssue.noProject"), icon: "FolderKanban" },
                ...(projectsQ.data ?? []).map((entry) => ({ value: entry.id, label: entry.title, icon: "FolderKanban" })),
              ]}
            />
          </View>

          <View style={{ flexDirection: compact ? "column" : "row", gap: 12 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={ui.s.label}>{t("CreateIssue.priority")}</Text>
              <Select ui={ui} value={priority} onChange={setPriority} searchable={false} options={priorityOptions} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <DateSelect
                ui={ui}
                label={t("CreateIssue.dueDate")}
                value={dueDate}
                onChange={(value) => {
                  setDueDate(value);
                  setError(null);
                }}
                error={dueDate.trim() && !isValidDate(dueDate.trim()) ? t("CreateIssue.dueDateInvalid") : undefined}
              />
            </View>
          </View>

          {mode === "manual" ? (
            <View style={{ gap: 6 }}>
              <Text style={ui.s.label}>{t("IssueDetail.65")}</Text>
              <Select ui={ui} value={status} onChange={setStatus} options={statusOptions} />
            </View>
          ) : null}

          {mode === "manual" ? (
            <View style={{ gap: 6 }}>
              <Text style={ui.s.label}>{t("IssueDetail.68")}</Text>
              <Select
                ui={ui}
                value={assignee}
                placeholder={t("IssueDetail.69")}
                onChange={setAssignee}
                options={assigneeOptions}
              />
            </View>
          ) : null}

          {error ? <ErrorNote ui={ui} message={error} /> : null}

          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: ui.c.line,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {attachmentsSupported ? (
                <Btn
                  ui={ui}
                  label={t("CreateIssue.addAttachment")}
                  icon="Paperclip"
                  onPress={() => void pickAndUpload()}
                  disabled={busy || attachments.length >= MAX_ATTACHMENTS}
                />
              ) : null}
              {keepOpen && sentCount > 0 ? (
                <Text style={ui.s.tiny}>{t("CreateIssue.sentCount", { a: sentCount })}</Text>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mode === "agent" ? t("CreateIssue.switchToManual") : t("CreateIssue.switchToAgent")}
                onPress={mode === "agent" ? switchToManual : switchToAgent}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 5 }, pressed && ui.s.pressed]}
              >
                <Icon name="ArrowLeftRight" size={14} color={ui.c.muted} />
                <Text style={{ fontSize: 12, color: ui.c.muted }}>
                  {mode === "agent" ? t("CreateIssue.switchToManual") : t("CreateIssue.switchToAgent")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={t("CreateIssue.keepOpen")}
                accessibilityState={{ checked: keepOpen }}
                aria-checked={keepOpen}
                onPress={selectKeepOpen}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6 }, pressed && ui.s.pressed]}
              >
                <View
                  style={{
                    width: 28,
                    height: 16,
                    borderRadius: 8,
                    padding: 2,
                    backgroundColor: keepOpen ? ui.c.accent : ui.c.fillStrong,
                    alignItems: keepOpen ? "flex-end" : "flex-start",
                  }}
                >
                  <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: keepOpen ? "#fff" : ui.c.muted }} />
                </View>
                <Text style={{ fontSize: 12, color: ui.c.muted }}>{t("CreateIssue.keepOpen")}</Text>
              </Pressable>
              <Btn
                ui={ui}
                label={submitLabel}
                icon={justSent ? "Check" : undefined}
                tone="primary"
                disabled={!canSubmit}
                busy={busy || uploading}
                onPress={() => void submit()}
              />
            </View>
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

function CreatorPicker({
  ui,
  actor,
  agents,
  squads,
  loading,
  onPick,
}: {
  ui: Ui;
  actor: Actor | null;
  agents: Agent[];
  squads: Squad[];
  loading: boolean;
  onPick(actor: Actor): void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const currentAgent = actor?.type === "agent" ? agents.find((agent) => agent.id === actor.id) : undefined;
  const currentSquad = actor?.type === "squad" ? squads.find((squad) => squad.id === actor.id) : undefined;
  const currentName = currentAgent?.name ?? currentSquad?.name;
  const currentAvatar = currentAgent?.avatar_url ?? currentSquad?.avatar_url;
  const needle = query.trim().toLowerCase();
  const filteredAgents = needle ? agents.filter((agent) => agent.name.toLowerCase().includes(needle)) : agents;
  const filteredSquads = needle ? squads.filter((squad) => squad.name.toLowerCase().includes(needle)) : squads;
  const total = filteredAgents.length + filteredSquads.length;

  const pick = (next: Actor) => {
    onPick(next);
    setOpen(false);
    setQuery("");
  };

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("CreateIssue.createdBy")}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [
          ui.s.row,
          {
            gap: 7,
            minHeight: 32,
            paddingHorizontal: 2,
            borderRadius: 8,
          },
          pressed && ui.s.pressed,
        ]}
      >
        <Text style={ui.s.label}>{t("CreateIssue.createdBy")}</Text>
        {loading ? <ActivityIndicator size="small" color={ui.c.muted} /> : null}
        {currentName ? (
          <>
            <Avatar ui={ui} name={currentName} url={currentAvatar} size={20} />
            <Text style={{ fontSize: 13, color: ui.c.fg, fontWeight: "500" }}>{currentName}</Text>
          </>
        ) : (
          <Text style={{ fontSize: 13, color: ui.c.muted }}>{t("CreateIssue.pickCreator")}</Text>
        )}
        <Icon name="ChevronDown" size={14} color={ui.c.muted} />
      </Pressable>
      {open ? (
        <View
          style={{
            marginTop: 6,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: ui.c.border,
            backgroundColor: ui.c.card,
            boxShadow: ui.c.shadowLift,
            overflow: "hidden",
          }}
        >
          {total > 6 ? (
            <View
              style={[
                ui.s.row,
                { gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: ui.c.line },
              ]}
            >
              <Icon name="Search" size={12} color={ui.c.faint} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                autoFocus
                placeholder={t("CreateIssue.searchCreator")}
                placeholderTextColor={ui.c.faint}
                style={{ flex: 1, fontSize: 12, color: ui.c.fg, paddingVertical: 2 }}
              />
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: 260 }}>
            {filteredAgents.length > 0 ? (
              <>
                <Text style={[ui.s.label, { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 3 }]}>{t("CreateIssue.agentsGroup")}</Text>
                {filteredAgents.map((agent) => (
                  <CreatorRow
                    key={agent.id}
                    ui={ui}
                    name={agent.name}
                    avatarUrl={agent.avatar_url}
                    selected={actor?.type === "agent" && actor.id === agent.id}
                    onPress={() => pick({ type: "agent", id: agent.id })}
                  />
                ))}
              </>
            ) : null}
            {filteredSquads.length > 0 ? (
              <>
                <Text style={[ui.s.label, { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 3 }]}>{t("CreateIssue.squadsGroup")}</Text>
                {filteredSquads.map((squad) => (
                  <CreatorRow
                    key={squad.id}
                    ui={ui}
                    name={squad.name}
                    avatarUrl={squad.avatar_url}
                    selected={actor?.type === "squad" && actor.id === squad.id}
                    onPress={() => pick({ type: "squad", id: squad.id })}
                  />
                ))}
              </>
            ) : null}
            {total === 0 ? <Text style={[ui.s.tiny, { padding: 10 }]}>{t("CreateIssue.noCreatorsShort")}</Text> : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

function CreatorRow({
  ui,
  name,
  avatarUrl,
  selected,
  onPress,
}: {
  ui: Ui;
  name: string;
  avatarUrl?: string | null;
  selected: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        ui.s.row,
        { gap: 8, paddingHorizontal: 10, paddingVertical: 7 },
        hovered && { backgroundColor: ui.c.fillHover },
        pressed && ui.s.pressed,
        selected && { backgroundColor: ui.c.fillStrong },
      ]}
    >
      <Avatar ui={ui} name={name} url={avatarUrl} size={22} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: ui.c.fg }}>
        {name}
      </Text>
      {selected ? <Icon name="Check" size={14} color={ui.c.accent} /> : null}
    </Pressable>
  );
}

function AttachmentChip({
  ui,
  item,
  onRemove,
}: {
  ui: Ui;
  item: AttachmentItem;
  onRemove(): void;
}) {
  const failed = item.status === "failed";
  return (
    <View
      style={[
        ui.s.row,
        {
          gap: 6,
          maxWidth: 300,
          paddingHorizontal: 8,
          paddingVertical: 5,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: failed ? `${ui.c.danger}66` : ui.c.border,
          backgroundColor: failed ? `${ui.c.danger}10` : ui.c.fill,
        },
      ]}
    >
      {item.status === "uploading" ? (
        <ActivityIndicator size="small" color={ui.c.muted} />
      ) : (
        <Icon name={failed ? "AlertCircle" : "Paperclip"} size={13} color={failed ? ui.c.danger : ui.c.muted} />
      )}
      <Text numberOfLines={1} style={{ maxWidth: 170, fontSize: 12, color: failed ? ui.c.danger : ui.c.fg }}>
        {item.name}
      </Text>
      <Text style={ui.s.tiny}>{formatBytes(item.size)}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("CreateIssue.removeAttachment")}
        onPress={onRemove}
        style={({ pressed }) => [ui.s.iconBtn, pressed && ui.s.pressed]}
      >
        <Icon name="X" size={12} color={ui.c.muted} />
      </Pressable>
    </View>
  );
}
