import { t } from "../i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Avatar, Btn, Empty, ErrorNote, LoadingRow, LoadMore, nearBottom, useUi, type Ui } from "../bits";
import { asList, asRecord, num, str, usePagedQuery, useQuery } from "../api";
import { useWorkbench } from "../context";
import { issueCategory, issueStatusEntry, pickTextColor, priorityMeta, relTime, statusIcon, statusLabel, type Agent, type Issue, type IssueStatusEntry, type Project, type Workflow } from "../model";
import { IssueRow } from "../parts";
import { WORK_VIEWS } from "../Nav";
import { useWorkingAgents, type WorkingAgent } from "../Execution";
import { CreateIssueModal } from "../IssueCreate";
import { readSeenCommentCount, seenCommentKey, useCommentCounts } from "../comment-counts";
import { bucketOfCategory, orderBoardStatuses } from "../board-columns";

// 服务端 status_category 只有 unstarted/started/done/closed 四个粗桶（backlog/todo 等同 unstarted）；
// 回退列按细 category 客户端切分，工作流列为精确 status 查询。
const FINE_FALLBACK: Record<string, string> = { unstarted: "backlog", started: "in_progress", done: "done", closed: "cancelled" };

const VIEW_LABEL: Record<string, string> = {
  all: "Nav.20",
  mine: "Nav.21",
  active: "Nav.22",
  done: "AgentDetail.6",
  closed: "AgentDetail.9",
};

type BoardColumnDef = {
  key: string;
  label: string;
  icon: string;
  status: string;
  exact: boolean;
  bucket: string;
  categories: string[];
  color?: string;
};

const BOARD: { key: string; label: string; icon: string; categories: string[]; status: string; bucket: string }[] = [
  { key: "backlog", label: "Issues.6", icon: "CircleDashed", categories: ["backlog"], status: "backlog", bucket: "unstarted" },
  { key: "todo", label: "Issues.7", icon: "Circle", categories: ["todo", "unstarted"], status: "todo", bucket: "unstarted" },
  {
    key: "started",
    label: "Execution.60",
    icon: "CircleDot",
    categories: ["in_progress", "started", "blocked"],
    status: "in_progress",
    bucket: "started",
  },
  {
    key: "review",
    label: "Issues.9",
    icon: "CircleCheck",
    categories: ["in_review", "review"],
    status: "in_review",
    bucket: "started",
  },
  { key: "done", label: "AgentDetail.6", icon: "CheckCheck", categories: ["done", "completed"], status: "done", bucket: "done" },
  {
    key: "closed",
    label: "AgentDetail.9",
    icon: "CircleSlash",
    categories: ["cancelled", "closed"],
    status: "cancelled",
    bucket: "closed",
  },
];

type DropRect = { key: string; x: number; y: number; width: number; height: number };
type DragState = { issue: Issue; fromColumn: string; x: number; y: number; over: string | null };
interface DragController {
  start(issue: Issue, fromColumn: string, x0: number, y0: number): void;
  move(x: number, y: number): void;
  drop(x: number, y: number): void;
  cancel(): void;
}

function measureNode(node: View): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x, y, width, height) => {
        resolve(Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0 ? { x, y, width, height } : null);
      });
    } catch {
      resolve(null);
    }
  });
}

