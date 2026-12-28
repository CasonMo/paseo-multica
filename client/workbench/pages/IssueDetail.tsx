import { t } from "../i18n";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Modal as RNModal,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Avatar, Btn, Divider, Empty, ErrorNote, Field, IconBtn, LoadingRow, OverlayModal, Tag, enterToSend, useUi, type Ui , Select } from "../bits";
import { MarkdownWithHtml } from "../MarkdownWithHtml";
import { markCommentsSeen, seenCommentKey, useCommentCounts } from "../comment-counts";
import { useKeyboardInset } from "../../use-keyboard-inset";
import { asList, asRecord, useQuery } from "../api";
import { refreshInboxBadge } from "../badge";
import { useWorkbench } from "../context";
import {
  displayMentions,
  fmtDateTime,
  issueStatusColor,
  issueStatusIcon,
  issueStatusLabel,
  pickTextColor,
  priorityMeta,
  relTime,
  statusLabel,
  type Agent,
  type Comment,
  type Issue,
  type Label,
  type Project,
} from "../model";
import {
  ActivityList,
  ExecutionLogSection,
  RunLogModal,
  RunningChip,
  RunningResponseRow,
  RunsModal,
  activitiesByRoot,
  fmtDuration,
  runDurationMs,
  useIssueInsights,
  type ActiveTask,
  type TaskRun,
} from "../Execution";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;

export function IssueDetailPage({ issueId, onClose }: { issueId: string; onClose?: () => void }) {
  const ctx = useWorkbench();
  return (
    <IssueDetailInner
      key={`${ctx.server?.id ?? ""}:${ctx.workspaceId}:${issueId}`}
      issueId={issueId}
      onClose={onClose}
    />
  );
}

