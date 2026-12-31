import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Avatar, Btn, Divider, Empty, ErrorNote, Field, IconBtn, LoadingRow, Select, Tag, useUi, type Ui } from "../../ui/bits";
import { AttachmentList, Composer } from "./detail/Composer";
import { CustomProperties } from "./detail/CustomProperties";
import { QuestionCard } from "./detail/QuestionCard";
import { Receipts } from "./detail/RunActions";
import { QuickActions, Relations } from "./detail/Relations";
import {
  activeStatus, canManageIssues, commentNotice, commentSource, isIssueComment, issuePatch, memberIdentity, parseQuestion, questionState, runStatusLabel, validId,
  type Attachment, type DetailComment, type DetailIssue, type IssueEdits,
} from "./detail/detail";
import { draftKey, quoteText, readDraft, updateDraft } from "./detail/drafts";
import { useIssueLinkPress } from "./detail/useIssueLinkPress";
import { useAction } from "../projects/useAction";
import { propertySchema, type Property } from "./views/issues";
import { markSeen } from "./views/board";
import { cacheFor } from "../../data/cache";
import { MarkdownWithHtml } from "../../ui/MarkdownWithHtml";
import { useKeyboardInset } from "../../platform/use-keyboard-inset";
import { asList, asRecord, usePagedQuery, useQuery } from "../../data/api";
import { refreshInboxBadge } from "../../data/badge";
import { useWorkbench } from "../../app/context";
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
} from "../../data/model";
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
} from "./Execution";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;

type DetailProps = {
  issueId: string;
  embedded?: boolean;
  focusComment?: string;
  startOnRun?: boolean;
  onSettled?(id: string): void;
  onClose?: () => void;
  onExpand?: () => void;
};

export function IssueDetailPage(props: DetailProps) {
  const { scopeKey } = useWorkbench();
  const issueId = validId(props.issueId) ? props.issueId : "";
  return <ScopedDetail key={JSON.stringify([scopeKey, issueId])} {...props} issueId={issueId} />;
}

