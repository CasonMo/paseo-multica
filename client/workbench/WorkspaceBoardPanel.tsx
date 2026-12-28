import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useWorkspace } from "@getpaseo/plugin/client";
import { Icon, Loading, Modal } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal as RNModal, Pressable, ScrollView, Text, View } from "react-native";
import { usePagedQuery } from "./api";
import { Btn, Empty, ErrorNote, injectChrome, useUi } from "./bits";
import { WorkbenchProvider, useWorkbench, type PageKey } from "./context";
import { t } from "./i18n";
import { IssueDetailPage } from "./pages/IssueDetail";
import { IssuesPage } from "./pages/Issues";
import type { Project } from "./model";

/**
 * Workspace panel: the Multica board for the Paseo project this workspace belongs to.
 *
 * Mapping strategy (per workspace panel tab, persisted in tab.state):
 *   - "auto" (default): match the Paseo project display name / folder name against Multica project titles
 *   - "*": all issues of the connected Multica workspace
 *   - "<project id>": explicit Multica project chosen by the user
 * Switching to another chat/workspace mounts that workspace's panel with its own state, so each
 * project gets its own board automatically.
 */
const PANEL_ID = "multica-board";
// Remember the last successful auto-match per Paseo/Multica scope so reopening
// or splitting the panel can render the board immediately while projects refresh.
const autoProjectCache = new Map<string, string>();
const AUTO_CACHE_KEY = "multica.autoProjects.v1";
let autoCacheLoaded = false;
const ensureAutoProjectCache = () => {
  if (autoCacheLoaded) return;
  autoCacheLoaded = true;
  try {
    const store = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
    const raw = store?.getItem(AUTO_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === "string") autoProjectCache.set(key, value);
      }
    }
  } catch {
    // storage unavailable: in-memory cache still works for this session
  }
};
const persistAutoProjectCache = () => {
  try {
    const store = (globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).localStorage;
    if (!store) return;
    const entries = [...autoProjectCache.entries()].slice(-200);
    store.setItem(AUTO_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // storage unavailable
  }
};

type ProjectChoice = "auto" | "all" | string;

function readChoice(state: unknown, scopeKey?: string): ProjectChoice {
  if (state && typeof state === "object") {
    const record = state as { project?: unknown; scope?: unknown };
    const project = record.project;
    if (typeof project === "string" && project.length > 0) {
      if (scopeKey === undefined) return project;
      return record.scope === scopeKey ? project : "auto";
    }
  }
  return "auto";
}

function writeChoice(project: ProjectChoice, scopeKey: string): { project: string; scope: string } {
  return { project, scope: scopeKey };
}

function normalizeName(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function baseName(path: string | null | undefined): string {
  if (!path) return "";
  const parts = path.replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] ?? "";
}

function candidates(snapshot: PluginWorkspaceSnapshot | null): string[] {
  if (!snapshot) return [];
  const values = [
    snapshot.projectDisplayName,
    baseName(snapshot.projectRootPath),
    baseName(snapshot.directory),
    snapshot.name,
    snapshot.title ?? "",
  ];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeName(value);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

type ProjectMatch = { project: Project | null; ambiguous: boolean };

function matchProject(projects: Project[], names: string[]): ProjectMatch {
  if (names.length === 0 || projects.length === 0) return { project: null, ambiguous: false };
  for (const name of names) {
    const exact = projects.filter((project) => normalizeName(project.title) === name);
    if (exact.length === 1) return { project: exact[0]!, ambiguous: false };
    if (exact.length > 1) return { project: null, ambiguous: true };
  }
  for (const name of names) {
    if (name.length < 4) continue;
    const partial = projects.filter((project) => {
      const title = normalizeName(project.title);
      return title.length >= 4 && (title.includes(name) || name.includes(title));
    });
    if (partial.length === 1) return { project: partial[0]!, ambiguous: false };
    if (partial.length > 1) return { project: null, ambiguous: true };
  }
  return { project: null, ambiguous: false };
}

export function MulticaBoardPanel(props: PluginWorkspacePanelProps) {
  const { theme, layout, workspaceId, tab } = props;
  const snapshot = useWorkspace(workspaceId);
  const names = useMemo(() => candidates(snapshot), [snapshot]);

  const [choice, setChoice] = useState<ProjectChoice>(() => readChoice(tab.state));
  const [page, setPage] = useState<"issues" | "issue">("issues");
  const [issueId, setIssueId] = useState<string | null>(null);
  const [view, setView] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Paseo may reuse the panel component while switching workspaces: re-read this
  // workspace tab's saved project choice and drop transient detail state. Depend
  // on workspaceId (not the tab object identity) so host re-renders don't reset
  // an open issue/filter.
  useEffect(() => {
    setChoice(readChoice(tab.state));
    setPage("issues");
    setIssueId(null);
    setView("all");
    setNotice(null);
    setPickerOpen(false);
    setCreating(false);
  }, [workspaceId]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const chooseProject = useCallback(
    (next: ProjectChoice) => {
      setChoice(next);
      setPickerOpen(false);
      setPage("issues");
      setIssueId(null);
    },
    [],
  );

  const workspaceProjectName = useMemo(() => {
    if (!snapshot) return "";
    return snapshot.projectDisplayName || baseName(snapshot.projectRootPath) || snapshot.name || "";
  }, [snapshot]);

  const navigate = useCallback(
    (next: PageKey, nextParams: Record<string, string> = {}) => {
      if (next === "issue" && nextParams.id) {
        setIssueId(nextParams.id);
        setPage("issue");
        return;
      }
      if (next === "issues") {
        setIssueId(null);
        setPage("issues");
        if (typeof nextParams.view === "string" && nextParams.view) setView(nextParams.view);
        return;
      }
      setNotice(t("PaseoPanel.1"));
    },
    [],
  );

  const providerParams: Record<string, string> = useMemo(() => {
    const result: Record<string, string> = { view };
    if (page === "issue" && issueId) result.id = issueId;
    return result;
  }, [page, issueId, view]);

  return (
    <WorkbenchProvider
      theme={theme}
      compact={layout.compact}
      page={page}
      params={providerParams}
      navigate={navigate}
    >
      <PanelData
        theme={theme}
        compact={layout.compact}
        workspaceId={workspaceId}
        tab={tab}
        names={names}
        page={page}
        issueId={issueId}
        notice={notice}
        choice={choice}
        pickerOpen={pickerOpen}
        creating={creating}
        workspaceProjectName={workspaceProjectName}
        onNotice={setNotice}
        onCreating={setCreating}
        onPickerOpenChange={setPickerOpen}
        onChooseProject={chooseProject}
        onCloseIssue={() => {
          setPage("issues");
          setIssueId(null);
        }}
      />
    </WorkbenchProvider>
  );
}

function PanelData({
  theme,
  compact,
  workspaceId,
  tab,
  names,
  page,
  issueId,
  notice,
  choice: initialChoice,
  pickerOpen,
  creating,
  workspaceProjectName,
  onNotice,
  onCreating,
  onPickerOpenChange,
  onChooseProject,
  onCloseIssue,
}: {
  theme: PluginWorkspacePanelProps["theme"];
  compact: boolean;
  workspaceId: string;
  tab: PluginWorkspacePanelProps["tab"];
  names: string[];
  page: "issues" | "issue";
  issueId: string | null;
  notice: string | null;
  choice: ProjectChoice;
  pickerOpen: boolean;
  creating: boolean;
  workspaceProjectName: string;
  onNotice(message: string | null): void;
  onCreating(creating: boolean): void;
  onPickerOpenChange(open: boolean): void;
  onChooseProject(choice: ProjectChoice): void;
  onCloseIssue(): void;
}) {
  const ctx = useWorkbench();
  const projectsQuery = usePagedQuery<Project>(
    ctx.api,
    "/api/projects",
    {
      query: { limit: 200 },
      pageSize: 200,
      pollMs: 5000,
      autoExhaust: true,
      enabled: Boolean(ctx.server?.tokenConfigured),
    },
    `panel:projects:${workspaceId}:${ctx.server?.id ?? ""}:${ctx.workspaceId}`,
    "projects",
  );
  const projectsKey = `panel:projects:${workspaceId}:${ctx.server?.id ?? ""}:${ctx.workspaceId}`;
  const projectsCurrent = projectsQuery.resultKey === projectsKey;
  const projects = projectsCurrent ? projectsQuery.items : [];
  const projectsError = projectsCurrent ? projectsQuery.error : null;
  ensureAutoProjectCache();
  const scopeKey = `${workspaceId}:${ctx.server?.id ?? ""}:${ctx.workspaceId}`;
  const [localChoice, setLocalChoice] = useState<{ scope: string; value: ProjectChoice }>(() => ({
    scope: scopeKey,
    value: readChoice(tab.state, scopeKey),
  }));
  useEffect(() => {
    if (localChoice.scope === scopeKey) return;
    setLocalChoice({ scope: scopeKey, value: readChoice(tab.state, scopeKey) });
  }, [scopeKey, tab.state, localChoice.scope]);
  const choice = localChoice.scope === scopeKey ? localChoice.value : readChoice(tab.state, scopeKey);
  const chooseScoped = useCallback(
    (next: ProjectChoice) => {
      setLocalChoice({ scope: scopeKey, value: next });
      tab.setState(writeChoice(next, scopeKey));
      onChooseProject(next);
    },
    [scopeKey, tab, onChooseProject],
  );
  const cachedAutoId = autoProjectCache.get(scopeKey) ?? null;
  const projectsIncomplete =
    !projectsCurrent || projectsQuery.loading || projectsQuery.loadingMore || projectsQuery.hasMore;
  const projectsComplete = projectsCurrent && !projectsIncomplete && !projectsError;
  const autoMatch = useMemo(() => matchProject(projects, names), [projects, names]);
  const autoProject = autoMatch.project;
  const cachedProject = cachedAutoId ? (projects.find((project) => project.id === cachedAutoId) ?? null) : null;
  const resolvedProject = useMemo(() => {
    if (choice === "auto") {
      if (projectsComplete) return autoMatch.ambiguous ? null : autoProject ?? cachedProject;
      return null;
    }
    if (choice === "all") return null;
    return projects.find((project) => project.id === choice) ?? null;
  }, [choice, projectsComplete, autoMatch.ambiguous, autoProject, cachedProject, projects]);
  useEffect(() => {
    // Only persist a new auto match after the whole project list is loaded
    // (both pages and no error), and drop a previously cached choice when the
    // complete list now makes the match ambiguous or the project is gone.
    if (choice !== "auto" || !projectsComplete) return;
    if (autoMatch.ambiguous || (cachedAutoId && !autoProject && !cachedProject)) {
      if (autoProjectCache.delete(scopeKey)) persistAutoProjectCache();
      return;
    }
    if (autoProject) {
      autoProjectCache.set(scopeKey, autoProject.id);
      persistAutoProjectCache();
    }
  }, [choice, projectsComplete, autoProject, autoMatch.ambiguous, scopeKey, cachedAutoId, cachedProject]);
  const projectsLoading = !ctx.server?.tokenConfigured || projectsIncomplete;
  const explicitChoice = choice !== "auto" && choice !== "all";
  // While the project list is still loading or failed, an existing confirmed
  // cache keeps the board usable; without a cache auto waits for the full list.
  const effectiveAutoId = projectsComplete
    ? autoMatch.ambiguous
      ? null
      : (autoProject?.id ?? cachedProject?.id ?? null)
    : cachedAutoId;
  const effectiveProjectId =
    explicitChoice ? choice : choice === "auto" ? effectiveAutoId : null;
  const explicitMissing =
    explicitChoice && projectsComplete && !resolvedProject;
  const projectBlocked =
    choice !== "all" &&
    (choice === "auto" ? autoMatch.ambiguous && projectsComplete || !effectiveAutoId : explicitMissing);

  const creatingRef = useRef(creating);
  creatingRef.current = creating;
  const workspaceIdRef = useRef(workspaceId);
  workspaceIdRef.current = workspaceId;

  const createProject = useCallback(async () => {
    const title = workspaceProjectName.trim();
    if (!title || creatingRef.current) return;
    const originWorkspace = workspaceId;
    onCreating(true);
    try {
      const result = await ctx.api({
        method: "POST",
        path: "/api/projects",
        body: { title, status: "planned", priority: "none" },
      });
      if (!result.ok) {
        onNotice(result.error ?? t("PaseoPanel.19"));
        return;
      }
      const created =
        result.data && typeof result.data === "object"
          ? (result.data as { id?: unknown })
          : null;
      const id = typeof created?.id === "string" ? created.id : "";
      projectsQuery.refresh();
      if (id && workspaceIdRef.current === originWorkspace) chooseScoped(id);
    } catch (cause) {
      if (workspaceIdRef.current === originWorkspace) {
        onNotice(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      onCreating(false);
    }
  }, [ctx, chooseScoped, onCreating, onNotice, projectsQuery, workspaceId, workspaceProjectName]);

  return (
    <PanelScaffold
      theme={theme}
      compact={compact}
      page={page}
      issueId={issueId}
      notice={notice}
      projects={projects}
      projectsLoading={projectsLoading}
      projectsError={projectsError}
      choice={choice}
      resolvedProject={resolvedProject}
      autoProject={autoProject}
      projectBlocked={projectBlocked}
      projectOverrideId={effectiveProjectId}
      pickerOpen={pickerOpen}
      onPickerOpenChange={onPickerOpenChange}
      onChooseProject={chooseScoped}
      onRefreshProjects={() => projectsQuery.refresh()}
      workspaceProjectName={workspaceProjectName}
      creating={creating}
      onCreateProject={() => void createProject()}
      onCloseIssue={onCloseIssue}
    />
  );
}

function PanelScaffold({
  theme,
  compact,
  page,
  issueId,
  notice,
  projects,
  projectsLoading,
  projectsError,
  choice,
  resolvedProject,
  autoProject,
  projectBlocked,
  projectOverrideId,
  pickerOpen,
  onPickerOpenChange,
  onChooseProject,
  onRefreshProjects,
  workspaceProjectName,
  creating,
  onCreateProject,
  onCloseIssue,
}: {
  theme: PluginWorkspacePanelProps["theme"];
  compact: boolean;
  page: "issues" | "issue";
  issueId: string | null;
  notice: string | null;
  projects: Project[];
  projectsLoading: boolean;
  projectsError: string | null;
  choice: ProjectChoice;
  resolvedProject: Project | null;
  autoProject: Project | null;
  projectBlocked: boolean;
  projectOverrideId: string | null;
  pickerOpen: boolean;
  onPickerOpenChange(open: boolean): void;
  onChooseProject(choice: ProjectChoice): void;
  onRefreshProjects(): void;
  workspaceProjectName: string;
  creating: boolean;
  onCreateProject(): void;
  onCloseIssue(): void;
}) {
  const ctx = useWorkbench();
  const ui = useUi(theme, compact);
  const dk = ctx.density === "dense" ? 2 : ctx.density === "compact" ? 1 : 0;
  const modalContentStyle = {
    padding: dk === 2 ? 12 : dk === 1 ? 16 : 24,
    gap: dk === 2 ? 8 : dk === 1 ? 10 : 16,
  };

  useEffect(() => {
    injectChrome(ui.c.dark, ui.c.scrollThumb, ui.c.scrollThumbHover);
  }, [ui.c.dark, ui.c.scrollThumb, ui.c.scrollThumbHover]);

  if (!ctx.loading && (!ctx.server || !ctx.server.tokenConfigured)) {
    return (
      <View style={{ flex: 1, backgroundColor: ui.c.canvas, padding: compact ? 12 : 16 }}>
        <Empty
          ui={ui}
          icon="PlugZap"
          title={t("PaseoPanel.2")}
          description={ctx.bootstrapError ?? t("PaseoPanel.3")}
        />
      </View>
    );
  }

  const allLabel = t("PaseoPanel.4");
  const label =
    choice === "all"
      ? allLabel
      : resolvedProject
        ? resolvedProject.title
        : choice === "auto"
          ? projectsLoading
            ? t("PaseoPanel.5")
            : allLabel
          : projectsLoading
            ? t("PaseoPanel.5")
            : t("PaseoPanel.103");

  const projectMissing = choice === "auto" && !projectsLoading && !autoProject;

  const projectControl = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("PaseoPanel.6", { a: label })}
      onPress={() => onPickerOpenChange(true)}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 8,
          height: 30,
          maxWidth: compact ? 130 : 180,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: ui.c.border,
          backgroundColor: ui.c.card,
        },
        pressed && ui.s.pressed,
      ]}
    >
      <Icon name="FolderKanban" size={13} color={ui.c.muted} />
      <Text numberOfLines={1} style={{ color: ui.c.fg, fontSize: 12, fontWeight: "600" }}>
        {label}
      </Text>
      <Icon name="ChevronDown" size={12} color={ui.c.muted} />
    </Pressable>
  );

  const noticeBar = notice ? (
    <View style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: ui.c.fill }}>
      <Text style={{ fontSize: 12, color: ui.c.fg }}>{notice}</Text>
    </View>
  ) : null;

  return (
    <View testID="multica" style={{ flex: 1, backgroundColor: ui.c.canvas }}>
      {noticeBar}

      {projectMissing ? (
        <View
          style={{
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 6,
            backgroundColor: ui.c.fill,
          }}
        >
          <Text numberOfLines={2} style={{ fontSize: 11, color: ui.c.muted }}>
            {workspaceProjectName ? t("PaseoPanel.7", { a: workspaceProjectName }) : t("PaseoPanel.8")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            {workspaceProjectName ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("PaseoPanel.9", { a: workspaceProjectName })}
                disabled={creating}
                onPress={onCreateProject}
              >
                <Text style={{ fontSize: 11, color: ui.c.brand, fontWeight: "600" }}>
                  {creating ? t("PaseoPanel.11") : t("PaseoPanel.10", { a: workspaceProjectName })}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("PaseoPanel.13")}
              onPress={() => onPickerOpenChange(true)}
            >
              <Text style={{ fontSize: 11, color: ui.c.brand, fontWeight: "600" }}>{t("PaseoPanel.12")}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {projectsError ? (
        <View style={{ padding: 8 }}>
          <ErrorNote ui={ui} message={projectsError} onRetry={onRefreshProjects} />
        </View>
      ) : null}

      <View style={{ flex: 1, minHeight: 0 }}>
        {!ctx.server?.tokenConfigured || projectBlocked ? (
          <View style={{ flex: 1, padding: 12, gap: 10, justifyContent: projectsLoading ? "center" : "flex-start" }}>
            {projectsLoading ? (
              <Loading />
            ) : projectsError ? (
              <ErrorNote ui={ui} message={projectsError} onRetry={onRefreshProjects} />
            ) : (
              <Empty
                ui={ui}
                icon="FolderKanban"
                title={t("PaseoPanel.103")}
                description={t("PaseoPanel.102")}
                action={
                  <View style={[ui.s.row, { gap: 8, flexWrap: "wrap", justifyContent: "center" }]}>
                    <Btn ui={ui} label={t("PaseoPanel.12")} icon="FolderKanban" onPress={() => onPickerOpenChange(true)} />
                    {workspaceProjectName ? (
                      <Btn
                        ui={ui}
                        label={creating ? t("PaseoPanel.11") : t("PaseoPanel.10", { a: workspaceProjectName })}
                        icon="Plus"
                        busy={creating}
                        onPress={onCreateProject}
                      />
                    ) : null}
                  </View>
                }
              />
            )}
          </View>
        ) : page === "issue" && issueId && !ctx.issuePopup ? (
          <IssueDetailPage
            key={`${ctx.server?.id ?? ""}:${ctx.workspaceId}:${issueId}`}
            issueId={issueId}
          />
        ) : (
          <IssuesPage
            key={`${ctx.workspaceId}:${projectOverrideId ?? "all"}`}
            hideProjectChip
            embedded
            projectOverride={projectOverrideId}
            projectControl={projectControl}
          />
        )}
      </View>

      {!projectBlocked && ctx.issuePopup && page === "issue" && issueId ? (
        <RNModal transparent visible animationType="fade" onRequestClose={onCloseIssue}>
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
              accessibilityLabel={t("PaseoPanel.69")}
              onPress={onCloseIssue}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />
            <View
              style={{
                width: "94%",
                maxWidth: 1180,
                height: "88%",
                maxHeight: 940,
                backgroundColor: ui.c.canvas,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: ui.c.border,
                overflow: "hidden",
                boxShadow: ui.c.shadowLift,
              }}
            >
              {noticeBar}
              <IssueDetailPage
                key={`${ctx.server?.id ?? ""}:${ctx.workspaceId}:${issueId}`}
                issueId={issueId}
                onClose={onCloseIssue}
              />
            </View>
          </View>
        </RNModal>
      ) : null}

      <Modal
        title={t("PaseoPanel.14")}
        icon={<Icon name="FolderKanban" size={16} color={ui.c.muted} />}
        open={pickerOpen}
        onOpenChange={onPickerOpenChange}
      >
        <Modal.Content contentContainerStyle={modalContentStyle}>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 2 }}>
            <PickerRow
              ui={ui}
              active={choice === "auto"}
              icon="Sparkles"
              label={autoProject ? t("PaseoPanel.15", { a: autoProject.title }) : t("PaseoPanel.16")}
              onPress={() => onChooseProject("auto")}
            />
            <PickerRow
              ui={ui}
              active={choice === "all"}
              icon="Layers"
              label={t("PaseoPanel.17")}
              onPress={() => onChooseProject("all")}
            />
            {projects.length > 0 ? (
              <Text style={[ui.s.label, { paddingHorizontal: 8, paddingTop: 10 }]}>{t("PaseoPanel.18")}</Text>
            ) : null}
            {projects.map((project) => (
              <PickerRow
                key={project.id}
                ui={ui}
                active={choice === project.id}
                icon="FolderKanban"
                label={project.title}
                onPress={() => onChooseProject(project.id)}
              />
            ))}
          </ScrollView>
        </Modal.Content>
      </Modal>
    </View>
  );
}

function PickerRow({
  ui,
  active,
  icon,
  label,
  onPress,
}: {
  ui: ReturnType<typeof useUi>;
  active: boolean;
  icon: string;
  label: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [ui.s.menuItem, active && ui.s.hoverSurface, pressed && ui.s.pressed]}
    >
      <Icon name={icon} size={14} color={active ? ui.c.fg : ui.c.muted} />
      <Text
        numberOfLines={1}
        style={{ flex: 1, fontSize: 14, color: ui.c.fg, fontWeight: active ? "600" : "400" }}
      >
        {label}
      </Text>
      {active ? <Icon name="Check" size={14} color={ui.c.brand} /> : null}
    </Pressable>
  );
}

export const multicaBoardPanel = {
  id: PANEL_ID,
  title: "Multica",
  locations: ["workspace", "explorer"] as const,
  Component: MulticaBoardPanel,
};