function IssueDetailInner({ issueId, onClose }: { issueId: string; onClose?: () => void }) {
  const ctx = useWorkbench();
  const {
    theme,
    compact,
    narrow,
    stacked,
    api,
    statuses,
    workspaceId,
    navigate,
    toast,
    invalidate,
    bump,
    hideUnassigned,
    density,
  } = ctx;
  const ui = useUi(theme, compact);
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  const key = `${workspaceId}:${bump}`;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [mentions, setMentions] = useState<Record<string, { id: string; name: string }[]>>({});
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const [mentionFor, setMentionFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [childOpen, setChildOpen] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [threadBusy, setThreadBusy] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardInset = useKeyboardInset(rootRef);
  const metrics = useRef({ y: 0, viewH: 0, contentH: 0 });
  const [scrollState, setScrollState] = useState({ canScroll: false, atBottom: true });
  const [seenCount, setSeenCount] = useState(0);

  const issueQuery = useQuery(api, issueId ? `/api/issues/${issueId}` : null, { pollMs: 4000 }, key);
  const issue = issueQuery.data && typeof issueQuery.data === "object" ? (issueQuery.data as Issue) : null;
  const parentQuery = useQuery(
    api,
    issue?.parent_issue_id ? `/api/issues/${issue.parent_issue_id}` : null,
    { pollMs: 8000 },
    `${key}:parent`,
  );
  const parent = parentQuery.data && typeof parentQuery.data === "object" ? (parentQuery.data as Issue) : null;
  const childrenQuery = useQuery(
    api,
    issueId ? `/api/issues/${issueId}/children` : null,
    { query: { limit: 50 }, pollMs: 8000, select: (data) => asList<Issue>(data, "issues", "children") },
    key,
  );
  const issueLabelsQuery = useQuery(
    api,
    issueId ? `/api/issues/${issueId}/labels` : null,
    { select: (data) => asList<Label>(data, "labels") },
    key,
  );
  const allLabelsQuery = useQuery(
    api,
    labelsOpen ? "/api/labels" : null,
    { query: { limit: 50 }, select: (data) => asList<Label>(data, "labels") },
    `${key}:labels`,
  );
  const projectsQuery = useQuery(
    api,
    "/api/projects",
    { query: { limit: 50 }, select: (data) => asList<Project>(data, "projects") },
    key,
  );
  const agentsQuery = useQuery(
    api,
    "/api/agents",
    { query: { limit: 50 }, select: (data) => asList<Agent>(data, "agents") },
    `${key}:agents`,
  );
  const membersQuery = useQuery(
    api,
    workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { query: { limit: 50 }, select: (data) => asList<Record<string, unknown>>(data, "members") },
    key,
  );

  const members = useMemo(
    () =>
      (membersQuery.data ?? []).map((raw) => {
        const user = asRecord(raw.user);
        return {
          id: String(user.id ?? raw.user_id ?? raw.id ?? ""),
          name: String(user.name ?? raw.name ?? ""),
          email: String(user.email ?? ""),
          avatar_url: (user.avatar_url as string | null) ?? null,
          role: String(raw.role ?? ""),
        };
      }),
    [membersQuery.data],
  );
  const agents = agentsQuery.data ?? [];

  const activeTaskQuery = useQuery(
    api,
    issueId ? `/api/issues/${issueId}/active-task` : null,
    { pollMs: 5000, select: (data) => asList<ActiveTask>(data, "tasks") },
    `${key}:active-task`,
  );
  const activeTasks = (activeTaskQuery.data ?? []).filter(
    (task) => task.status === "running" || task.status === "queued" || task.status === "pending" || task.status === "waiting",
  );
  const activeTask = activeTasks.find((task) => task.status === "running") ?? activeTasks[0] ?? null;
  const activeAgent = activeTask ? agents.find((agent) => agent.id === activeTask.agent_id) ?? null : null;
  const agentOf = (task: ActiveTask) => agents.find((agent) => agent.id === task.agent_id) ?? null;
  const [stopTask, setStopTask] = useState<TaskRun | null>(null);
  const [stopBusy, setStopBusy] = useState(false);

  const insights = useIssueInsights(issueId, bump, !ctx.loading);
  const runs = insights.runs;
  const commentCounts = useCommentCounts([issueId], `${issueId}:${bump}`);
  const totalComments = commentCounts[issueId];

  useEffect(() => {
    if (!issueId || insights.loading || insights.loadedFor !== issueId) return;
    // Only a confirmed full server count may advance the seen marker; the
    // insights list is capped at 200 comments and would shrink a long thread.
    if (typeof totalComments !== "number") return;
    markCommentsSeen(seenCommentKey(ctx.server?.id, ctx.workspaceId, issueId), totalComments);
  }, [issueId, insights.loading, insights.loadedFor, totalComments, ctx.server?.id, ctx.workspaceId]);
  const triggerOf = (task: ActiveTask): string | null => {
    const att = runs.find((run) => run.id === task.id)?.attribution ?? task.attribution ?? null;
    return att?.evidence?.kind === "comment" ? (att.evidence.ref_id ?? null) : null;
  };
  const [runsOpen, setRunsOpen] = useState(false);
  const [runLogId, setRunLogId] = useState<string | null>(null);
  const [openActivity, setOpenActivity] = useState<Record<string, boolean>>({});

  const confirmStop = async () => {
    if (!stopTask) return;
    setStopBusy(true);
    const result = await api({ method: "POST", path: `/api/tasks/${stopTask.id}/cancel` });
    setStopBusy(false);
    if (result.ok) {
      toast.show(t("IssueDetail.1"), { variant: "success" });
      setStopTask(null);
      activeTaskQuery.refresh();
      insights.refresh();
    } else toast.error(result.error ?? t("IssueDetail.2"));
  };

  const assignee = useMemo(() => {
    if (!issue?.assignee_id) return null;
    if (issue.assignee_type === "agent") {
      const agent = agents.find((item) => item.id === issue.assignee_id);
      return { name: agent?.name ?? t("AgentDetail.23"), url: agent?.avatar_url ?? null, kind: t("AgentDetail.23") };
    }
    if (issue.assignee_type === "squad") return { name: t("Nav.36"), url: null, kind: t("Nav.36") };
    const member = members.find((item) => item.id === issue.assignee_id);
    return { name: member?.name || t("Execution.11"), url: member?.avatar_url ?? null, kind: t("Execution.11") };
  }, [issue, agents, members]);

  const commentCount = insights.comments.length;

  const applyMetrics = () => {
    const { y, viewH, contentH } = metrics.current;
    const canScroll = contentH > viewH + 24;
    const atBottom = y + viewH >= contentH - 24;
    setScrollState((prev) => (prev.canScroll === canScroll && prev.atBottom === atBottom ? prev : { canScroll, atBottom }));
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    metrics.current = { y: contentOffset.y, viewH: layoutMeasurement.height, contentH: contentSize.height };
    applyMetrics();
  };

  const onContentSizeChange = (_width: number, height: number) => {
    metrics.current.contentH = height;
    applyMetrics();
  };

  const onScrollLayout = (event: { nativeEvent: { layout: { height: number } } }) => {
    const prevViewH = metrics.current.viewH;
    const nextViewH = event.nativeEvent.layout.height;
    metrics.current.viewH = nextViewH;
    applyMetrics();
    // 键盘抬起压缩视口时保持内容底边不动：贴底转录仍贴底（等价于滚到底），
    // 紧凑布局里流内的评论框也不会被挤出可视区。
    if (prevViewH > nextViewH) {
      scrollRef.current?.scrollTo({ y: metrics.current.y + (prevViewH - nextViewH), animated: false });
    }
  };

  useEffect(() => {
    if (scrollState.atBottom) setSeenCount(commentCount);
  }, [scrollState.atBottom, commentCount]);

  const newCount = Math.max(0, commentCount - seenCount);

  const jump = () => {
    if (scrollState.atBottom) scrollRef.current?.scrollTo({ y: 0, animated: true });
    else scrollRef.current?.scrollToEnd({ animated: true });
    setSeenCount(commentCount);
  };

  const updateIssue = async (body: Record<string, unknown>, success: string) => {
    if (!issue) return;
    setBusy(true);
    const result = await api({ method: "PUT", path: `/api/issues/${issue.id}`, body });
    setBusy(false);
    if (result.ok) {
      toast.show(success, { variant: "success" });
      issueQuery.refresh();
      invalidate();
    } else toast.error(result.error ?? t("AgentDetail.42"));
  };

  const openEdit = () => {
    if (!issue) return;
    setEditTitle(issue.title ?? "");
    setEditDescription(issue.description ?? "");
    setEditOpen(true);
  };

  const saveEdit = async () => {
    if (!editTitle.trim()) {
      toast.error(t("IssueDetail.10"));
      return;
    }
    setEditOpen(false);
    await updateIssue({ title: editTitle.trim(), description: editDescription }, t("IssueDetail.11"));
  };

  const closeComposer = () => {
    setReplyTo(null);
    setMentionFor(null);
  };

  const sendComment = async (key: string, parentId: string | null) => {
    if (!issue || sendingRef.current) return;
    const draft = (drafts[key] ?? "").trim();
    if (!draft) return;
    const content = (mentions[key] ?? []).reduce(
      (text, item) => text.split(`@${item.name}`).join(`[@${item.name}](mention://agent/${item.id})`),
      draft,
    );
    sendingRef.current = true;
    setSendingKey(key);
    try {
      const body: Record<string, unknown> = { content };
      if (parentId) body.parent_id = parentId;
      const result = await api({ method: "POST", path: `/api/issues/${issue.id}/comments`, body });
      if (result.ok) {
        setDrafts((prev) => ({ ...prev, [key]: "" }));
        setMentions((prev) => ({ ...prev, [key]: [] }));
        closeComposer();
        insights.refresh();
        invalidate();
        toast.show(parentId ? t("IssueDetail.12") : t("IssueDetail.13"), { variant: "success" });
      } else {
        toast.error(result.error ?? t("Chat.2"));
      }
    } finally {
      sendingRef.current = false;
      setSendingKey(null);
    }
  };

  const insertMention = (agent: Agent) => {
    const key = mentionFor ?? "root";
    setDrafts((prev) => {
      const current = prev[key] ?? "";
      const sep = current && !current.endsWith(" ") ? " " : "";
      return { ...prev, [key]: `${current}${sep}@${agent.name} ` };
    });
    setMentions((prev) => ({ ...prev, [key]: [...(prev[key] ?? []).filter((item) => item.id !== agent.id), { id: agent.id, name: agent.name }] }));
    setMentionFor(null);
  };

  const toggleResolve = async (item: Comment) => {
    const resolved = Boolean(item.resolved_at);
    setThreadBusy(item.id);
    const result = await api({ method: resolved ? "DELETE" : "POST", path: `/api/comments/${item.id}/resolve` });
    setThreadBusy(null);
    if (result.ok) {
      insights.refresh();
      toast.show(resolved ? t("IssueDetail.15") : t("IssueDetail.16"), { variant: "success" });
    } else toast.error(result.error ?? t("Automation.13"));
  };

  const addChild = async () => {
    if (!issue || !childTitle.trim()) return;
    setBusy(true);
    const body: Record<string, unknown> = { title: childTitle.trim(), parent_issue_id: issue.id };
    if (issue.project_id) body.project_id = issue.project_id;
    const result = await api({ method: "POST", path: "/api/issues", body });
    setBusy(false);
    if (result.ok) {
      setChildTitle("");
      setChildOpen(false);
      childrenQuery.refresh();
      invalidate();
      toast.show(t("IssueDetail.18"), { variant: "success" });
    } else toast.error(result.error ?? t("IssueDetail.19"));
  };

  const attachLabel = async (label: Label) => {
    if (!issue) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/issues/${issue.id}/labels`, body: { label_id: label.id } });
    setBusy(false);
    if (result.ok) {
      toast.show(t("IssueDetail.20", { a: label.name }), { variant: "success" });
      setLabelsOpen(false);
      issueLabelsQuery.refresh();
      invalidate();
    } else toast.error(result.error ?? t("IssueDetail.21"));
  };

  const detachLabel = async (label: Label) => {
    if (!issue) return;
    const result = await api({ method: "DELETE", path: `/api/issues/${issue.id}/labels/${label.id}` });
    if (result.ok) {
      toast.show(t("IssueDetail.22", { a: label.name }), { variant: "success" });
      issueLabelsQuery.refresh();
      invalidate();
    } else toast.error(result.error ?? t("IssueDetail.23"));
  };

  const rerun = async () => {
    if (!issue) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/issues/${issue.id}/rerun` });
    setBusy(false);
    if (result.ok) toast.show(t("IssueDetail.24"), { variant: "success" });
    else toast.error(result.error ?? t("IssueDetail.25"));
  };

  const quick = async (action: "read", message: string) => {
    if (!issue) return;
    const result = await api({ method: "POST", path: `/api/inbox/issues/${issue.id}/${action}` });
    if (result.ok) {
      toast.show(message, { variant: "success" });
      refreshInboxBadge();
    } else toast.error(result.error ?? t("Automation.13"));
  };

  const removeIssue = async () => {
    if (!issue) return;
    setBusy(true);
    const result = await api({ method: "DELETE", path: `/api/issues/${issue.id}` });
    setBusy(false);
    setConfirmDelete(false);
    if (result.ok) {
      toast.show(t("IssueDetail.27"), { variant: "success" });
      invalidate();
      navigate("issues");
    } else toast.error(result.error ?? t("Automation.15"));
  };

  if (!issueId) {
    return <Empty ui={ui} icon="AlertCircle" title={t("IssueDetail.29")} action={<Btn ui={ui} label={t("IssueDetail.30")} onPress={() => navigate("issues")} />} />;
  }

  if (issueQuery.loading && !issue) return <LoadingRow ui={ui} label={t("IssueDetail.31")} />;
  if (issueQuery.error && !issue) {
    return (
      <View style={{ padding: 16 }}>
        <ErrorNote ui={ui} message={issueQuery.error} onRetry={issueQuery.refresh} />
        <View style={{ marginTop: 10 }}>
          <Btn
            ui={ui}
            label={onClose ? t("Execution.32") : t("IssueDetail.32")}
            icon={onClose ? "X" : "ArrowLeft"}
            onPress={() => (onClose ? onClose() : navigate("issues"))}
          />
        </View>
      </View>
    );
  }
  if (!issue) return null;

  const comments = insights.comments;
  const commentById = new Map(comments.map((item) => [item.id, item]));
  const roots = comments.filter((item) => !item.parent_id || !commentById.has(item.parent_id));
  const activityMap = activitiesByRoot(insights.timeline, roots);
  const runLogRun = runLogId ? runs.find((run) => run.id === runLogId) ?? null : null;
  const threadOf = (id: string) =>
    comments.filter((item) => {
      let cursor = item.parent_id ?? null;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor)) {
        if (cursor === id) return true;
        seen.add(cursor);
        cursor = commentById.get(cursor)?.parent_id ?? null;
      }
      return false;
    });
  const children = childrenQuery.data ?? [];
  const issueLabels = issueLabelsQuery.data ?? [];
  const attachedIds = new Set(issueLabels.map((label) => label.id));
  const availableLabels = (allLabelsQuery.data ?? []).filter(
    (label) => (label.resource_type ?? "issue") === "issue" && !attachedIds.has(label.id),
  );
  const project = (projectsQuery.data ?? []).find((item) => item.id === issue.project_id) ?? null;
  const personOf = (type?: string | null, id?: string | null) => {
    if (!id) return null;
    if (type === "agent") {
      const agent = agents.find((item) => item.id === id);
      return { name: agent?.name ?? t("AgentDetail.23"), url: agent?.avatar_url ?? null };
    }
    if (type === "squad") return { name: t("Nav.36"), url: null };
    const member = members.find((item) => item.id === id);
    return { name: member?.name || t("Execution.11"), url: member?.avatar_url ?? null };
  };
  const openReply = (rootId: string, item: Comment) => {
    setReplyTo(item);
    setCollapsed((prev) => ({ ...prev, [rootId]: false }));
    setMentionFor(null);
  };
  const replyChip = (item: Comment) => (
    <View
      style={[
        ui.s.row,
        {
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 5,
          borderRadius: 6,
          backgroundColor: `${ui.c.brand}14`,
        },
      ]}
    >
      <Icon name="CornerDownRight" size={12} color={ui.c.brand} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: ui.c.fg }}>
        {t("Execution.58")} {commentAuthor(item, agents, members).name}{t("IssueDetail.151")}
        {item.content.replace(/\[@([^\]]+)\]\(mention:\/\/[^)]+\)/g, "@$1").replace(/\s+/g, " ").slice(0, 40)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("IssueDetail.37")}
        onPress={closeComposer}
        style={({ pressed }) => [pressed && ui.s.pressed]}
      >
        <Icon name="X" size={12} color={ui.c.muted} />
      </Pressable>
    </View>
  );

  const pad =
    density === "dense"
      ? compact || stacked
        ? 10
        : 12
      : density === "compact"
        ? compact || stacked
          ? 12
          : 16
        : compact || stacked
          ? 16
          : narrow
            ? 20
            : 28;
  const half = `${ui.c.line}80`;
  const hasNew = newCount > 0 && !scrollState.atBottom;
  const jumpButton = scrollState.canScroll ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={scrollState.atBottom ? t("IssueDetail.38") : hasNew ? t("IssueDetail.39", { a: newCount }) : t("IssueDetail.40")}
      onPress={jump}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        ui.s.row,
        {
          position: "absolute",
          right: 14,
          bottom: 14,
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: hasNew ? `${ui.c.brand}66` : ui.c.border,
          backgroundColor: hasNew ? `${ui.c.brand}1f` : ui.c.card,
          boxShadow: ui.c.shadowLift,
          zIndex: 20,
        },
        hovered && { borderColor: ui.c.brand },
        pressed && ui.s.pressed,
      ]}
    >
      <Icon name={scrollState.atBottom ? "ArrowUp" : "ArrowDown"} size={14} color={hasNew ? ui.c.brand : ui.c.muted} />
      <Text style={{ fontSize: 12, fontWeight: "500", color: hasNew ? ui.c.brand : ui.c.fg }}>
        {scrollState.atBottom ? t("IssueDetail.41") : hasNew ? t("IssueDetail.42", { a: newCount }) : t("IssueDetail.40")}
      </Text>
    </Pressable>
  ) : null;

  const content = (
    <>
      {insights.failed.runs || insights.failed.usage || insights.failed.timeline || insights.failed.comments ? (
        <ErrorNote ui={ui} message={t("PaseoPanel.116")} onRetry={insights.refresh} />
      ) : null}
      <View style={{ gap: 8 }}>
        <Text
          style={{
            color: ui.c.fg,
            fontSize: dk === 2 ? 17 : dk === 1 ? 18 : compact ? 20 : 24,
            fontWeight: "600",
            lineHeight: dk === 2 ? 23 : dk === 1 ? 25 : compact ? 28 : 32,
          }}
        >
          {issue.title}
        </Text>
        <View style={[ui.s.row, { gap: 10, flexWrap: "wrap" }]}>
          <Text style={ui.s.tiny}>{t("AgentDetail.32")} {relTime(issue.updated_at)}</Text>
          {issue.due_date ? (
            <View style={[ui.s.row, { gap: 4 }]}>
              <Icon name="CalendarClock" size={12} color={ui.c.warning} />
              <Text style={ui.s.tiny}>{t("IssueDetail.45")} {issue.due_date}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {issue.description ? (
        <MarkdownWithHtml ui={ui}>{issue.description}</MarkdownWithHtml>
      ) : (
        <Text style={[ui.s.muted, { fontStyle: "italic" }]}>{t("IssueDetail.46")}</Text>
      )}

      <View style={{ gap: 8 }}>
        <View style={[ui.s.row, { gap: 8 }]}>
          <Text style={{ flex: 1, fontSize: 14, fontWeight: "500", color: ui.c.fg }}>
            {t("IssueDetail.47")}{children.length > 0 ? ` · ${children.length}` : ""}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("IssueDetail.48")}
            onPress={() => setChildOpen((value) => !value)}
            style={({ pressed }) => [ui.s.row, { gap: 4 }, pressed && ui.s.pressed]}
          >
            <Icon name="Plus" size={13} color={ui.c.muted} />
            <Text style={ui.s.tiny}>{t("IssueDetail.48")}</Text>
          </Pressable>
        </View>

        {childOpen ? (
          <View style={[ui.s.row, { gap: 6 }]}>
            <View
              style={[
                ui.s.row,
                {
                  flex: 1,
                  gap: 6,
                  paddingHorizontal: 8,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: ui.c.border,
                  backgroundColor: ui.c.card,
                  height: 32,
                },
              ]}
            >
              <Icon name="CornerDownRight" size={13} color={ui.c.muted} />
              <TextInput
                value={childTitle}
                onChangeText={setChildTitle}
                placeholder={t("IssueDetail.50")}
                placeholderTextColor={ui.c.faint}
                onSubmitEditing={() => void addChild()}
                autoFocus
                style={{ flex: 1, color: ui.c.fg, fontSize: 13, paddingVertical: 5 }}
              />
            </View>
            <Btn
              ui={ui}
              label={t("IssueDetail.51")}
              icon="Plus"
              tone="primary"
              busy={busy}
              disabled={!childTitle.trim()}
              onPress={() => void addChild()}
            />
          </View>
        ) : null}

        {parent || children.length > 0 ? (
          <View style={[ui.s.panel, { borderRadius: 8, borderColor: ui.c.line }]}>
            {parent ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("IssueDetail.52", { a: parent.identifier })}
                onPress={() => navigate("issue", { id: parent.id })}
                style={({ pressed }) => [
                  ui.s.row,
                  { gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 37 },
                  pressed && ui.s.pressed,
                ]}
              >
                <Text style={{ fontSize: 12, color: ui.c.muted, fontWeight: "500" }}>{t("IssueDetail.53")}</Text>
                <Text style={ui.s.idText}>{parent.identifier}</Text>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: ui.c.fg }}>
                  {parent.title}
                </Text>
                <Icon name={issueStatusIcon(parent, statuses)} size={14} color={issueStatusColor(parent, statuses)} />
              </Pressable>
            ) : null}
            {children.map((child, index) => {
              const owner = personOf(child.assignee_type, child.assignee_id);
              return (
                <View key={child.id}>
                  {index > 0 || parent ? <Divider ui={ui} color={half} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${child.identifier} ${child.title}`}
                    onPress={() => navigate("issue", { id: child.id })}
                    style={({ pressed }) => [
                      ui.s.row,
                      { gap: 10, paddingHorizontal: 12, paddingVertical: 8, minHeight: 37 },
                      pressed && ui.s.pressed,
                    ]}
                  >
                    <Icon name={issueStatusIcon(child, statuses)} size={14} color={issueStatusColor(child, statuses)} />
                    <Text style={ui.s.idText}>{child.identifier}</Text>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: ui.c.fg }}>
                      {child.title}
                    </Text>
                    {owner ? <Avatar ui={ui} name={owner.name} url={owner.url} size={20} /> : null}
                    <Text numberOfLines={1} style={[ui.s.tiny, { maxWidth: 96 }]}>
                      {issueStatusLabel(child, statuses)}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : !childOpen ? (
          <Text style={ui.s.tiny}>{t("IssueDetail.54")}</Text>
        ) : null}
      </View>

      <View style={{ gap: 10 }}>
        <Text style={{ fontSize: 14, fontWeight: "500", color: ui.c.fg }}>
          {t("IssueDetail.55")}{comments.length > 0 ? ` · ${comments.length}` : ""}
        </Text>
        {insights.loading && comments.length === 0 ? (
          <View style={ui.s.panel}>
            <LoadingRow ui={ui} />
          </View>
        ) : comments.length === 0 ? (
          <View style={ui.s.panel}>
            {insights.failed.comments ? null : (
              <Text style={[ui.s.tiny, { padding: 16 }]}>
                {t("IssueDetail.56")}
              </Text>
            )}
            {activeTasks.map((task) => (
              <RunningResponseRow key={task.id} ui={ui} task={task} agent={agentOf(task)} onOpenLog={setRunLogId} onStop={setStopTask} />
            ))}
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {roots.map((root) => {
              const replies = threadOf(root.id);
              const hasRunning = activeTasks.some((task) => {
                const tr = triggerOf(task);
                return Boolean(tr && (tr === root.id || replies.some((item) => item.id === tr)));
              });
              const folded = collapsed[root.id] === true && !hasRunning;
              const target = replyTo && (replyTo.id === root.id || replies.some((item) => item.id === replyTo.id)) ? replyTo : null;
              const activities = activityMap.get(root.id) ?? [];
              const actOpen = openActivity[root.id] === true;
              return (
                <View key={root.id}>
                  <View style={[ui.s.panel, mentionFor === root.id && { overflow: "visible" }]}>
                    <CommentCard
                      ui={ui}
                      item={root}
                      agents={agents}
                      members={members}
                      runs={runs}
                      onOpenRun={setRunLogId}
                      busy={threadBusy === root.id}
                      onReply={() => openReply(root.id, root)}
                      onResolve={() => void toggleResolve(root)}
                      runningTask={activeTasks.find((task) => triggerOf(task) === root.id) ?? null}
                      onStopRun={setStopTask}
                    />
                    {folded
                      ? null
                      : replies.map((reply) => (
                          <View key={reply.id}>
                            <Divider ui={ui} color={half} />
                            <CommentCard
                              ui={ui}
                              item={reply}
                              agents={agents}
                              members={members}
                              runs={runs}
                              onOpenRun={setRunLogId}
                              replyToName={commentAuthor(commentById.get(reply.parent_id ?? "") ?? null, agents, members).name}
                              busy={threadBusy === reply.id}
                              onReply={() => openReply(root.id, reply)}
                              onResolve={() => void toggleResolve(reply)}
                              runningTask={activeTasks.find((task) => triggerOf(task) === reply.id) ?? null}
                              onStopRun={setStopTask}
                            />
                          </View>
                        ))}
                    <Divider ui={ui} color={half} />
                    <ReplyBand
                      ui={ui}
                      value={drafts[root.id] ?? ""}
                      onChangeText={(text) => setDrafts((prev) => ({ ...prev, [root.id]: text }))}
                      chip={target ? replyChip(target) : null}
                      busy={sendingKey === root.id}
                      agents={agents}
                      allowMentions
                      mentionOpen={mentionFor === root.id}
                      onMention={() => setMentionFor((prev) => (prev === root.id ? null : root.id))}
                      onCloseMention={() => setMentionFor(null)}
                      onPickAgent={insertMention}
                      onSend={() => void sendComment(root.id, target ? target.id : root.id)}
                    />
                    {activities.length > 0 ? (
                      <>
                        <Divider ui={ui} color={half} />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={actOpen ? t("IssueDetail.57", { a: activities.length }) : t("IssueDetail.58", { a: activities.length })}
                          accessibilityState={{ expanded: actOpen }}
                          onPress={() => setOpenActivity((prev) => ({ ...prev, [root.id]: !actOpen }))}
                          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                            ui.s.row,
                            { gap: 5, paddingHorizontal: 16, paddingVertical: 7 },
                            hovered && { backgroundColor: ui.c.fillHover },
                            pressed && ui.s.pressed,
                          ]}
                        >
                          <Icon name={actOpen ? "ChevronDown" : "ChevronRight"} size={13} color={ui.c.muted} />
                          <Text style={{ fontSize: 12, color: ui.c.muted }}>{activities.length} {t("IssueDetail.59")}</Text>
                        </Pressable>
                        {actOpen ? (
                          <View style={{ paddingBottom: 8 }}>
                            <ActivityList ui={ui} entries={activities} statuses={statuses} agents={agents} runs={runs} />
                          </View>
                        ) : null}
                      </>
                    ) : null}
                  </View>
                  {replies.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={folded ? t("IssueDetail.60", { a: replies.length }) : t("IssueDetail.61", { a: replies.length })}
                      accessibilityState={{ expanded: !folded }}
                      onPress={() => setCollapsed((prev) => ({ ...prev, [root.id]: !folded }))}
                      style={({ pressed }) => [
                        ui.s.row,
                        { gap: 5, paddingHorizontal: 4, paddingVertical: 7 },
                        pressed && ui.s.pressed,
                      ]}
                    >
                      <Icon name={folded ? "ChevronRight" : "ChevronDown"} size={13} color={ui.c.muted} />
                      <Text style={{ fontSize: 12, color: ui.c.muted }}>{replies.length} {t("IssueDetail.62")}</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            {activeTasks
              .filter((task) => {
                const tr = triggerOf(task);
                return !tr || !commentById.has(tr);
              })
              .map((task) => (
                <View key={task.id} style={[ui.s.panel, { paddingVertical: 4 }]}>
                  <RunningResponseRow ui={ui} task={task} agent={agentOf(task)} onOpenLog={setRunLogId} onStop={setStopTask} />
                </View>
              ))}
          </View>
        )}
      </View>
    </>
  );

  const composer = (
    <CommentComposer
      ui={ui}
      value={drafts.root ?? ""}
      onChangeText={(text) => setDrafts((prev) => ({ ...prev, root: text }))}
      placeholder={t("IssueDetail.63")}
      busy={sendingKey === "root"}
      agents={agents}
      allowMentions
      mentionOpen={mentionFor === "root"}
      onMention={() => setMentionFor((prev) => (prev === "root" ? null : "root"))}
      onCloseMention={() => setMentionFor(null)}
      onPickAgent={insertMention}
      onSend={() => void sendComment("root", null)}
    />
  );

  const panel = (
    <>
      <PanelSection ui={ui} title={t("IssueDetail.64")}>
        <View style={{ gap: 4 }}>
          <Text style={ui.s.label}>{t("IssueDetail.65")}</Text>
          <Select
            ui={ui}
            value={issue.status}
            disabled={busy}
            onChange={(next) => {
              void updateIssue({ status: next }, t("IssueDetail.96"));
            }}
            options={statuses.map((entry) => ({ value: entry.key, label: statusLabel(entry), color: entry.color }))}
          />
        </View>
        <View style={{ gap: 4 }}>
          <Text style={ui.s.label}>{t("IssueDetail.66")}</Text>
          <View style={[ui.s.row, { gap: 6, paddingVertical: 2 }]}>
            {(["urgent", "high", "medium", "low", "none"] as const).map((value) => {
              const meta = priorityMeta(value);
              const color =
                meta.tone === "danger"
                  ? ui.c.danger
                  : meta.tone === "warning"
                    ? ui.c.high
                    : meta.tone === "accent"
                      ? ui.c.brand
                      : ui.c.muted;
              const selected = (issue.priority ?? "none") === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={meta.label}
                  accessibilityState={{ selected }}
                  disabled={busy}
                  onPress={() => {
                    if (!selected) void updateIssue({ priority: value }, t("IssueDetail.97"));
                  }}
                  style={({ pressed }) => [
                    {
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 2,
                      borderColor: selected ? color : "transparent",
                    },
                    pressed && ui.s.pressed,
                  ]}
                >
                  {value === "none" ? (
                    <View
                      style={{
                        width: 13,
                        height: 13,
                        borderRadius: 7,
                        borderWidth: 2,
                        borderColor: ui.c.muted,
                      }}
                    />
                  ) : (
                    <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color }} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={{ gap: 4 }}>
          <Text style={ui.s.label}>{t("IssueDetail.68")}</Text>
          <Select
            ui={ui}
            value={issue.assignee_id ? `${issue.assignee_type}:${issue.assignee_id}` : ""}
            disabled={busy}
            placeholder={hideUnassigned && !issue.assignee_id ? "" : t("IssueDetail.69")}
            onChange={(next) => {
              if (!next) {
                void updateIssue({ assignee_type: null, assignee_id: null }, t("IssueDetail.99"));
                return;
              }
              const [kind, id] = next.split(":");
              const name = kind === "agent" ? agents.find((a) => a.id === id)?.name : members.find((m) => m.id === id)?.name;
              void updateIssue({ assignee_type: kind, assignee_id: id }, t("IssueDetail.102", { a: name ?? "" }));
            }}
            options={[
              ...(hideUnassigned && !issue.assignee_id
                ? []
                : [
                    {
                      value: "",
                      label: hideUnassigned ? t("PaseoPanel.101") : t("IssueDetail.100"),
                      icon: "UserMinus",
                    },
                  ]),
              ...agents.map((agent) => ({ value: `agent:${agent.id}`, label: agent.name, icon: "Bot" })),
              ...members.map((member) => ({ value: `member:${member.id}`, label: member.name, icon: "User" })),
            ]}
          />
        </View>
        <View style={{ gap: 4 }}>
          <Text style={ui.s.label}>{t("Nav.3")}</Text>
          <Select
            ui={ui}
            value={issue.project_id ?? ""}
            disabled={busy}
            placeholder={t("IssueDetail.71")}
            onChange={(next) => void updateIssue({ project_id: next || null }, t("IssueDetail.11"))}
            options={[{ value: "", label: t("IssueDetail.71"), icon: "FolderKanban" }, ...(projectsQuery.data ?? []).map((p) => ({ value: p.id, label: p.title, icon: "FolderKanban" }))]}
          />
        </View>
        <PropRow ui={ui} label={t("Nav.7")} onPress={() => navigate("workflows")}>
          <Icon name="Workflow" size={13} color={ui.c.muted} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: ui.c.fg }}>
            {issue.stage || t("IssueDetail.73")}
          </Text>
        </PropRow>
        <PropRow ui={ui} label={t("AgentDetail.5")}>
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
            {issueLabels.length === 0 ? <Text style={{ fontSize: 13, color: ui.c.muted }}>{t("IssueDetail.75")}</Text> : null}
            {issueLabels.map((label) => {
              const ink = pickTextColor(label.color);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("AgentDetail.88", { a: label.name })}
                  key={label.id}
                  onPress={() => void detachLabel(label)}
                  style={({ pressed }) => [
                    ui.s.row,
                    {
                      gap: 4,
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 6,
                      backgroundColor: label.color,
                    },
                    pressed && ui.s.pressed,
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "500", color: ink }}>{label.name}</Text>
                  <Icon name="X" size={10} color={ink} />
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("IssueDetail.77")}
              onPress={() => setLabelsOpen(true)}
              style={({ pressed }) => [ui.s.iconBtn, pressed && ui.s.pressed]}
            >
              <Icon name="Plus" size={14} color={ui.c.muted} />
            </Pressable>
          </View>
        </PropRow>
      </PanelSection>

      <PanelSection ui={ui} title={t("IssueDetail.78")}>
        <View style={{ paddingHorizontal: 7, gap: 6 }}>
          <DetailLine ui={ui} label={t("IssueDetail.79")} value={issue.identifier} />
          <DetailLine ui={ui} label={t("IssueDetail.80")} value={fmtDateTime(issue.created_at)} />
          <DetailLine ui={ui} label={t("AgentDetail.32")} value={fmtDateTime(issue.updated_at)} />
          {assignee ? <DetailLine ui={ui} label={t("IssueDetail.82")} value={assignee.kind} /> : null}
        </View>
      </PanelSection>

      <PanelSection ui={ui} title={t("IssueDetail.83", { a: runs.length })}>
        <ExecutionLogSection
          ui={ui}
          runs={runs}
          usage={insights.usage}
          agents={agents}
          onOpenRuns={() => setRunsOpen(true)}
          onOpenRun={setRunLogId}
        />
      </PanelSection>

      <PanelSection ui={ui} title={t("IssueDetail.84")} defaultOpen={false}>
        <View style={{ gap: 6, paddingHorizontal: 7 }}>
          <Btn ui={ui} label={t("IssueDetail.85")} icon="CheckCheck" onPress={() => void quick("read", t("Inbox.28"))} />
          <Btn ui={ui} label={t("IssueDetail.87")} icon="RotateCw" busy={busy} onPress={() => void rerun()} />
          <Btn ui={ui} label={t("IssueDetail.88")} icon="Plug" onPress={() => navigate("settings", { tab: "api" })} />
        </View>
      </PanelSection>
    </>
  );

  return (
    <View
      ref={rootRef}
      style={[{ flex: 1 }, keyboardInset > 0 ? { marginBottom: keyboardInset } : null]}
    >
      <View
        style={[
          ui.s.row,
          {
            gap: 6,
            paddingHorizontal: compact ? (dk === 2 ? 8 : 10) : dk === 2 ? 8 : dk === 1 ? 12 : 16,
            height: dk === 2 ? 36 : dk === 1 ? 40 : 48,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: ui.c.line,
            backgroundColor: ui.c.canvas,
          },
        ]}
      >
        {onClose ? null : (
          <IconBtn ui={ui} icon="ArrowLeft" label={t("IssueDetail.89")} onPress={() => navigate("issues")} />
        )}
        <Text numberOfLines={1} style={{ fontSize: 14, color: ui.c.muted, flexShrink: 1 }}>
          {project?.title ?? t("AgentDetail.3")}
        </Text>
        <Icon name="ChevronRight" size={12} color={ui.c.faint} />
        <Text style={{ fontSize: 12, color: ui.c.fg }}>{issue.identifier}</Text>
        {activeAgent ? <RunningChip ui={ui} agent={activeAgent} compact={compact || narrow} /> : null}
        <View style={ui.s.grow} />
        <IconBtn ui={ui} icon="Pencil" label={t("IssueDetail.91")} onPress={openEdit} />
        <IconBtn ui={ui} icon="RotateCw" label={t("IssueDetail.92")} onPress={() => void rerun()} />
        <IconBtn ui={ui} icon="Trash2" label={t("IssueDetail.93")} color={ui.c.danger} onPress={() => setConfirmDelete(true)} />
        {onClose ? (
          <IconBtn ui={ui} icon="X" label={t("Execution.32")} onPress={onClose} />
        ) : null}
      </View>

      {compact || stacked ? (
        <View style={{ flex: 1, position: "relative" }}>
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            onContentSizeChange={onContentSizeChange}
            onLayout={onScrollLayout}
            scrollEventThrottle={16}
            style={{ flex: 1 }}
            contentContainerStyle={{
              padding: pad,
              paddingBottom:
                density === "dense" ? 16 : density === "compact" ? 22 : 32,
              gap: density === "dense" ? 12 : density === "compact" ? 15 : 20,
            }}
          >
            {content}
            {composer}
            <View style={{ gap: 16 }}>{panel}</View>
          </ScrollView>
          {jumpButton}
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flex: 1, position: "relative" }}>
              <ScrollView
                ref={scrollRef}
                onScroll={onScroll}
                onContentSizeChange={onContentSizeChange}
                onLayout={onScrollLayout}
                scrollEventThrottle={16}
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: pad, paddingBottom: 24 }}
              >
                <View
                  style={{
                    width: "100%",
                    maxWidth: 896,
                    alignSelf: "center",
                    gap: density === "dense" ? 14 : density === "compact" ? 18 : 24,
                  }}
                >
                  {content}
                </View>
              </ScrollView>
              {jumpButton}
            </View>
            <View style={{ paddingHorizontal: pad, paddingBottom: 16 }}>
              <View style={{ width: "100%", maxWidth: 896, alignSelf: "center" }}>{composer}</View>
            </View>
          </View>
          <ScrollView
            style={{
              width: dk === 2 ? (narrow ? 196 : 210) : dk === 1 ? (narrow ? 210 : 228) : narrow ? 224 : 248,
              flexGrow: 0,
              flexShrink: 0,
            }}
            contentContainerStyle={{
              padding: dk === 2 ? 8 : dk === 1 ? 10 : 14,
              paddingBottom: dk === 2 ? 16 : dk === 1 ? 20 : 28,
              gap: dk === 2 ? 8 : dk === 1 ? 10 : 14,
            }}
          >
            {panel}
          </ScrollView>
        </View>
      )}

      <OverlayModal
        ui={ui}
        title={t("IssueDetail.77")}
        icon={<Icon name="Tags" size={16} color={ui.c.muted} />}
        open={labelsOpen}
        onClose={() => setLabelsOpen(false)}
      >
        <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 2 }}>
          {allLabelsQuery.loading && availableLabels.length === 0 ? <LoadingRow ui={ui} /> : null}
          {!allLabelsQuery.loading && availableLabels.length === 0 ? (
            <Empty ui={ui} icon="Tags" title={t("IssueDetail.106")} description={t("IssueDetail.107")} />
          ) : null}
          {availableLabels.map((label) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("AgentDetail.91", { a: label.name })}
              key={label.id}
              disabled={busy}
              onPress={() => void attachLabel(label)}
              style={({ pressed }) => [ui.s.menuItem, pressed && ui.s.pressed]}
            >
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: label.color }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, color: ui.c.fg }}>{label.name}</Text>
                {label.description ? <Text style={ui.s.tiny}>{label.description}</Text> : null}
              </View>
              <Icon name="Plus" size={14} color={ui.c.muted} />
            </Pressable>
          ))}
        </ScrollView>
      </OverlayModal>

      <OverlayModal
        ui={ui}
        title={t("IssueDetail.91")}
        icon={<Icon name="Pencil" size={16} color={ui.c.muted} />}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        maxWidth={640}
      >
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("IssueDetail.110")} value={editTitle} onChangeText={setEditTitle} placeholder={t("IssueDetail.111")} />
          <Field
            ui={ui}
            label={t("AgentDetail.97")}
            value={editDescription}
            onChangeText={setEditDescription}
            multiline
            placeholder={t("IssueDetail.113")}
          />
        </ScrollView>
        <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, marginTop: 12 }]}>
          <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setEditOpen(false)} />
          <Btn ui={ui} label={t("AgentDetail.72")} tone="primary" onPress={() => void saveEdit()} />
        </View>
      </OverlayModal>

      {confirmDelete ? (
        <RNModal transparent visible animationType="fade" onRequestClose={() => setConfirmDelete(false)}>
          <View
            style={{
              flex: 1,
              backgroundColor: ui.c.scrim,
              alignItems: "center",
              justifyContent: "center",
              padding: compact ? 8 : 20,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Execution.32")}
              onPress={() => setConfirmDelete(false)}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={{
                width: "90%",
                maxWidth: 440,
                backgroundColor: ui.c.card,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: ui.c.border,
                padding: dk === 2 ? 12 : 16,
                gap: 12,
                boxShadow: ui.c.shadowLift,
              }}
            >
              <View style={[ui.s.row, { gap: 8 }]}>
                <Icon name="TriangleAlert" size={18} color={ui.c.danger} />
                <Text style={[ui.s.h2]}>{t("IssueDetail.93")}</Text>
              </View>
              <Text style={ui.s.body}>{t("IssueDetail.117")} {issue.identifier}{t("IssueDetail.118")}</Text>
              {children.length > 0 ? <Text style={ui.s.muted}>{t("IssueDetail.152", { a: children.length })}</Text> : null}
              <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
                <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setConfirmDelete(false)} />
                <Btn ui={ui} label={t("SquadDetail.21")} tone="danger" busy={busy} onPress={() => void removeIssue()} />
              </View>
            </View>
          </View>
        </RNModal>
      ) : null}

      <RunsModal
        ui={ui}
        open={runsOpen}
        onClose={() => setRunsOpen(false)}
        issueIdentifier={issue.identifier}
        issueTitle={issue.title}
        runs={runs}
        usage={insights.usage}
        agents={agents}
        onOpenRun={(id) => { setRunsOpen(false); setRunLogId(id); }}
      />
      <RunLogModal
        ui={ui}
        run={runLogRun}
        agents={agents}
        comments={comments}
        onClose={() => setRunLogId(null)}
      />
      <OverlayModal
        ui={ui}
        title={t("Execution.6")}
        icon={<Icon name="Square" size={16} color={ui.c.danger} />}
        open={Boolean(stopTask)}
        onClose={() => setStopTask(null)}
        maxWidth={460}
      >
        <View style={{ gap: 12 }}>
          <Text style={ui.s.body}>
            {t("IssueDetail.122")} {stopTask ? (agents.find((agent) => agent.id === stopTask.agent_id)?.name ?? t("AgentDetail.23")) : ""} {t("IssueDetail.124")}
          </Text>
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setStopTask(null)} />
            <Btn ui={ui} label={t("Execution.6")} tone="danger" busy={stopBusy} onPress={() => void confirmStop()} />
          </View>
        </View>
      </OverlayModal>
    </View>
  );
}

function PanelSection({ ui, title, children, defaultOpen = true }: { ui: Ui; title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const dk = ui.density === "dense" ? 2 : ui.density === "compact" ? 1 : 0;
  return (
    <View style={{ gap: 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [
          ui.s.row,
          {
            gap: dk ? 3 : 4,
            height: dk === 2 ? 22 : dk === 1 ? 25 : 28,
            paddingHorizontal: dk ? 5 : 7,
            borderRadius: 6,
          },
          pressed && ui.s.pressed,
        ]}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={dk ? 12 : 13} color={ui.c.muted} />
        <Text style={ui.s.sectionHead}>{title}</Text>
      </Pressable>
      {open ? <View style={{ gap: 2 }}>{children}</View> : null}
    </View>
  );
}

function PropRow({
  ui,
  label,
  children,
  onPress,
}: {
  ui: Ui;
  label: string;
  children: React.ReactNode;
  onPress?: () => void;
}) {
  const dk = ui.density === "dense" ? 2 : ui.density === "compact" ? 1 : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        ui.s.row,
        {
          gap: dk ? 6 : 8,
          minHeight: dk === 2 ? 26 : dk === 1 ? 28 : 32,
          paddingHorizontal: dk ? 5 : 7,
          borderRadius: 6,
        },
        pressed && ui.s.pressed,
      ]}
    >
      <Text style={{ width: dk ? 42 : 48, fontSize: dk ? 12 : 13, color: ui.c.muted }}>{label}</Text>
      <View style={[ui.s.row, { flex: 1, gap: dk ? 4 : 6, minWidth: 0 }]}>{children}</View>
    </Pressable>
  );
}

function DetailLine({ ui, label, value }: { ui: Ui; label: string; value: string }) {
  const dk = ui.density === "dense" ? 2 : ui.density === "compact" ? 1 : 0;
  return (
    <View style={[ui.s.row, { gap: dk ? 6 : 8 }]}>
      <Text style={{ width: dk ? 42 : 48, fontSize: dk ? 11 : 12, color: ui.c.muted }}>{label}</Text>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: dk ? 11 : 12, color: ui.c.fg }}>
        {value}
      </Text>
    </View>
  );
}

function commentAuthor(
  item: Comment | null,
  agents: Agent[],
  members: { id: string; name: string; avatar_url?: string | null }[],
) {
  if (!item) return { name: t("Execution.11"), url: null as string | null };
  const agent = item.author_type === "agent" ? agents.find((entry) => entry.id === item.author_id) : undefined;
  const member = members.find((entry) => entry.id === item.author_id);
  return {
    name: item.author_name || agent?.name || member?.name || (item.author_type === "agent" ? t("AgentDetail.23") : t("Execution.11")),
    url: agent?.avatar_url ?? member?.avatar_url ?? null,
  };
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
        width: 288,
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("IssueDetail.131")}
          onPress={onClose}
          style={({ pressed }) => [pressed && ui.s.pressed]}
        >
          <Icon name="X" size={12} color={ui.c.muted} />
        </Pressable>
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
                { gap: 10, height: 32, paddingHorizontal: 12, paddingVertical: 6 },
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

/** 每个评论模块底部常驻的细回复条，对齐官方「回复...」band。 */
function ReplyBand({
  ui,
  value,
  onChangeText,
  chip,
  busy,
  agents,
  allowMentions = true,
  mentionOpen,
  onMention,
  onCloseMention,
  onPickAgent,
  onSend,
}: {
  ui: Ui;
  value: string;
  onChangeText(text: string): void;
  chip?: React.ReactNode;
  busy?: boolean;
  agents: Agent[];
  allowMentions?: boolean;
  mentionOpen: boolean;
  onMention(): void;
  onCloseMention(): void;
  onPickAgent(agent: Agent): void;
  onSend(): void;
}) {
  const { density } = useWorkbench();
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  return (
    <View
      style={{
        position: "relative",
        backgroundColor: ui.c.dark ? `${ui.c.fill}59` : ui.c.canvas,
      }}
    >
      {chip ? <View style={{ paddingHorizontal: dk ? 8 : 12, paddingTop: dk ? 4 : 8 }}>{chip}</View> : null}
      <View
        style={[
          ui.s.row,
          {
            gap: dk ? 5 : 8,
            paddingHorizontal: dk === 2 ? 8 : dk === 1 ? 10 : 12,
            paddingVertical: dk === 2 ? 3 : dk === 1 ? 5 : 7,
          },
        ]}
      >
        <Icon name="Bot" size={dk ? 12 : 14} color={ui.c.faint} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={t("IssueDetail.134")}
          placeholderTextColor={ui.c.faint}
          multiline
          {...enterToSend(onSend)}
          style={{
            flex: 1,
            minHeight: dk === 2 ? 17 : dk === 1 ? 19 : 21,
            ...(value ? {} : { height: dk === 2 ? 17 : dk === 1 ? 19 : 21 }),
            maxHeight: 120,
            color: ui.c.fg,
            fontSize: dk ? 12.5 : 13,
            lineHeight: dk ? 17 : 19,
            paddingVertical: dk ? 0 : 1,
            textAlignVertical: value ? "top" : "center",
          }}
        />
        {allowMentions ? (
          <IconBtn
            ui={ui}
            icon="AtSign"
            label={t("IssueDetail.135")}
            size={15}
            color={mentionOpen ? ui.c.brand : ui.c.muted}
            onPress={onMention}
          />
        ) : null}
        <IconBtn
          ui={ui}
          icon="Send"
          label={t("IssueDetail.136")}
          size={15}
          color={value.trim() ? ui.c.primary : ui.c.faint}
          busy={busy}
          onPress={onSend}
        />
      </View>
      {allowMentions && mentionOpen ? (
        <MentionPopover ui={ui} agents={agents} onPickAgent={onPickAgent} onClose={onCloseMention} />
      ) : null}
    </View>
  );
}

function CommentComposer({
  ui,
  value,
  onChangeText,
  placeholder,
  busy,
  agents,
  allowMentions = true,
  mentionOpen,
  onMention,
  onCloseMention,
  onPickAgent,
  onSend,
}: {
  ui: Ui;
  value: string;
  onChangeText(text: string): void;
  placeholder: string;
  busy?: boolean;
  agents: Agent[];
  allowMentions?: boolean;
  mentionOpen: boolean;
  onMention(): void;
  onCloseMention(): void;
  onPickAgent(agent: Agent): void;
  onSend(): void;
}) {
  const { density } = useWorkbench();
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  return (
    <View style={{ position: "relative" }}>
      <View
        style={[
          ui.s.row,
          {
            flexWrap: "nowrap",
            gap: dk ? 4 : 6,
            paddingHorizontal: dk === 2 ? 6 : dk === 1 ? 8 : 10,
            paddingVertical: dk === 2 ? 3 : dk === 1 ? 4 : 5,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: ui.c.line,
            backgroundColor: ui.c.card,
            boxShadow: ui.c.shadow,
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={ui.c.faint}
          {...enterToSend(onSend)}
          style={{
            flex: 1,
            minWidth: 0,
            color: ui.c.fg,
            fontSize: dk ? 13 : 14,
            lineHeight: dk ? 18 : 20,
            paddingHorizontal: dk ? 2 : 4,
            paddingVertical: 0,
          }}
        />
        {allowMentions ? (
          <IconBtn ui={ui} icon="AtSign" label={t("IssueDetail.135")} onPress={onMention} color={mentionOpen ? ui.c.brand : ui.c.muted} />
        ) : null}
        <IconBtn
          ui={ui}
          icon="Send"
          label={t("IssueDetail.138")}
          color={value.trim() ? ui.c.primary : ui.c.faint}
          busy={busy}
          onPress={onSend}
        />
      </View>
      {allowMentions && mentionOpen ? (
        <MentionPopover ui={ui} agents={agents} onPickAgent={onPickAgent} onClose={onCloseMention} />
      ) : null}
    </View>
  );
}

function CommentCard({
  ui,
  item,
  agents,
  members,
  runs,
  onOpenRun,
  replyToName,
  busy,
  onReply,
  onResolve,
  runningTask,
  onStopRun,
}: {
  ui: Ui;
  item: Comment;
  agents: Agent[];
  members: { id: string; name: string; avatar_url?: string | null }[];
  runs: TaskRun[];
  replyToName?: string;
  busy?: boolean;
  onReply(): void;
  onResolve(): void;
  runningTask?: TaskRun | null;
  onOpenRun?: (id: string) => void;
  onStopRun?(task: TaskRun): void;
}) {
  const { mcpAuthorAsAgent, hideMcpAvatar, density } = useWorkbench();
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  const indent = dk === 2 ? 24 : dk === 1 ? 26 : 32;
  const author = commentAuthor(item, agents, members);
  const isMcp = item.actor_source === "mcp";
  const showAvatar = !(isMcp && hideMcpAvatar);
  const displayName = isMcp && mcpAuthorAsAgent ? t("PaseoPanel.112") : author.name;
  const resolved = Boolean(item.resolved_at);
  const sourceTask = item.source_task_id ? runs.find((run) => run.id === item.source_task_id) ?? null : null;
  const running = sourceTask?.status === "running";
  const liveTask = runningTask ?? (running ? sourceTask : null);
  return (
    <View
      style={{
        gap: dk === 2 ? 4 : dk === 1 ? 6 : 8,
        padding: dk === 2 ? 10 : dk === 1 ? 12 : 16,
        backgroundColor: resolved ? `${ui.c.success}0f` : "transparent",
      }}
    >
      <View style={[ui.s.row, { gap: dk === 2 ? 6 : dk === 1 ? 8 : 12 }]}>
        {showAvatar ? <Avatar ui={ui} name={author.name} url={author.url} size={dk ? 18 : 20} /> : null}
        <Text
          numberOfLines={1}
          style={{
            fontSize: dk ? 13 : 14,
            fontWeight: "500",
            color: isMcp && mcpAuthorAsAgent ? ui.c.danger : ui.c.fg,
            flexShrink: 1,
          }}
        >
          {displayName}
        </Text>
        {item.author_type === "agent" ? <Tag ui={ui} label={t("AgentDetail.23")} tone="accent" /> : null}
        {isMcp ? <Tag ui={ui} label={t("PaseoPanel.86")} tone="accent" /> : null}
        {replyToName ? (
          <Text numberOfLines={1} style={[ui.s.tiny, { flexShrink: 1 }]}>
            {t("Execution.58")} {replyToName}
          </Text>
        ) : null}
        <Text style={{ fontSize: 13, color: ui.c.muted }}>{relTime(item.created_at)}</Text>
        <View style={ui.s.grow} />
        {resolved ? <Tag ui={ui} label={t("IssueDetail.141")} tone="success" icon="Check" /> : null}
        <IconBtn ui={ui} icon="CornerDownRight" label={t("Execution.58")} onPress={onReply} />
        <IconBtn
          ui={ui}
          icon={resolved ? "CircleX" : "Check"}
          label={resolved ? t("IssueDetail.143") : t("IssueDetail.144")}
          color={resolved ? ui.c.success : ui.c.muted}
          busy={busy}
          onPress={onResolve}
        />
      </View>
      {item.content ? (
        <View style={{ paddingLeft: indent }}>
          <MarkdownWithHtml ui={ui}>{item.content}</MarkdownWithHtml>
        </View>
      ) : liveTask ? null : (
        <Text style={[ui.s.tiny, { paddingLeft: indent, fontStyle: "italic" }]}>{t("IssueDetail.145")}</Text>
      )}
      {liveTask && onOpenRun ? (
        <RunningResponseRow
          ui={ui}
          task={liveTask}
          agent={agents.find((agent) => agent.id === liveTask.agent_id) ?? null}
          onOpenLog={onOpenRun}
          onStop={onStopRun}
        />
      ) : null}
      {sourceTask && !running && onOpenRun ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("IssueDetail.146")}
          onPress={() => onOpenRun(sourceTask.id)}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            ui.s.row,
            { gap: 6, paddingLeft: indent, paddingVertical: 3, borderRadius: 6, alignSelf: "flex-start" },
            hovered && { backgroundColor: ui.c.fillHover },
            pressed && ui.s.pressed,
          ]}
        >
          <Icon name="ScrollText" size={13} color={ui.c.muted} />
          <Text style={{ fontSize: 12, color: ui.c.muted }}>{t("IssueDetail.147")} {fmtDuration(runDurationMs(sourceTask))}</Text>
          <Icon name="ChevronRight" size={12} color={ui.c.faint} />
        </Pressable>
      ) : null}
      {item.resolved_at ? (
        <Text style={[ui.s.tiny, { paddingLeft: indent }]}>{t("IssueDetail.148")} {fmtDateTime(item.resolved_at)}</Text>
      ) : null}
    </View>
  );
}