export function IssuesPage({
  hideProjectChip = false,
  embedded = false,
  projectControl,
  projectOverride,
}: {
  hideProjectChip?: boolean;
  embedded?: boolean;
  projectControl?: ReactNode;
  projectOverride?: string | null;
} = {}) {
  const ctx = useWorkbench();
  const { theme, compact, narrow, stacked, navCollapsed, api, statuses, bump, workspaceId, navigate, params, toast, invalidate, user, hideNewButton, density, locale, titleLines } = ctx;
  const ui = useUi(theme, compact);
  const dense = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  const sidebarHidden = embedded || compact || stacked || navCollapsed;

  // Drag-and-drop across board columns (web/desktop; mobile keeps status buttons in detail).
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const columnsRef = useRef<BoardColumnDef[]>([]);
  const rootRef = useRef<View>(null);
  const rootOrigin = useRef({ x: 0, y: 0 });
  const columnNodes = useRef(new Map<string, View>());
  const columnRects = useRef<DropRect[]>([]);
  const measurePromise = useRef<Promise<void>>(Promise.resolve());

  const registerColumn = useCallback((key: string, node: View | null) => {
    if (node) columnNodes.current.set(key, node);
    else columnNodes.current.delete(key);
  }, []);

  const hitColumn = useCallback((x: number, y: number): string | null => {
    for (const rect of columnRects.current) {
      if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) return rect.key;
    }
    return null;
  }, []);

  const dragController = useMemo<DragController>(
    () => ({
      start(issue, fromColumn, x0, y0) {
        const next: DragState = { issue, fromColumn, x: x0, y: y0, over: null };
        dragRef.current = next;
        setDrag(next);
        const entries = Array.from(columnNodes.current.entries());
        measurePromise.current = Promise.all([
          rootRef.current ? measureNode(rootRef.current) : Promise.resolve(null),
          Promise.all(entries.map(async ([key, node]) => ({ key, rect: await measureNode(node) }))),
        ])
          .then(([rootRect, measured]) => {
            if (rootRect) rootOrigin.current = { x: rootRect.x, y: rootRect.y };
            columnRects.current = measured
              .filter((entry): entry is { key: string; rect: { x: number; y: number; width: number; height: number } } => Boolean(entry.rect))
              .map((entry) => ({ key: entry.key, ...entry.rect }));
          })
          .catch(() => undefined);
      },
      move(x, y) {
        const prev = dragRef.current;
        if (!prev) return;
        const next: DragState = { ...prev, x, y, over: hitColumn(x, y) };
        dragRef.current = next;
        setDrag(next);
      },
      drop(x, y) {
        const prev = dragRef.current;
        dragRef.current = null;
        setDrag(null);
        if (!prev) return;
        void (async () => {
          // Wait for the column measurement started in `start()` so a fast drag
          // still resolves the drop target instead of silently cancelling.
          await measurePromise.current;
          const targetKey = hitColumn(x, y);
          if (!targetKey || targetKey === prev.fromColumn) return;
          const target = columnsRef.current.find((column) => column.key === targetKey);
          if (!target) return;
          const body: Record<string, unknown> = { status: target.status };
          const result = await api({
            method: "PUT",
            path: `/api/issues/${prev.issue.id}`,
            body,
          });
          if (result.ok) {
            toast.show(`${prev.issue.identifier} → ${t(target.label)}`, { variant: "success" });
            invalidate();
          } else {
            toast.error(result.error ?? t("AgentDetail.42"));
          }
        })();
      },
      cancel() {
        dragRef.current = null;
        setDrag(null);
      },
    }),
    [api, hitColumn, invalidate, toast],
  );

  const view = params.view ?? "all";
  const projectId = projectOverride !== undefined ? projectOverride : (params.project ?? null);
  const [mode, setMode] = useState<"board" | "list">(compact ? "list" : "board");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(params.create === "1" && !hideNewButton);
  const [createStatus, setCreateStatus] = useState<string | undefined>();
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    if (params.create === "1" && !hideNewButton) {
      setCreateStatus(undefined);
      setCreateOpen(true);
    }
  }, [params.create, hideNewButton]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const listKey = `${workspaceId}:${bump}`;
  const workflowsQuery = useQuery<Workflow[]>(
    api,
    "/api/issue-workflows",
    { query: { limit: 50 }, select: (data) => asList<Workflow>(data, "workflows"), pollMs: 10000 },
    `${listKey}:workflows`,
  );
  const columns = useMemo<BoardColumnDef[]>(() => {
    const builtins: BoardColumnDef[] = BOARD.map((column) => ({
      ...column,
      label: t(column.label),
      exact: false,
    }));
    const workflows = workflowsQuery.data ?? [];
    const workflow = workflows.find((entry) => entry.is_default);
    const steps = workflow?.steps ?? [];
    if (statuses.length === 0) return builtins;
    const ordered = orderBoardStatuses(statuses, steps);
    const next: BoardColumnDef[] = ordered.map((entry) => {
      const category = String(entry.category ?? "");
      return {
        key: entry.key,
        label: statusLabel(entry),
        icon: statusIcon(entry),
        status: entry.key,
        exact: true,
        bucket: bucketOfCategory(category),
        categories: [category],
        color: entry.color,
      };
    });
    return next.length > 0 ? next : builtins;
  }, [statuses, workflowsQuery.data, locale]);
  columnsRef.current = columns;
  const workingAgents = useWorkingAgents(api, listKey, true);
  const request = useMemo(() => {
    const when: Record<string, string | number> = {
      sort: "updated_at",
      direction: "desc",
    };
    if (search) when.q = search;
    if (projectId) when.project_id = projectId;
    // 「我的工作」= 指派给我 + 指派给我拥有的智能体；服务端不支持多 assignee OR，客户端过滤
    // 视图过滤对列表与看板总数同时生效；看板各列会再按自己的粗桶覆盖 status_category
    if (view === "active") when.status_category = "started";
    if (view === "done") when.status_category = "done";
    if (view === "closed") when.status_category = "closed";
    return when;
  }, [mode, search, projectId, view, user?.id]);

  const myAgentsQuery = useQuery(
    api,
    view === "mine" && user?.id ? "/api/agents" : null,
    {
      query: { include_archived: "true", limit: 100 },
      pollMs: 15000,
      select: (data) => asList<Agent>(data, "agents").filter((agent) => agent.owner_id === user?.id).map((agent) => agent.id),
    },
    `${listKey}:myagents`,
  );
  const mineIds = useMemo(
    () => (view === "mine" && user?.id ? [user.id, ...(myAgentsQuery.data ?? [])] : null),
    [view, user?.id, myAgentsQuery.data],
  );
  const mineFilter = useCallback(
    (issue: Issue) => Boolean(mineIds && issue.assignee_id && mineIds.includes(issue.assignee_id)),
    [mineIds],
  );
  const paged = usePagedQuery<Issue>(
    api,
    mode === "list" ? "/api/issues" : null,
    { query: request, pageSize: 25, filter: mineIds ? mineFilter : undefined, pollMs: 4000 },
    listKey,
    "issues",
  );
  const mineBoardTotal = usePagedQuery<Issue>(
    api,
    mode === "board" && mineIds ? "/api/issues" : null,
    { query: request, pageSize: 100, filter: mineFilter, autoExhaust: true },
    `${listKey}:minetotal`,
    "issues",
  );
  useEffect(() => {
    if (mineIds && mode === "board") mineBoardTotal.refresh();
  }, [mineIds, mode]);
  const boardTotal = useQuery(
    api,
    mode === "board" ? "/api/issues" : null,
    { query: { ...request, limit: 1 }, pollMs: 4000, select: (data) => num(asRecord(data).total, 0) },
    `${listKey}:boardtotal`,
  );
  const projects = useQuery(
    api,
    "/api/projects",
    { query: { limit: 50 }, select: (data) => asList<Project>(data, "projects") },
    listKey,
  );
  const agents = useQuery(
    api,
    "/api/agents",
    { query: { limit: 50 }, select: (data) => asList<Agent>(data, "agents") },
    `${listKey}:agents`,
  );
  const members = useQuery(
    api,
    workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { select: (data) => asList<Record<string, unknown>>(data, "members") },
    listKey,
  );

  const list = paged.items;
  const total = paged.total;
  const projectMap = useMemo(
    () => new Map((projects.data ?? []).map((project) => [project.id, project])),
    [projects.data],
  );
  const assigneeMap = useMemo(() => {
    const map = new Map<string, { name: string; url?: string | null }>();
    for (const agent of agents.data ?? []) map.set(agent.id, { name: agent.name, url: agent.avatar_url });
    for (const raw of members.data ?? []) {
      const person = asRecord(raw.user);
      const id = str(person.id ?? raw.user_id ?? raw.id);
      if (id) map.set(id, { name: str(person.name ?? raw.name) || t("Execution.11"), url: str(person.avatar_url) || null });
    }
    return map;
  }, [agents.data, members.data]);
  const activeProject = projectId ? projectMap.get(projectId) : null;
  const title = VIEW_LABEL[view] ? t(VIEW_LABEL[view]) : t("Nav.20");

  const visibleColumns = useMemo(() => {
    // 执行中 = 服务端 started 粗桶（含进行中与审核中两列），与视图总数口径一致
    if (view === "active") return columns.filter((column) => column.bucket === "started");
    if (view === "done") return columns.filter((column) => column.bucket === "done");
    if (view === "closed") return columns.filter((column) => column.bucket === "closed");
    return columns;
  }, [columns, view]);

  const openCreate = (status?: string) => {
    setCreateStatus(status);
    setCreateOpen(true);
  };

  const closeCreate = () => {
    setCreateOpen(false);
    if (params.create) {
      const { create: _create, ...rest } = params;
      navigate("issues", rest);
    }
  };

  return (
    <View ref={rootRef} style={{ flex: 1 }}>
      <View
        style={[
          ui.s.row,
          {
            gap: 8,
            paddingHorizontal: compact ? (dense ? 8 : 10) : dense === 2 ? 8 : dense === 1 ? 12 : 16,
            minHeight: dense === 2 ? 36 : dense === 1 ? 40 : 48,
            paddingVertical: dense === 2 ? 3 : dense === 1 ? 5 : 8,
            flexWrap: "wrap",
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: ui.c.line,
            backgroundColor: ui.c.canvas,
          },
        ]}
      >
        {!embedded ? (
          <>
            <Icon name="ListChecks" size={16} color={ui.c.muted} />
            <Text style={{ color: ui.c.fg, fontSize: 14, fontWeight: "600" }}>{title}</Text>
          </>
        ) : null}
        {activeProject && !hideProjectChip ? (
          <View
            style={[
              ui.s.row,
              {
                gap: 4,
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 6,
                backgroundColor: ui.c.fill,
              },
            ]}
          >
            <Icon name="FolderKanban" size={11} color={ui.c.muted} />
            <Text style={{ fontSize: 12, color: ui.c.fg }}>{activeProject.title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Issues.14")}
              onPress={() => navigate("issues", { view })}
            >
              <Icon name="X" size={11} color={ui.c.muted} />
            </Pressable>
          </View>
        ) : null}
        <Text style={ui.s.tiny}>{t("Inbox.40")} {mode === "board" ? (mineIds ? mineBoardTotal.total : (boardTotal.data ?? 0)) : total} {t("Issues.16")}</Text>
        {sidebarHidden ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Issues.17")}
            onPress={() => setFilterOpen(true)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              ui.s.row,
              {
                gap: 5,
                paddingHorizontal: 8,
                height: 30,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: ui.c.border,
                backgroundColor: hovered ? ui.c.fillHover : ui.c.card,
              },
              pressed && ui.s.pressed,
            ]}
          >
            <Icon name="SlidersHorizontal" size={13} color={ui.c.muted} />
            <Text style={{ fontSize: 12, color: ui.c.fg }}>{title}</Text>
            <Icon name="ChevronDown" size={12} color={ui.c.muted} />
          </Pressable>
        ) : null}
        <View
          style={[
            ui.s.row,
            {
              gap: 7,
              flex: 1,
              minWidth: compact ? 120 : 180,
              paddingHorizontal: 8,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: ui.c.border,
              backgroundColor: ui.c.card,
              height: 32,
            },
          ]}
        >
          <Icon name="Search" size={14} color={ui.c.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("Issues.18")}
            placeholderTextColor={ui.c.faint}
            autoFocus={params.focus === "search"}
            style={{ flex: 1, color: ui.c.fg, fontSize: 13, paddingVertical: 5 }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={[ui.s.row, { gap: 2, padding: 2, borderRadius: 8, backgroundColor: ui.c.fill }]}>
          {(["board", "list"] as const).map((entry) => {
            const active = mode === entry;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={entry === "board" ? t("Issues.19") : t("Issues.20")}
                accessibilityState={{ selected: active }}
                key={entry}
                onPress={() => setMode(entry)}
                style={({ pressed }) => [
                  ui.s.row,
                  {
                    gap: 5,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: active ? ui.c.card : "transparent",
                    boxShadow: active ? ui.c.shadow : undefined,
                  },
                  pressed && ui.s.pressed,
                ]}
              >
                <Icon name={entry === "board" ? "Columns3" : "List"} size={13} color={active ? ui.c.fg : ui.c.muted} />
                <Text style={{ fontSize: 13, color: active ? ui.c.fg : ui.c.muted, fontWeight: active ? "500" : "400" }}>
                  {entry === "board" ? t("Issues.21") : t("Issues.22")}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {!hideNewButton ? <Btn ui={ui} label={t("Nav.10")} icon="Plus" onPress={() => openCreate()} /> : null}
        {projectControl}
      </View>

      {mode === "list" && paged.loading && list.length === 0 ? (
        <LoadingRow ui={ui} />
      ) : mode === "list" && paged.error ? (
        <View style={{ padding: 16 }}>
          <ErrorNote ui={ui} message={paged.error} onRetry={paged.refresh} />
        </View>
      ) : mode === "list" && list.length === 0 ? (
        <Empty
          ui={ui}
          icon="Inbox"
          title={search || view !== "all" || projectId ? t("Issues.24") : t("Issues.25")}
          description={t("Issues.26")}
          action={
            hideNewButton ? undefined : (
              <Btn ui={ui} label={t("Issues.27")} icon="Plus" tone="primary" onPress={() => openCreate()} />
            )
          }
        />
      ) : mode === "board" ? (
        <ScrollView
          horizontal
          contentContainerStyle={{
            flexGrow: 1,
            gap: dense === 2 ? 6 : dense === 1 ? 8 : narrow ? 12 : 16,
            padding: dense === 2 ? 6 : dense === 1 ? 8 : compact || narrow ? 12 : 16,
          }}
        >
          {visibleColumns.map((column, index) => (
            <BoardColumn
              key={column.key}
              ui={ui}
              index={index}
              column={column}
              statuses={statuses}
              query={request}
              listKey={listKey}
              mineFilter={mineIds ? mineFilter : undefined}
              width={compact ? 232 : narrow ? 252 : 272}
              projectMap={projectMap}
              assigneeMap={assigneeMap}
              workingAgents={workingAgents}
              onOpen={(id) => navigate("issue", { id })}
              onCreate={openCreate}
              columnRef={(node) => registerColumn(column.key, node)}
              dropActive={Boolean(drag && drag.over === column.key && drag.fromColumn !== column.key)}
              draggingIssueId={drag?.issue.id ?? null}
              drag={dragController}
            />
          ))}
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: compact ? 12 : 16, paddingBottom: 40 }}
          onScroll={(e) => {
            if (nearBottom(e)) paged.loadMore();
          }}
          scrollEventThrottle={200}
        >
          <View>
            {list.map((issue) => (
              <IssueRow
                key={issue.id}
                ui={ui}
                issue={issue}
                statuses={statuses}
                running={workingAgents.get(issue.id)}
                onPress={() => navigate("issue", { id: issue.id })}
              />
            ))}
          </View>
          <LoadMore
            ui={ui}
            loaded={list.length}
            total={total}
            hasMore={paged.hasMore}
            loadingMore={paged.loadingMore}
            loading={paged.loading}
            onLoadMore={paged.loadMore}
          />
        </ScrollView>
      )}

      {drag ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: drag.x - rootOrigin.current.x - 100,
            top: drag.y - rootOrigin.current.y - 22,
            width: 200,
            padding: 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: ui.c.brand,
            backgroundColor: ui.c.card,
            boxShadow: ui.c.shadowLift,
            zIndex: 100,
            opacity: 0.95,
          }}
        >
          <Text style={ui.s.idText}>{drag.issue.identifier}</Text>
          <Text numberOfLines={titleLines > 0 ? titleLines : undefined} style={{ fontSize: 13, lineHeight: 18, fontWeight: "500", color: ui.c.fg, marginTop: 2 }}>
            {drag.issue.title}
          </Text>
        </View>
      ) : null}

      <Modal
        title={t("Issues.28")}
        icon={<Icon name="SlidersHorizontal" size={16} color={ui.c.muted} />}
        open={filterOpen}
        onOpenChange={setFilterOpen}
      >
        <Modal.Content>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 2 }}>
            <Text style={[ui.s.label, { paddingHorizontal: 8, paddingTop: 4 }]}>{t("Nav.31")}</Text>
            {WORK_VIEWS.map((entry) => {
              const active = view === entry.key && !projectId;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(entry.label)}
                  key={entry.key}
                  onPress={() => { setFilterOpen(false); navigate("issues", { view: entry.key }); }}
                  style={({ pressed }) => [ui.s.menuItem, active && ui.s.hoverSurface, pressed && ui.s.pressed]}
                >
                  <Icon name={entry.icon} size={14} color={active ? ui.c.fg : ui.c.muted} />
                  <Text style={{ flex: 1, fontSize: 14, color: ui.c.fg, fontWeight: active ? "600" : "400" }}>{t(entry.label)}</Text>
                  {active ? <Icon name="Check" size={14} color={ui.c.brand} /> : null}
                </Pressable>
              );
            })}
            {!hideProjectChip ? (
              <>
                <Text style={[ui.s.label, { paddingHorizontal: 8, paddingTop: 10 }]}>{t("Nav.3")}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("Issues.31")}
                  onPress={() => { setFilterOpen(false); navigate("issues", { view }); }}
                  style={({ pressed }) => [ui.s.menuItem, !projectId && ui.s.hoverSurface, pressed && ui.s.pressed]}
                >
                  <Icon name="Layers" size={14} color={ui.c.muted} />
                  <Text style={{ flex: 1, fontSize: 14, color: ui.c.fg }}>{t("Issues.31")}</Text>
                  {!projectId ? <Icon name="Check" size={14} color={ui.c.brand} /> : null}
                </Pressable>
                {(projects.data ?? []).map((project) => {
                  const active = projectId === project.id;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={project.title}
                      key={project.id}
                      onPress={() => { setFilterOpen(false); navigate("issues", { view, project: project.id }); }}
                      style={({ pressed }) => [ui.s.menuItem, active && ui.s.hoverSurface, pressed && ui.s.pressed]}
                    >
                      <Icon name="FolderKanban" size={14} color={active ? ui.c.fg : ui.c.muted} />
                      <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: ui.c.fg, fontWeight: active ? "600" : "400" }}>
                        {project.title}
                      </Text>
                      {active ? <Icon name="Check" size={14} color={ui.c.brand} /> : null}
                    </Pressable>
                  );
                })}
              </>
            ) : null}
          </ScrollView>
        </Modal.Content>
      </Modal>

      <CreateIssueModal
        open={createOpen}
        projectId={projectId}
        initialStatus={createStatus}
        onClose={closeCreate}
        onCreated={(issue) => {
          setCreateOpen(false);
          invalidate();
          if (issue?.id) {
            navigate("issue", { id: issue.id });
          } else if (params.create) {
            const { create: _create, ...rest } = params;
            navigate("issues", rest);
          }
        }}
      />
    </View>
  );
}