function ScopedDetail({ issueId, embedded = false, onClose, onExpand, focusComment, startOnRun, onSettled }: DetailProps) {
  const ctx = useWorkbench();
  const { theme, narrow, api, statuses, workspaceId, navigate, toast, scopeKey } = ctx;
  const openIssueLink = useIssueLinkPress();
  const [boxWidth, setBoxWidth] = useState(0);
  const box = boxWidth > 0 ? boxWidth : embedded ? ctx.width * 0.49 : ctx.width;
  const compact = ctx.compact || (box > 0 && box < 620);
  const back = onClose ?? (() => navigate("issues"));
  const ui = useUi(theme, compact);
  const key = scopeKey;
  const dock = box >= 420;
  const sideWidth = box >= 960 ? 288 : box >= 700 ? 248 : box >= 520 ? 224 : 196;
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(Boolean(startOnRun));
  const sideToggleRef = useRef<ComponentRef<typeof View>>(null);
  const [removeLabel, setRemoveLabel] = useState<Label | null>(null);
  const issueAction = useAction(ui);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [edits, setEdits] = useState<IssueEdits | null>(null);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [childOpen, setChildOpen] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<ScrollView | null>(null);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardInset = useKeyboardInset(rootRef);
  const metrics = useRef({ y: 0, viewH: 0, contentH: 0 });
  const [scrollState, setScrollState] = useState({ canScroll: false, atBottom: true });
  const [seenCount, setSeenCount] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const closeDrawer = () => {
    setDrawerOpen(false);
    const node = sideToggleRef.current as unknown as { focus?: () => void } | null;
    node?.focus?.();
  };
  useEffect(() => {
    if (dock || !drawerOpen) return;
    type Doc = {
      addEventListener(type: string, fn: (event: { key?: string }) => void): void;
      removeEventListener(type: string, fn: (event: { key?: string }) => void): void;
    };
    const doc = (globalThis as { document?: Doc }).document;
    if (!doc) return;
    const onKey = (event: { key?: string }) => {
      if (event.key === "Escape") closeDrawer();
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [dock, drawerOpen]);

  const issueQuery = useQuery(api, issueId ? `/api/issues/${issueId}` : null, {}, key);
  const detail = issueQuery.data as DetailIssue | null;
  const issue = validId(detail?.id) && detail.id === issueId && (!detail.workspace_id || detail.workspace_id === workspaceId) ? detail : null;
  const propertyDefinitionsQuery = useQuery(api, issueId ? "/api/properties" : null, {
    query: { include_usage: false },
    select: data => asList(data, "properties").flatMap(raw => {
      const property = propertySchema.safeParse(raw).data;
      return property && !property.archived && !property.archived_at ? [property] : [];
    }),
  }, key);
  const parentQuery = useQuery(api, issue?.parent_issue_id ? `/api/issues/${issue.parent_issue_id}` : null, {}, `${key}:parent`);
  const parent = parentQuery.data && typeof parentQuery.data === "object" ? (parentQuery.data as Issue) : null;
  const childrenQuery = useQuery(
    api,
    issueId ? `/api/issues/${issueId}/children` : null,
    { query: { limit: 50 }, select: (data) => asList<Issue>(data, "issues", "children") },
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
  const agentsQuery = useQuery(api, "/api/agents", { query: { limit: 50 }, select: (data) => asList<Agent>(data, "agents") }, key);
  const membersQuery = usePagedQuery<Record<string, unknown>>(
    api, workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { pageSize: 100, autoExhaust: true }, key, "members",
  );
  const members = useMemo(() => membersQuery.items.map(memberIdentity).filter((member) => member.id), [membersQuery.items]);
  const role = members.find((member) => member.id === ctx.user?.id)?.role;
  const canManage = canManageIssues(role);
  const agents = agentsQuery.data ?? [];
  const pinnedQuery = useQuery(api, issueId ? `/api/issues/${issueId}/pinned-comments` : null, {
    select: (data) => asList<DetailComment>(data, "comments"),
  }, key);
  const filesQuery = useQuery(api, issueId ? `/api/issues/${issueId}/attachments` : null, {
    select: (data) => asList<Attachment>(data, "attachments"),
  }, key);
  const activeTaskQuery = useQuery(api, issueId ? `/api/issues/${issueId}/active-task` : null, {
    pollMs: ctx.live ? 30000 : 8000,
    select: (data) => {
      const raw = asRecord(data);
      const task = asRecord(raw.task ?? data);
      return task.id && task.status ? [task as unknown as ActiveTask] : asList<ActiveTask>(data, "tasks");
    },
  }, key);
  const insights = useIssueInsights(issueId, !ctx.loading);
  const viewed = useRef(false);
  useEffect(() => {
    if (!issue || insights.commentTotal === null || (viewed.current && !scrollState.atBottom)) return;
    viewed.current = true;
    if (markSeen(scopeKey, issue.id, insights.commentTotal)) cacheFor(api).invalidate(["board-seen"]);
  }, [api, scopeKey, issue, insights.commentTotal, scrollState.atBottom]);
  const comments = insights.comments.filter((item) => isIssueComment(item, issue?.id));
  const commentById = new Map(comments.map((item) => [item.id, item]));
  const focus = focusComment ? commentById.get(focusComment) : undefined;
  const waiting = focus && questionState(focus) === "open" && parseQuestion(focus);
  useEffect(() => {
    if (focus && (focus.deleted_at || questionState(focus) !== "open")) onSettled?.(focus.id);
  }, [focus, onSettled]);

  const runs = useMemo(() => {
    const byId = new Map(insights.runs.map((run) => [run.id, run]));
    for (const task of activeTaskQuery.data ?? []) {
      const previous = byId.get(task.id);
      if (!previous || activeStatus(previous.status)) byId.set(task.id, { ...previous, ...task });
    }
    return Array.from(byId.values()).filter((task) => validId(task.id) && (!task.issue_id || task.issue_id === issue?.id));
  }, [insights.runs, activeTaskQuery.data, issue?.id]);
  const activeTasks = runs.filter((task) => activeStatus(task.status));
  const activeTask = activeTasks.find((task) => task.status === "running") ?? activeTasks[0];
  const agentOf = (task: ActiveTask) => agents.find((agent) => agent.id === task.agent_id) ?? null;
  const activeAgent = activeTask && agentOf(activeTask);
  const [stopTask, setStopTask] = useState<TaskRun | null>(null);
  const [stopBusy, setStopBusy] = useState(false);
  const triggerOf = (task: ActiveTask) => task.trigger_comment_id ??
    (task.attribution?.evidence?.kind === "comment" ? task.attribution.evidence.ref_id : null);
  const [runsOpen, setRunsOpen] = useState(false);
  const [runLogId, setRunLogId] = useState<string | null>(null);
  const [openActivity, setOpenActivity] = useState<Record<string, boolean>>({});

  const confirmStop = async () => {
    if (!stopTask || stopBusy || !canManage) return;
    setStopBusy(true);
    const result = await api({ method: "POST", path: `/api/tasks/${stopTask.id}/cancel` });
    setStopBusy(false);
    if (result.ok) {
      toast.show(t("IssueDetail.1"), { variant: "success" });
      setStopTask(null);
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

  const commentCount = comments.length;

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
    const { y, viewH, contentH } = metrics.current;
    const nextViewH = event.nativeEvent.layout.height;
    metrics.current.viewH = nextViewH;
    applyMetrics();
    if (viewH > nextViewH && y + viewH >= contentH - 24) {
      scrollRef.current?.scrollToEnd({ animated: false });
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

  const changeProperty = (body: Record<string, unknown>, success: string) => {
    if (!issue || !canManage || busy) return;
    issueAction.run({
      request: { method: "PUT", path: `/api/issues/${issue.id}`, body },
      success,
    });
  };

  const patch = issue && edits ? issuePatch(issue, edits) : {};
  const saveEdit = async () => {
    if (!issue || !canManage || busy || !Object.keys(patch).length) return;
    if (patch.title === "") {
      toast.error(t("IssueDetail.10"));
      return;
    }
    setBusy(true);
    const result = await api({ method: "PUT", path: `/api/issues/${issue.id}`, body: patch });
    setBusy(false);
    if (!result.ok) return toast.error(result.error ?? t("AgentDetail.42"));
    setEdits(null);
    toast.show(t("IssueDetail.11"), { variant: "success" });
  };

  const togglePin = (item: DetailComment) => {
    if (!issue || !canManage || item.deleted_at || !isIssueComment(item, issue.id)) return;
    issueAction.run({
      request: { method: item.pinned_at ? "DELETE" : "POST", path: `/api/comments/${item.id}/pin` },
      confirm: {
        label: t(item.pinned_at ? "Detail.unpin" : "Detail.pin"),
        message: t(item.pinned_at ? "Detail.confirmUnpin" : "Detail.confirmPin", { a: issue.identifier || issue.id, b: item.id }),
      },
      success: t(item.pinned_at ? "Detail.unpinned" : "Detail.pinned"),
    });
  };

  const toggleResolve = (item: DetailComment) => {
    if (!issue || !canManage || item.deleted_at || !isIssueComment(item, issue.id)) return;
    const resolved = Boolean(item.resolved_at);
    const label = t(resolved ? "IssueDetail.143" : "IssueDetail.144");
    issueAction.run({
      request: { method: resolved ? "DELETE" : "POST", path: `/api/comments/${item.id}/resolve` },
      confirm: { label, message: t("Detail.confirmResolve", { a: issue.identifier || issue.id, b: item.id, c: label }) },
      success: t(resolved ? "IssueDetail.15" : "IssueDetail.16"),
    });
  };

  const addChild = async () => {
    if (!issue || !childTitle.trim() || !canManage || busy) return;
    setBusy(true);
    const body: Record<string, unknown> = { title: childTitle.trim(), parent_issue_id: issue.id };
    if (issue.project_id) body.project_id = issue.project_id;
    const result = await api({ method: "POST", path: "/api/issues", body });
    setBusy(false);
    if (result.ok) {
      setChildTitle("");
      setChildOpen(false);
      childrenQuery.refresh();

      toast.show(t("IssueDetail.18"), { variant: "success" });
    } else toast.error(result.error ?? t("IssueDetail.19"));
  };

  const attachLabel = async (label: Label) => {
    if (!issue || !canManage || busy) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/issues/${issue.id}/labels`, body: { label_id: label.id } });
    setBusy(false);
    if (result.ok) {
      toast.show(t("IssueDetail.20", { a: label.name }), { variant: "success" });
      setLabelsOpen(false);
      issueLabelsQuery.refresh();

    } else toast.error(result.error ?? t("IssueDetail.21"));
  };

  const detachLabel = async (label: Label) => {
    if (!issue || !canManage || busy) return;
    setBusy(true);
    const result = await api({ method: "DELETE", path: `/api/issues/${issue.id}/labels/${label.id}` });
    setBusy(false);
    if (result.ok) {
      setRemoveLabel(null);
      toast.show(t("IssueDetail.22", { a: label.name }), { variant: "success" });
      issueLabelsQuery.refresh();

    } else toast.error(result.error ?? t("IssueDetail.23"));
  };

  const rerun = () => {
    if (!issue || !canManage || busy) return;
    issueAction.run({
      request: { method: "POST", path: `/api/issues/${issue.id}/rerun` },
      confirm: { label: t("IssueDetail.92"), message: t("Detail.confirmRerun", { a: issue.identifier || issue.id }) },
      success: t("IssueDetail.24"),
    });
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
    if (!issue || !canManage || busy) return;
    setBusy(true);
    const result = await api({ method: "DELETE", path: `/api/issues/${issue.id}` });
    if (!mounted.current) return;
    setBusy(false);
    setConfirmDelete(false);
    if (result.ok) {
      toast.show(t("IssueDetail.27"), { variant: "success" });

      onClose?.();
      navigate("issues");
    } else toast.error(result.error ?? t("Automation.15"));
  };

  if (!issueId) {
    return <Empty ui={ui} icon="AlertCircle" title={t("IssueDetail.29")} action={<Btn ui={ui} label={t("IssueDetail.30")} onPress={back} />} />;
  }

  if (issueQuery.loading && !issue) return (
    <View style={[ui.s.row, { gap: 6, padding: 10 }]}>
      <IconBtn ui={ui} icon="ArrowLeft" label={t("IssueDetail.89")} onPress={back} />
      <LoadingRow ui={ui} label={t("IssueDetail.31")} />
    </View>
  );
  if (issueQuery.error && !issue) {
    return (
      <View style={{ padding: 16 }}>
        <ErrorNote ui={ui} message={issueQuery.error} onRetry={issueQuery.refresh} />
        <View style={{ marginTop: 10 }}>
          <Btn ui={ui} label={t("IssueDetail.32")} icon="ArrowLeft" onPress={back} />
        </View>
      </View>
    );
  }
  if (!issue?.id) return <Empty ui={ui} icon="AlertCircle" title={t("IssueDetail.29")} action={<Btn ui={ui} label={t("IssueDetail.30")} onPress={back} />} />;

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
  const propertyDefinitions: Property[] = propertyDefinitionsQuery.data ?? [];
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
  const openReply = (rootId: string, item: DetailComment, quote = false) => {
    if (quote && commentNotice(item)) return;
    const slot = draftKey(scopeKey, issue.id, rootId);
    const draft = readDraft(slot);
    updateDraft(slot, { replyId: item.id, text: quote ? quoteText(item.content) + draft.text : draft.text });
    setCollapsed((prev) => ({ ...prev, [rootId]: false }));
  };
  const pins = (pinnedQuery.data ?? comments).filter((item) => isIssueComment(item, issue.id) && item.pinned_at && !item.deleted_at);
  const commentProps = (item: DetailComment, rootId: string) => ({
    ui, item, agents, members, role, runs, canManage, issueId: issue.id,
    busy: issueAction.busy,
    pinBusy: issueAction.busy,
    onOpenRun: setRunLogId,
    onStopRun: canManage ? setStopTask : undefined,
    onPin: () => togglePin(item),
    onReply: (quote = false) => openReply(rootId, item, quote),
    onResolve: () => void toggleResolve(item),
    onRefresh: insights.refresh,
    focused: waiting && focus?.id === item.id ? true : false,
    runningTask: activeTasks.find((task) => triggerOf(task) === item.id) ?? null,
  });
  const composerProps = {
    ui, issueId: issue.id, comments: commentById, agents: canManage ? agents : [],
    author: (item: Comment) => commentAuthor(item, agents, members).name,
  };

  const pad = compact ? (dock ? 12 : 16) : narrow ? 20 : 28;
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
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 7,
          minHeight: compact ? 44 : 34,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: hasNew ? `${ui.c.brand}66` : ui.c.border,
          backgroundColor: hasNew ? `${ui.c.brand}1f` : ui.c.card,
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
      <View style={{ gap: 8 }}>
        <Text style={{ color: ui.c.fg, fontSize: compact ? 20 : 24, fontWeight: "600", lineHeight: compact ? 28 : 32 }}>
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

      {focus && waiting ? (
        <View style={{ gap: 8 }}>
          <Text style={ui.s.label}>{t("Desk.question")} · {commentAuthor(focus, agents, members).name}</Text>
          <CommentNotice ui={ui} item={focus} />
          <QuestionCard ui={ui} issueId={issue.id} item={focus} question={waiting} canManage={canManage}
            agent={agents.find(agent => agent.id === focus.author_id)} onRefresh={insights.refresh} />
        </View>
      ) : focusComment && !insights.loading && !focus ? <Text style={ui.s.muted}>{t("Detail.questionMissing")}</Text> : null}

      {pins.length ? (
        <PanelSection ui={ui} title={t("Detail.pins", { a: pins.length })}>
          {pins.map((pin) => (
            <View key={pin.id} style={[ui.s.panel, { padding: 10, gap: 4 }]}>
              <View style={[ui.s.row, { gap: 6 }]}>
                <Icon name="Pin" color={ui.c.brand} size={14} />
                <Text style={[ui.s.label, { flex: 1 }]}>{commentAuthor(pin, agents, members).name}</Text>
                <CommentSource ui={ui} item={pin} />
                {canManage ? <IconBtn ui={ui} icon="PinOff" label={t("Detail.unpin")} busy={issueAction.busy} onPress={() => togglePin(pin)} /> : null}
              </View>
              <Text selectable style={ui.s.body} numberOfLines={commentById.has(pin.id) ? 3 : undefined}>{displayMentions(pin.content || "")}</Text>
              <CommentNotice ui={ui} item={pin} />
              {!commentById.has(pin.id) ? <AttachmentList ui={ui} files={pin.attachments} /> : null}
            </View>
          ))}
        </PanelSection>
      ) : null}
      {issue.description ? (
        <MarkdownWithHtml ui={ui} onLinkPress={openIssueLink}>{issue.description}</MarkdownWithHtml>
      ) : (
        <Text style={[ui.s.muted, { fontStyle: "italic" }]}>{t("IssueDetail.46")}</Text>
      )}

      {filesQuery.data?.length ? (
        <PanelSection ui={ui} title={t("Detail.files", { a: filesQuery.data.length })}>
          <AttachmentList ui={ui} files={filesQuery.data} />
        </PanelSection>
      ) : null}
      {filesQuery.error && filesQuery.status !== 404 ? <ErrorNote ui={ui} message={filesQuery.error} onRetry={filesQuery.refresh} /> : null}
      <View style={{ gap: 8 }}>
        <View style={[ui.s.row, { gap: 8 }]}>
          <Text style={{ flex: 1, fontSize: 14, fontWeight: "500", color: ui.c.fg }}>
            {t("IssueDetail.47")}{children.length > 0 ? ` · ${children.length}` : ""}
          </Text>
          {canManage ? <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("IssueDetail.48")}
            onPress={() => setChildOpen((value) => !value)}
            hitSlop={4}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              ui.s.row,
              { gap: 4, minHeight: compact ? 44 : 32, paddingHorizontal: 6, borderRadius: 6 },
              hovered && { backgroundColor: ui.c.fillHover },
              pressed && ui.s.pressed,
            ]}
          >
            <Icon name="Plus" size={13} color={ui.c.muted} />
            <Text style={ui.s.tiny}>{t("IssueDetail.48")}</Text>
          </Pressable> : null}
        </View>

        {childOpen && canManage ? (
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
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  ui.s.row,
                  { gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: compact ? 44 : 38 },
                  hovered && ui.s.hoverSurface,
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
                    style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                      ui.s.row,
                      { gap: 10, paddingHorizontal: 12, paddingVertical: 8, minHeight: compact ? 44 : 38 },
                      hovered && ui.s.hoverSurface,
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

      <Relations ui={ui} issue={issue} canManage={canManage} />
      {canManage ? <QuickActions ui={ui} issueId={issue.id} /> : null}
      <View style={{ gap: 10 }}>
        <Text style={{ fontSize: 14, fontWeight: "500", color: ui.c.fg }}>
          {t("IssueDetail.55")}{comments.length > 0 ? ` · ${comments.length}` : ""}
        </Text>
        {insights.error ? <ErrorNote ui={ui} message={insights.error} onRetry={insights.refresh} /> : null}
        {insights.loading && comments.length === 0 ? (
          <View style={ui.s.panel}>
            <LoadingRow ui={ui} />
          </View>
        ) : comments.length === 0 ? (
          <View style={ui.s.panel}>
            <Text style={[ui.s.tiny, { padding: 16 }]}>{t("IssueDetail.56")}</Text>
            {activeTasks.map((task) => (
              <RunningResponseRow key={task.id} ui={ui} task={task} role={role} agent={agentOf(task)} onOpenLog={setRunLogId} onStop={canManage ? setStopTask : undefined} />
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
              const folded = collapsed[root.id] === true && !hasRunning &&
                !replies.some((reply) => reply.question && questionState(reply) === "open");
              const activities = activityMap.get(root.id) ?? [];
              const actOpen = openActivity[root.id] === true;
              return (
                <View key={root.id}>
                  <View style={ui.s.panel}>
                    <CommentCard {...commentProps(root, root.id)} />
                    {folded
                      ? null
                      : replies.map((reply) => (
                          <View key={reply.id}>
                            <Divider ui={ui} color={half} />
                            <CommentCard
                              {...commentProps(reply, root.id)}
                              replyToName={commentAuthor(commentById.get(reply.parent_id ?? "") ?? null, agents, members).name}
                            />
                          </View>
                        ))}
                    <Divider ui={ui} color={half} />
                    <Composer {...composerProps} rootId={root.id} />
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
                            { gap: 5, paddingHorizontal: 16, paddingVertical: 7, minHeight: compact ? 44 : 32 },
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
                      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                        ui.s.row,
                        { gap: 5, paddingHorizontal: 6, paddingVertical: 7, minHeight: compact ? 44 : 32, borderRadius: 6 },
                        hovered && ui.s.hoverSurface,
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
                  <RunningResponseRow ui={ui} task={task} role={role} agent={agentOf(task)} onOpenLog={setRunLogId} onStop={canManage ? setStopTask : undefined} />
                </View>
              ))}
          </View>
        )}
      </View>
    </>
  );

  const execution = (
    <PanelSection ui={ui} title={t("IssueDetail.83", { a: runs.length })}>
      {insights.loading ? <LoadingRow ui={ui} /> : null}
      {insights.error ? <ErrorNote ui={ui} message={insights.error} onRetry={insights.refresh} /> : null}
      {activeTaskQuery.error ? <ErrorNote ui={ui} message={activeTaskQuery.error} onRetry={activeTaskQuery.refresh} /> : null}
      <ExecutionLogSection
        ui={ui}
        runs={runs}
        usage={insights.usage}
        agents={agents}
        onOpenRuns={() => setRunsOpen(true)}
        onOpenRun={setRunLogId}
      />
    </PanelSection>
  );

  const panel = (
    <>
      <PanelSection ui={ui} title={t("IssueDetail.64")}>
        {membersQuery.error ? <ErrorNote ui={ui} message={membersQuery.error} onRetry={membersQuery.refresh} /> : null}
        {role === "guest" ? <Text style={ui.s.tiny}>{t("Detail.guest")}</Text> : null}
        <PropField ui={ui} label={t("IssueDetail.65")}>
          <Select
            ui={ui}
            inline
            value={issue.status}
            disabled={busy || !canManage}
            onChange={next => {
              const status = statuses.find(entry => entry.key === next);
              if (status) changeProperty({ status: next }, t("IssueDetail.96"));
            }}
            options={statuses.map((entry) => ({ value: entry.key, label: statusLabel(entry), color: entry.color }))}
          />
        </PropField>
        <PropField ui={ui} label={t("IssueDetail.66")}>
          <Select
            ui={ui}
            inline
            value={issue.priority ?? "none"}
            disabled={busy || !canManage}
            searchable={false}
            onChange={(next) => changeProperty({ priority: next }, t("IssueDetail.97"))}
            options={PRIORITIES.map((value) => ({ value, label: priorityMeta(value).label, icon: priorityMeta(value).icon }))}
          />
        </PropField>
        <PropField ui={ui} label={t("IssueDetail.68")}>
          <Select
            ui={ui}
            inline
            value={issue.assignee_id ? `${issue.assignee_type}:${issue.assignee_id}` : ""}
            disabled={busy || !canManage}
            placeholder={t("IssueDetail.69")}
            onChange={(next) => {
              if (!next) {
                changeProperty({ assignee_type: null, assignee_id: null }, t("IssueDetail.99"));
                return;
              }
              const [kind, id] = next.split(":");
              const name = kind === "agent" ? agents.find((agent) => agent.id === id)?.name : members.find((member) => member.id === id)?.name;
              if (name) changeProperty({ assignee_type: kind, assignee_id: id }, t("IssueDetail.102", { a: name }));
            }}
            options={[
              { value: "", label: t("IssueDetail.100"), icon: "UserMinus" },
              ...agents.map((agent) => ({ value: `agent:${agent.id}`, label: agent.name, icon: "Bot" })),
              ...members.filter((member) => member.role !== "guest").map((member) => ({ value: `member:${member.id}`, label: member.name, icon: "User" })),
            ]}
          />
        </PropField>
        <PropField ui={ui} label={t("Nav.3")}>
          <Select
            ui={ui}
            inline
            value={issue.project_id ?? ""}
            disabled={busy || !canManage}
            placeholder={t("IssueDetail.71")}
            onChange={(next) => changeProperty({ project_id: next || null }, t("IssueDetail.11"))}
            options={[{ value: "", label: t("IssueDetail.71"), icon: "FolderKanban" }, ...(projectsQuery.data ?? []).map((p) => ({ value: p.id, label: p.title, icon: "FolderKanban" }))]}
          />
        </PropField>
        <PropRow ui={ui} label={t("Nav.7")} onPress={canManage ? () => navigate("workflows") : undefined}>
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
                  disabled={!canManage}
                  onPress={() => setRemoveLabel(label)}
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
                  {canManage ? <Icon name="X" size={10} color={ink} /> : null}
                </Pressable>
              );
            })}
            {canManage ? <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("IssueDetail.77")}
              onPress={() => setLabelsOpen(true)}
              style={({ pressed }) => [ui.s.iconBtn, pressed && ui.s.pressed]}
            >
              <Icon name="Plus" size={14} color={ui.c.muted} />
            </Pressable> : null}
          </View>
        </PropRow>
      </PanelSection>

      {propertyDefinitions.length > 0 ? (
        <PanelSection ui={ui} title={t("Fields.properties")}>
          <CustomProperties
            ui={ui}
            issueId={issue.id}
            properties={propertyDefinitions}
            values={issue.properties ?? {}}
            members={members}
            canManage={canManage && !busy}
            onChanged={issueQuery.refresh}
          />
        </PanelSection>
      ) : null}

      {execution}

      <PanelSection ui={ui} title={t("IssueDetail.78")}>
        <View style={{ paddingHorizontal: 7, gap: 6 }}>
          <DetailLine ui={ui} label={t("IssueDetail.79")} value={issue.identifier} />
          <DetailLine ui={ui} label={t("IssueDetail.80")} value={fmtDateTime(issue.created_at)} />
          <DetailLine ui={ui} label={t("AgentDetail.32")} value={fmtDateTime(issue.updated_at)} />
          {assignee ? <DetailLine ui={ui} label={t("IssueDetail.82")} value={assignee.kind} /> : null}
        </View>
      </PanelSection>

      <PanelSection ui={ui} title={t("IssueDetail.84")} defaultOpen={false}>
        <View style={{ gap: 6, paddingHorizontal: 7 }}>
          <Btn ui={ui} label={t("IssueDetail.85")} icon="CheckCheck" onPress={() => void quick("read", t("Inbox.28"))} />
          {canManage ? <Btn ui={ui} label={t("IssueDetail.87")} icon="RotateCw" busy={busy} onPress={() => void rerun()} /> : null}
          {canManage ? <Btn ui={ui} label={t("IssueDetail.88")} icon="Plug" onPress={() => navigate("settings", { tab: "api" })} /> : null}
        </View>
      </PanelSection>
    </>
  );

  return (
    <View
      ref={rootRef}
      onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}
      style={[{ flex: 1, minHeight: 0, position: "relative" }, keyboardInset > 0 ? { marginBottom: keyboardInset } : null]}
    >
      <View
        style={[
          ui.s.row,
          {
            gap: 6,
            paddingHorizontal: compact ? 10 : 16,
            height: 48,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: ui.c.line,
            backgroundColor: ui.c.canvas,
          },
        ]}
      >
        <IconBtn ui={ui} icon="ArrowLeft" label={t("IssueDetail.89")} onPress={back} />
        {!compact ? (
          <>
            <Text numberOfLines={1} style={{ fontSize: 14, color: ui.c.muted, flexShrink: 1 }}>
              {project?.title ?? t("AgentDetail.3")}
            </Text>
            <Icon name="ChevronRight" size={12} color={ui.c.faint} />
          </>
        ) : null}
        <Text numberOfLines={1} style={{ fontSize: 12, color: ui.c.fg }}>{issue.identifier}</Text>
        {activeAgent && !compact ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("Execution.4", { a: activeAgent.name })} onPress={() => setRunLogId(activeTask.id)}>
            {activeTask.status === "running" && (activeTask.attempt ?? 1) <= 1 ? <RunningChip ui={ui} agent={activeAgent} compact={narrow} /> :
              <Tag ui={ui} tone="muted" label={runStatusLabel(t, activeTask)} icon="Clock" />}
          </Pressable>
        ) : null}
        <View style={ui.s.grow} />
        <IconBtn
          ui={ui}
          focusRef={sideToggleRef}
          icon={dock ? (sideCollapsed ? "PanelRightOpen" : "PanelRightClose") : drawerOpen ? "PanelRightClose" : "PanelRightOpen"}
          label={t("Detail.toggleSidebar")}
          onPress={() => {
            if (dock) setSideCollapsed((value) => !value);
            else setDrawerOpen((value) => !value);
          }}
        />
        {onExpand ? <IconBtn ui={ui} icon={embedded ? "Maximize2" : "Minimize2"} label={embedded ? t("Detail.expand") : t("Detail.collapse")} onPress={onExpand} /> : null}
        {canManage ? (
          <>
            <IconBtn ui={ui} icon="Pencil" label={t("IssueDetail.91")} onPress={() => setEdits({})} />
            <IconBtn ui={ui} icon="Trash2" label={t("IssueDetail.93")} color={ui.c.danger} onPress={() => setConfirmDelete(true)} />
          </>
        ) : null}
      </View>

      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <View style={{ flex: 1, minHeight: 0 }}>
            <ScrollView
              ref={scrollRef}
              onScroll={onScroll}
              onContentSizeChange={onContentSizeChange}
              onLayout={onScrollLayout}
              scrollEventThrottle={16}
              style={{ flex: 1, minHeight: 0 }}
              contentContainerStyle={{ padding: pad, paddingBottom: 24, gap: 20 }}
            >
              <View style={{ width: "100%", maxWidth: 896, alignSelf: "center", gap: compact ? 20 : 24 }}>{content}</View>
            </ScrollView>
          </View>
          {jumpButton ? (
            <View style={[ui.s.row, { justifyContent: "flex-end", paddingHorizontal: pad, paddingTop: 4 }]}>
              {jumpButton}
            </View>
          ) : null}
          <View style={{ paddingHorizontal: pad, paddingTop: 8, paddingBottom: compact ? 10 : 16,
            borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: ui.c.line, backgroundColor: ui.c.canvas }}>
            <View style={{ width: "100%", maxWidth: 896, alignSelf: "center" }}>
              <Composer {...composerProps} />
            </View>
          </View>
        </View>
        {dock && !sideCollapsed ? (
          <ScrollView
            style={{ width: sideWidth, flexGrow: 0, flexShrink: 0, borderLeftWidth: 1, borderLeftColor: ui.c.line, backgroundColor: ui.c.surface1 }}
            contentContainerStyle={{ padding: 14, paddingBottom: 28, gap: 14 }}
          >
            {panel}
          </ScrollView>
        ) : null}
      </View>

      {!dock && drawerOpen ? (
        <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 40, flexDirection: "row" }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Detail.sidebar")} onPress={closeDrawer}
            style={{ flex: 1, backgroundColor: ui.c.scrim }} />
          <View style={{ width: "82%", maxWidth: 360, minWidth: 280, backgroundColor: ui.c.canvas, borderLeftWidth: 1, borderColor: ui.c.border }}>
            <View style={[ui.s.row, { height: 48, gap: 6, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.c.line }]}>
              <Text numberOfLines={1} style={[ui.s.grow, { fontSize: 14, fontWeight: "600", color: ui.c.fg }]}>{t("Detail.sidebar")}</Text>
              <IconBtn ui={ui} icon="X" label={t("AgentDetail.40")} onPress={closeDrawer} />
            </View>
            <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 14, paddingBottom: 28, gap: 14 }}>
              {panel}
            </ScrollView>
          </View>
        </View>
      ) : null}

      <Modal title={t("AgentDetail.88", { a: removeLabel?.name ?? "" })} open={Boolean(removeLabel)} onOpenChange={(open) => { if (!open) setRemoveLabel(null); }}>
        <Modal.Content>
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end" }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setRemoveLabel(null)} />
            <Btn ui={ui} label={t("Detail.remove")} tone="danger" busy={busy} onPress={() => { if (removeLabel) void detachLabel(removeLabel); }} />
          </View>
        </Modal.Content>
      </Modal>
      <Modal
        title={t("IssueDetail.77")}
        icon={<Icon name="Tags" size={16} color={ui.c.muted} />}
        open={labelsOpen}
        onOpenChange={setLabelsOpen}
      >
        <Modal.Content>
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
        </Modal.Content>
      </Modal>

      {canManage ? issueAction.dialog : null}
      <Modal
        title={t("IssueDetail.91")}
        icon={<Icon name="Pencil" size={16} color={ui.c.muted} />}
        open={edits !== null}
        onOpenChange={(open) => { if (!open) setEdits(null); }}
      >
        <Modal.Content>
          <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
            {issue.title_redacted ? <Text style={ui.s.muted}>{t("Detail.fieldRedacted", { a: t("IssueDetail.110") })}</Text> :
              <Field ui={ui} label={t("IssueDetail.110")} value={edits?.title ?? issue.title ?? ""}
                onChangeText={(title) => setEdits((prev) => ({ ...prev, title }))} placeholder={t("IssueDetail.111")} />}
            {issue.description_redacted ? <Text style={ui.s.muted}>{t("Detail.fieldRedacted", { a: t("AgentDetail.97") })}</Text> :
              <Field ui={ui} label={t("AgentDetail.97")} value={edits?.description ?? issue.description ?? ""}
                onChangeText={(description) => setEdits((prev) => ({ ...prev, description }))} multiline placeholder={t("IssueDetail.113")} />}
          </ScrollView>
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, marginTop: 12 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setEdits(null)} />
            <Btn ui={ui} label={t("AgentDetail.72")} tone="primary" disabled={!canManage || busy || !Object.keys(patch).length} onPress={() => void saveEdit()} />
          </View>
        </Modal.Content>
      </Modal>

      <Modal
        title={t("IssueDetail.93")}
        icon={<Icon name="TriangleAlert" size={16} color={ui.c.danger} />}
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>{t("IssueDetail.117")} {issue.identifier}{t("IssueDetail.118")}</Text>
            {children.length > 0 ? <Text style={ui.s.muted}>{t("IssueDetail.152", { a: children.length })}</Text> : null}
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setConfirmDelete(false)} />
              <Btn ui={ui} label={t("SquadDetail.21")} tone="danger" busy={busy} onPress={() => void removeIssue()} />
            </View>
          </View>
        </Modal.Content>
      </Modal>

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
      {runLogRun ? <RunLogModal
        key={runLogRun.id}
        ui={ui}
        run={runLogRun}
        issueId={issue.id}
        role={role}
        onStop={canManage ? setStopTask : undefined}
        onRefresh={insights.refresh}
        agents={agents}
        comments={comments}
        onClose={() => setRunLogId(null)}
      /> : null}
      <Modal
        title={t("Execution.6")}
        icon={<Icon name="Square" size={16} color={ui.c.danger} />}
        open={Boolean(stopTask)}
        onOpenChange={(next) => {
          if (!next) setStopTask(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>
              {t("IssueDetail.122")} {stopTask ? (agents.find((agent) => agent.id === stopTask.agent_id)?.name ?? t("AgentDetail.23")) : ""} {t("IssueDetail.124")}
            </Text>
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setStopTask(null)} />
              <Btn ui={ui} label={t("Execution.6")} tone="danger" busy={stopBusy} onPress={() => void confirmStop()} />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

function PanelSection({ ui, title, children, defaultOpen = true }: { ui: Ui; title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={{ gap: 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [
          ui.s.row,
          { gap: 4, height: 28, paddingHorizontal: 7, borderRadius: 6 },
          pressed && ui.s.pressed,
        ]}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={13} color={ui.c.muted} />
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        ui.s.row,
        { gap: 8, minHeight: 32, paddingHorizontal: 7, borderRadius: 6 },
        pressed && ui.s.pressed,
      ]}
    >
      <Text style={{ width: 48, fontSize: 13, color: ui.c.muted }}>{label}</Text>
      <View style={[ui.s.row, { flex: 1, gap: 6, minWidth: 0 }]}>{children}</View>
    </Pressable>
  );
}

function PropField({ ui, label, children }: { ui: Ui; label: string; children: React.ReactNode }) {
  return (
    <View style={[ui.s.row, { gap: 8, minHeight: 32, paddingHorizontal: 7 }]}>
      <Text style={{ width: 48, fontSize: 13, color: ui.c.muted }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

function DetailLine({ ui, label, value }: { ui: Ui; label: string; value: string }) {
  return (
    <View style={[ui.s.row, { gap: 8 }]}>
      <Text style={{ width: 48, fontSize: 12, color: ui.c.muted }}>{label}</Text>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: ui.c.fg }}>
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

function CommentSource({ ui, item }: { ui: Ui; item: DetailComment }) {
  const source = commentSource(item);
  return source ? <Tag ui={ui} label={t(source)} tone="accent" /> : null;
}

function CommentNotice({ ui, item }: { ui: Ui; item: DetailComment }) {
  const notice = commentNotice(item);
  return notice ? <Text style={[ui.s.tiny, { color: ui.c.warning }]}>{t(notice)}</Text> : null;
}

function CommentCard({
  focused,
  ui,
  item,
  role,
  issueId,
  canManage,
  onPin,
  pinBusy,
  onRefresh,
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
  item: DetailComment;
  role?: string;
  issueId: string;
  canManage: boolean;
  onPin(): void;
  pinBusy: boolean;
  onRefresh(): void;
  agents: Agent[];
  members: { id: string; name: string; avatar_url?: string | null }[];
  runs: TaskRun[];
  onOpenRun(id: string): void;
  replyToName?: string;
  focused?: boolean;
  busy?: boolean;
  onReply(quote?: boolean): void;
  onResolve(): void;
  runningTask?: TaskRun | null;
  onStopRun?(task: TaskRun): void;
}) {
  const openIssueLink = useIssueLinkPress();
  const author = commentAuthor(item, agents, members);
  const question = parseQuestion(item);
  const resolved = Boolean(item.resolved_at);
  const sourceTask = item.source_task_id ? runs.find((run) => run.id === item.source_task_id) ?? null : null;
  const running = !!sourceTask && activeStatus(sourceTask.status);
  const liveTask = runningTask ?? (running ? sourceTask : null);
  return (
    <View style={{ gap: 8, padding: ui.compact ? 10 : 16, backgroundColor: resolved ? `${ui.c.success}0f` : "transparent" }}>
      <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
        <Avatar ui={ui} name={author.name} url={author.url} size={20} />
        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "500", color: ui.c.fg, flexShrink: 1 }}>
          {author.name}
        </Text>
        {item.author_type === "agent" ? <Tag ui={ui} label={t("AgentDetail.23")} tone="accent" /> : null}
        <CommentSource ui={ui} item={item} />
        {replyToName ? (
          <Text numberOfLines={1} style={[ui.s.tiny, { flexShrink: 1 }]}>
            {t("Execution.58")} {replyToName}
          </Text>
        ) : null}
        <Text style={{ fontSize: 13, color: ui.c.muted }}>{relTime(item.created_at)}</Text>
        <View style={ui.s.grow} />
        {item.pinned_at ? <Tag ui={ui} label={t("Detail.pinned")} tone="accent" icon="Pin" /> : null}
        {item.quick_action_id ? <Tag ui={ui} label={t("Detail.quick")} tone="muted" icon="Zap" /> : null}
        {resolved ? <Tag ui={ui} label={t("IssueDetail.141")} tone="success" icon="Check" /> : null}
        {!item.deleted_at ? <View style={ui.s.row}>
        {canManage ? <IconBtn ui={ui} icon={item.pinned_at ? "PinOff" : "Pin"} label={item.pinned_at ? t("Detail.unpin") : t("Detail.pin")} busy={pinBusy} onPress={onPin} /> : null}
        {item.content && !commentNotice(item) ? <IconBtn ui={ui} icon="Quote" label={t("Detail.quote")} onPress={() => onReply(true)} /> : null}
        <IconBtn ui={ui} icon="CornerDownRight" label={t("Execution.58")} onPress={() => onReply()} />
        {canManage ? <IconBtn
          ui={ui}
          icon={resolved ? "CircleX" : "Check"}
          label={resolved ? t("IssueDetail.143") : t("IssueDetail.144")}
          color={resolved ? ui.c.success : ui.c.muted}
          busy={busy}
          onPress={onResolve}
        /> : null}
        </View> : null}
      </View>
      {item.deleted_at ? <Text style={ui.s.muted}>{t("Detail.deleted")}</Text> : focused ? <Text style={ui.s.muted}>{t("Desk.focused")}</Text> : question ? (
        <QuestionCard ui={ui} issueId={issueId} item={item} question={question} canManage={canManage}
          agent={agents.find((agent) => agent.id === item.author_id)} onRefresh={onRefresh} />
      ) : item.content ? (
        <View style={{ paddingLeft: ui.compact ? 0 : 32 }}>
          <MarkdownWithHtml ui={ui} onLinkPress={openIssueLink}>{item.content}</MarkdownWithHtml>
        </View>
      ) : liveTask || commentNotice(item) ? null : (
        <Text style={[ui.s.tiny, { paddingLeft: 32, fontStyle: "italic" }]}>{t("IssueDetail.145")}</Text>
      )}
      {!item.deleted_at && !focused ? <CommentNotice ui={ui} item={item} /> : null}
      {!item.deleted_at ? <AttachmentList ui={ui} files={item.attachments} /> : null}
      {canManage && !item.deleted_at ? <Receipts ui={ui} issueId={issueId} item={item} runs={runs} agents={agents} onRefresh={onRefresh} /> : null}
      {liveTask ? (
        <RunningResponseRow
          ui={ui}
          task={liveTask}
          role={role}
          agent={agents.find((agent) => agent.id === liveTask.agent_id) ?? null}
          onOpenLog={onOpenRun}
          onStop={onStopRun}
        />
      ) : null}
      {sourceTask && !running ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("IssueDetail.146")}
          onPress={() => onOpenRun(sourceTask.id)}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            ui.s.row,
            { gap: 6, paddingLeft: 32, paddingVertical: 4, minHeight: ui.compact ? 44 : 32, borderRadius: 6, alignSelf: "flex-start" },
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
        <Text style={[ui.s.tiny, { paddingLeft: 32 }]}>{t("IssueDetail.148")} {fmtDateTime(item.resolved_at)}</Text>
      ) : null}
    </View>
  );
}