function cardTime(value?: string | null): string {
  if (!value) return "—";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "—";
  const diff = Date.now() - time;
  if (diff < 0) return relTime(value);
  if (diff < 60_000) return t("Issues.153");
  if (diff < 3_600_000) return t("Issues.154", { a: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return t("Issues.155", { a: Math.floor(diff / 3_600_000) });
  if (diff < 7 * 86_400_000) return t("Issues.156", { a: Math.floor(diff / 86_400_000) });
  return relTime(value);
}

function IssueCard({
  ui,
  issue,
  project,
  assignee,
  running,
  onPress,
  columnKey,
  drag,
  dragging,
  commentCount,
}: {
  ui: ReturnType<typeof useUi>;
  issue: Issue;
  project?: Project;
  assignee?: { name: string; url?: string | null };
  running?: { name: string; avatar_url?: string | null };
  onPress(): void;
  columnKey: string;
  drag?: DragController;
  dragging?: boolean;
  commentCount?: number;
}) {
  const { hideUnassigned, hideCardProject, priorityDots, density, server, workspaceId, titleLines } = useWorkbench();
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const issueRef = useRef(issue);
  issueRef.current = issue;
  const columnKeyRef = useRef(columnKey);
  columnKeyRef.current = columnKey;

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) => {
        if (Platform.OS === "ios" || Platform.OS === "android" || !dragRef.current) return false;
        return Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2;
      },
      onPanResponderGrant: (_event, gesture) => {
        dragRef.current?.start(issueRef.current, columnKeyRef.current, gesture.x0, gesture.y0);
      },
      onPanResponderMove: (_event, gesture) => {
        dragRef.current?.move(gesture.moveX, gesture.moveY);
      },
      onPanResponderRelease: (_event, gesture) => {
        dragRef.current?.drop(gesture.moveX, gesture.moveY);
      },
      onPanResponderTerminate: () => {
        dragRef.current?.cancel();
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    }),
  ).current;

  const priority = priorityMeta(issue.priority);
  const priorityColor =
    priority.tone === "danger"
      ? ui.c.danger
      : priority.tone === "warning"
        ? ui.c.high
        : priority.tone === "accent"
          ? ui.c.brand
          : ui.c.muted;
  const seen = readSeenCommentCount(seenCommentKey(server?.id, workspaceId, issue.id));
  const newComments =
    typeof commentCount === "number" && seen !== null ? Math.max(0, commentCount - seen) : 0;
  const showComments = typeof commentCount === "number" && commentCount > 0;
  return (
    <View {...panResponder.panHandlers}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${issue.identifier} ${issue.title}`}
      onPress={() => onPressRef.current()}
      style={({ pressed }) => [
        {
          paddingVertical: dk === 2 ? 6 : dk === 1 ? 8 : 12,
          paddingHorizontal: dk === 2 ? 7 : dk === 1 ? 8 : 10,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: running ? `${ui.c.success}66` : ui.c.border,
          backgroundColor: ui.c.card,
          boxShadow: ui.c.shadow,
          opacity: dragging ? 0.4 : 1,
        },
        pressed && ui.s.pressed,
      ]}
    >
      <View style={[ui.s.row, { gap: 6 }]}>
        {issue.priority && issue.priority !== "none" ? (
          priorityDots ? (
            <View
              accessibilityLabel={priority.label}
              style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: priorityColor }}
            />
          ) : (
            <Icon name={priority.icon} size={14} color={priorityColor} />
          )
        ) : null}
        <Text style={ui.s.idText}>{issue.identifier}</Text>
        <View style={ui.s.grow} />
        <Text numberOfLines={1} style={[ui.s.idText, { flexShrink: 1 }]}>{cardTime(issue.updated_at)}</Text>
        {showComments ? (
          <View style={[ui.s.row, { gap: 3, marginLeft: 4, flexShrink: 0 }]}>
            <Icon name="MessageSquare" size={11} color={ui.c.muted} />
            <Text style={ui.s.idText}>{commentCount}</Text>
            {newComments > 0 ? (
              <Text style={{ fontSize: 12, color: ui.c.brand, fontWeight: "600" }}>(+{newComments})</Text>
            ) : null}
          </View>
        ) : null}
        {running ? (
          <View style={[ui.s.row, { gap: 4, flexShrink: 1, minWidth: 0 }]}>
            <ActivityIndicator size="small" color={ui.c.success} />
            <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: "500", color: ui.c.success }}>{t("AgentDetail.10")}</Text>
          </View>
        ) : null}
      </View>
      <Text
        numberOfLines={titleLines > 0 ? titleLines : undefined}
        style={{
          fontSize: dk === 2 ? 13 : dk === 1 ? 13.5 : 14,
          lineHeight: dk === 2 ? 17 : dk === 1 ? 19 : 21,
          fontWeight: "500",
          color: ui.c.fg,
          marginTop: dk ? 2 : 4,
        }}
      >
        {issue.title}
      </Text>
      {issue.labels && issue.labels.length > 0 ? (
        <View style={[ui.s.row, { gap: 4, flexWrap: "wrap", marginTop: dk ? 4 : 6 }]}>
          {issue.labels.map((label) => {
            const bg = label.color || ui.c.fill;
            const ink = label.color ? pickTextColor(label.color) : ui.c.fg;
            return (
              <View
                key={label.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: 5,
                  backgroundColor: bg,
                  maxWidth: "100%",
                }}
              >
                <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: "500", color: ink }}>
                  {label.name}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {project && !hideCardProject ? (
        <View style={[ui.s.row, { gap: 4, alignSelf: "flex-start", marginTop: 6 }]}>
          <Icon name="FolderKanban" size={11} color={ui.c.muted} />
          <Text numberOfLines={1} style={{ fontSize: 12, color: ui.c.muted }}>
            {project.title}
          </Text>
        </View>
      ) : null}
      {assignee || !hideUnassigned ? (
        <View style={[ui.s.row, { gap: 6, marginTop: dk === 2 ? 4 : dk === 1 ? 6 : 8 }]}>
          {assignee ? (
            <>
              <Avatar ui={ui} name={assignee.name} url={assignee.url} size={20} />
              <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>
                {assignee.name}
              </Text>
            </>
          ) : (
            <>
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: ui.c.border }} />
              <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>
                {t("IssueDetail.69")}
              </Text>
            </>
          )}
        </View>
      ) : null}
    </Pressable>
    </View>
  );
}

function BoardColumn({
  ui,
  index,
  column,
  statuses,
  query,
  listKey,
  width,
  projectMap,
  assigneeMap,
  workingAgents,
  mineFilter,
  onOpen,
  onCreate,
  columnRef,
  dropActive,
  draggingIssueId,
  drag,
}: {
  ui: Ui;
  index: number;
  column: BoardColumnDef;
  statuses: IssueStatusEntry[];
  query: Record<string, string | number>;
  listKey: string;
  width: number;
  projectMap: Map<string, Project>;
  assigneeMap: Map<string, { name: string; url?: string | null }>;
  workingAgents: Map<string, WorkingAgent>;
  mineFilter?: (issue: Issue) => boolean;
  onOpen(id: string): void;
  onCreate(status?: string): void;
  columnRef?: (node: View | null) => void;
  dropActive?: boolean;
  draggingIssueId?: string | null;
  drag?: DragController;
}) {
  const { api, density } = useWorkbench();
  const dk = density === "dense" ? 2 : density === "compact" ? 1 : 0;
  const primary = usePagedQuery<Issue>(
    api,
    "/api/issues",
    {
      query: column.exact
        ? { ...query, status: column.status }
        : { ...query, status_category: column.bucket },
      pageSize: 30,
      filter: mineFilter,
      pollMs: 4000,
      initialDelayMs: Math.min(index, 8) * 65,
    },
    `${listKey}:col:${column.key}`,
    "issues",
  );
  const items = useMemo(
    () =>
      primary.items
        .filter((issue) => {
          if (column.exact) return issue.status === column.status;
          const category =
            issueStatusEntry(issue, statuses)?.category ??
            FINE_FALLBACK[issueCategory(issue, statuses)] ??
            issueCategory(issue, statuses);
          return column.categories.includes(category);
        })
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)),
    [primary.items, statuses, column],
  );
  const commentCounts = useCommentCounts(
    items.map((issue) => issue.id),
    `${listKey}:${column.key}`,
  );
  const total = items.length;
  const hasMore = primary.hasMore;
  const loadMore = () => {
    primary.loadMore();
  };
  const loading = primary.loading && items.length === 0;
  return (
    <View
      ref={columnRef}
      style={{
        width,
        flexGrow: 1,
        borderRadius: 12,
        backgroundColor: dropActive ? `${ui.c.accent}1f` : `${ui.c.fill}66`,
        borderWidth: 2,
        borderColor: dropActive ? ui.c.accent : "transparent",
        padding: dk === 2 ? 4 : 6,
      }}
    >
      <View style={[ui.s.row, { gap: 6, height: dk === 2 ? 22 : dk === 1 ? 25 : 28, paddingHorizontal: 6, marginBottom: dk === 2 ? 4 : dk === 1 ? 6 : 8 }]}>
        <Icon name={column.icon} size={12} color={column.color || ui.c.muted} />
        <Text style={{ fontSize: 13, fontWeight: "500", color: ui.c.fg }}>{column.label}</Text>
        <Text style={{ fontSize: 12, color: ui.c.muted }}>{total}</Text>
        <View style={ui.s.grow} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Issues.53", { a: column.label })}
          onPress={() => onCreate(column.status)}
          style={({ pressed }) => [ui.s.iconBtn, pressed && ui.s.pressed]}
        >
          <Icon name="Plus" size={14} color={ui.c.muted} />
        </Pressable>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: dk === 2 ? 4 : 8, gap: dk === 2 ? 5 : dk === 1 ? 6 : 8 }}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          if (nearBottom(e, 160)) loadMore();
        }}
        scrollEventThrottle={200}
      >
        {loading ? (
          <View style={{ paddingVertical: 18, alignItems: "center" }}>
            <ActivityIndicator size="small" color={ui.c.muted} />
          </View>
        ) : primary.error && items.length === 0 ? (
          <View style={{ paddingVertical: 16, paddingHorizontal: 8 }}>
            <ErrorNote ui={ui} message={primary.error} onRetry={primary.refresh} />
          </View>
        ) : items.length === 0 ? (
          <Text style={[ui.s.tiny, { textAlign: "center", paddingVertical: 26 }]}>{t("Issues.54")}</Text>
        ) : (
          items.map((issue) => (
            <IssueCard
              key={issue.id}
              ui={ui}
              issue={issue}
              project={issue.project_id ? projectMap.get(issue.project_id) : undefined}
              assignee={issue.assignee_id ? assigneeMap.get(issue.assignee_id) : undefined}
              running={workingAgents.get(issue.id)}
              onPress={() => onOpen(issue.id)}
              columnKey={column.key}
              drag={drag}
              dragging={draggingIssueId === issue.id}
              commentCount={commentCounts[issue.id]}
            />
          ))
        )}
        {hasMore ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Issues.55", { a: column.label })}
            onPress={loadMore}
            style={({ pressed }) => [
              ui.s.row,
              { justifyContent: "center", gap: 6, paddingVertical: 8, borderRadius: 8 },
              pressed && ui.s.pressed,
            ]}
          >
            {primary.loadingMore ? (
              <ActivityIndicator size="small" color={ui.c.muted} />
            ) : (
              <Icon name="ChevronDown" size={13} color={ui.c.muted} />
            )}
            <Text style={ui.s.tiny}>{t("Issues.56")}{items.length}{t("Issues.152")}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
