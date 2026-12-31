import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { ProjectDetail, Progress, projectLead } from "./ProjectDetail";
import { projectChanges, projectCounts, projectForDetail, projectLeadKey, projectLocks, type Member, type ProjectDetails as Project } from "./project";
import { validDay } from "../issues/views/view";
import { asList, usePagedQuery, useQuery } from "../../data/api";
import { Avatar, Btn, Card, Chips, Empty, ErrorNote, Field, LoadingRow, LoadMore, nearBottom, Select, useUi } from "../../ui/bits";
import { DateSelect } from "../../ui/DateSelect";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { projectStatusMeta, type Agent } from "../../data/model";

type StatusFilter = "all" | "planned" | "in_progress" | "paused" | "completed" | "cancelled" | "archived";

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "ApiExplorer.4" },
  { value: "planned", label: "model.1" },
  { value: "in_progress", label: "Execution.60" },
  { value: "paused", label: "Nav.43" },
  { value: "completed", label: "AgentDetail.6" },
  { value: "cancelled", label: "AgentDetail.9" },
  { value: "archived", label: "AgentDetail.28" },
];

const EDIT_STATUS: { value: string; label: string }[] = [
  { value: "planned", label: "model.1" },
  { value: "in_progress", label: "Execution.60" },
  { value: "paused", label: "Nav.43" },
  { value: "completed", label: "AgentDetail.6" },
  { value: "cancelled", label: "AgentDetail.9" },
];

const EDIT_PRIORITY: { value: string; label: string }[] = [
  { value: "none", label: "model.20" },
  { value: "low", label: "model.19" },
  { value: "medium", label: "model.18" },
  { value: "high", label: "model.17" },
  { value: "urgent", label: "model.16" },
];

export function ProjectsPage() {
  const { theme, compact, api, scopeKey, workspaceId, navigate, toast, params } = useWorkbench();
  const ui = useUi(theme, compact);
  const key = scopeKey;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  useEffect(() => {
    if (params.create !== "1") return;
    setEditing(null);
    setFormOpen(true);
    const { create: _create, ...rest } = params;
    navigate("projects", rest);
  }, [params.create]);
  const activeId = /^[\w-]+$/.test(params.id ?? "") ? params.id : null;
  const detail = useQuery(api, activeId ? `/api/projects/${activeId}` : null, {
    select: data => projectForDetail(data, activeId, workspaceId),
  }, key);

  const projectsQuery = usePagedQuery<Project>(
    api,
    "/api/projects",
    { query: {
      include_archived: true,
      archived: status === "archived" ? "only" : undefined,
      status: status === "all" || status === "archived" ? undefined : status,
    }, pageSize: 30 },
    key,
    "projects",
  );
  const membersQuery = useQuery(api, workspaceId ? `/api/workspaces/${workspaceId}/members` : null,
    { select: data => asList<Member>(data, "members") }, key);
  const agentsQuery = useQuery(api, "/api/agents", { select: data => asList<Agent>(data, "agents") }, key);
  const members = membersQuery.data ?? [];
  const agents = agentsQuery.data ?? [];
  const list = projectsQuery.items;
  const archivedCount = list.filter(project => project.archived_at).length;
  const needle = search.trim().toLowerCase();
  const filtered = list.filter(project => {
    if ((status === "archived") !== !!project.archived_at) return false;
    if (status !== "all" && status !== "archived" && (project.status ?? "planned") !== status) return false;
    return !needle || `${project.title} ${project.description ?? ""}`.toLowerCase().includes(needle);
  });
  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const directoryError = membersQuery.error || agentsQuery.error;
  return (
    <View style={ui.s.grow}>
      {directoryError ? <ErrorNote ui={ui} message={directoryError} onRetry={() => {
        membersQuery.refresh();
        agentsQuery.refresh();
      }} /> : null}
      {activeId ? (
        <ProjectDetail key={detail.data?.id} ui={ui} query={detail} members={members} agents={agents}
          onEdit={project => { setEditing(project); setFormOpen(true); }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: compact ? 12 : 18, gap: 12, paddingBottom: 48 }}
          onScroll={(event) => {
            if (nearBottom(event)) projectsQuery.loadMore();
          }}
          scrollEventThrottle={200}
        >
          <View style={[ui.s.row, { gap: 10 }]}>
            <View style={ui.s.grow}>
              <Text style={[ui.s.title, { fontSize: compact ? 18 : 21 }]}>{t("Nav.3")}</Text>
              <Text style={ui.s.muted}>
                {t("Inbox.40")} {list.length - archivedCount} {t("Projects.27")}
                {archivedCount > 0 ? t("Projects.28", { a: archivedCount }) : ""} {t("Projects.29")}
              </Text>
            </View>
            <Btn ui={ui} label={t("Nav.10")} icon="Plus" tone="primary" onPress={openCreate} />
          </View>

          <View
            style={[
              ui.s.row,
              {
                gap: 7,
                paddingHorizontal: 11,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: ui.c.border,
                backgroundColor: ui.c.surface1,
                minHeight: 38,
              },
            ]}
          >
            <Icon name="Search" size={15} color={ui.c.muted} />
            <TextInput
              value={search}
              maxLength={200}
              onChangeText={setSearch}
              placeholder={t("Projects.31")}
              placeholderTextColor={ui.c.muted}
              style={{ flex: 1, color: ui.c.fg, fontSize: 13, paddingVertical: 8 }}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {search ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("ApiExplorer.3")}
                onPress={() => setSearch("")}
                style={({ pressed }) => pressed && ui.s.pressed}
              >
                <Icon name="X" size={14} color={ui.c.muted} />
              </Pressable>
            ) : null}
          </View>

          <Chips<StatusFilter> ui={ui} options={STATUS_OPTIONS.map((option) => ({ ...option, label: t(option.label) }))} value={status} onChange={setStatus} />

          {projectsQuery.loading && list.length === 0 ? (
            <Card ui={ui}>
              <LoadingRow ui={ui} />
            </Card>
          ) : projectsQuery.error ? (
            <Card ui={ui}>
              <ErrorNote ui={ui} message={projectsQuery.error} onRetry={projectsQuery.refresh} />
            </Card>
          ) : filtered.length === 0 ? (
            <Card ui={ui}>
              <Empty
                ui={ui}
                icon="FolderKanban"
                title={needle || status !== "all" ? t("Projects.33") : t("Projects.34")}
                description={t("Projects.35")}
                action={<Btn ui={ui} label={t("Nav.34")} icon="Plus" tone="primary" onPress={openCreate} />}
              />
            </Card>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {filtered.map((project) => (
                <ProjectCard
                  key={project.id}
                  ui={ui}
                  project={project}
                  lead={projectLead(project, members, agents)}
                  compact={compact}
                  onPress={() => navigate("projects", { id: project.id })}
                />
              ))}
            </View>
          )}
          <LoadMore
            ui={ui}
            loaded={list.length}
            total={projectsQuery.total}
            hasMore={projectsQuery.hasMore}
            loadingMore={projectsQuery.loadingMore}
            loading={projectsQuery.loading}
            onLoadMore={projectsQuery.loadMore}
          />
        </ScrollView>
      )}
      <ProjectFormModal
        members={members}
        agents={agents}
        open={formOpen && (editing ? editing.id === detail.data?.id : !activeId)}
        project={editing}
        onClose={() => setFormOpen(false)}
        onSaved={(saved) => {
          setFormOpen(false);

          if (saved?.id && saved.id !== activeId) navigate("projects", { id: saved.id });
        }}
        toast={toast}
      />
    </View>
  );
}

function ProjectCard({
  ui,
  project,
  lead,
  compact,
  onPress,
}: {
  ui: ReturnType<typeof useUi>;
  project: Project;
  lead: { name: string; avatarUrl: string | null } | null;
  compact: boolean;
  onPress(): void;
}) {
  const meta = projectStatusMeta(project.status);
  const counts = projectCounts(project);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("Projects.61", { a: project.title })}
      onPress={onPress}
      style={({ pressed }) => [
        ui.s.card,
        {
          padding: compact ? 12 : 14,
          gap: 10,
          width: compact ? "100%" : 268,
          flexGrow: 1,
          flexBasis: compact ? undefined : 268,
          maxWidth: compact ? undefined : 420,
        },
        pressed && ui.s.pressed,
      ]}
    >
      <View style={[ui.s.rowTop, { gap: 10 }]}>
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 9,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: `${ui.c.accent}1f`,
          }}
        >
          <Icon name="FolderKanban" size={17} color={ui.c.accent} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={2} style={[ui.s.body, { fontWeight: "700" }]}>
            {project.title}
          </Text>
          <Text style={ui.s.tiny}>
            {project.archived_at ? t("AgentDetail.28") : meta.label}
            {project.due_date ? t("Projects.63", { a: project.due_date }) : ""}
          </Text>
        </View>
      </View>
      {project.description ? (
        <Text numberOfLines={2} style={ui.s.muted}>
          {plainText(project.description)}
        </Text>
      ) : null}
      <Progress ui={ui} {...counts} />
      <View style={[ui.s.row, { justifyContent: "space-between" }]}>
        {lead ? (
          <View style={[ui.s.row, { gap: 5 }]}>
            <Avatar ui={ui} name={lead.name} url={lead.avatarUrl} size={18} />
            <Text style={ui.s.tiny}>{lead.name}</Text>
          </View>
        ) : (
          <Text style={ui.s.tiny}>{t("Projects.64")}</Text>
        )}
        <Text style={ui.s.tiny}>
          {t("Projects.completion", { a: counts.completed, b: counts.scope })}
        </Text>
      </View>
    </Pressable>
  );
}

function plainText(value: string): string {
  return value
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[#>*_`~-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function ProjectFormModal({
  members,
  agents,
  open,
  project,
  onClose,
  onSaved,
  toast,
}: {
  members: Member[];
  agents: Agent[];
  open: boolean;
  project: Project | null;
  onClose(): void;
  onSaved(project: Project | null): void;
  toast: ReturnType<typeof useWorkbench>["toast"];
}) {
  const { theme, compact, api } = useWorkbench();
  const ui = useUi(theme, compact);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("planned");
  const [priority, setPriority] = useState("none");
  const [dueDate, setDueDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [leadId, setLeadId] = useState("");
  const [busy, setBusy] = useState(false);
  const [visibility, setVisibility] = useState<"workspace" | "private">("workspace");
  const currentLead = projectLeadKey(project);
  const locked = projectLocks(project);

  useEffect(() => {
    if (!open) return;
    setTitle(project?.title ?? "");
    setDescription(project?.description ?? "");
    setStatus(project?.status ?? "planned");
    setPriority(project?.priority ?? "none");
    setDueDate(project?.due_date ?? "");
    setStartDate(project?.start_date ?? "");
    setLeadId(currentLead);
    setVisibility(project?.visibility ?? "workspace");
  }, [open, project, currentLead]);

  const submit = async () => {
    if (!locked.title && !title.trim()) {
      toast.error(t("Projects.66"));
      return;
    }
    const start = locked.start ? "" : startDate.trim();
    const due = locked.due ? "" : dueDate.trim();
    if ((start && !validDay(start)) || (due && !validDay(due)) || (start && due && start > due)) {
      toast.error(t("Projects.badDates"));
      return;
    }
    const body = projectChanges(project, { title, description, status, priority, start, due, visibility, leadId });
    if (!Object.keys(body).length) return onClose();
    setBusy(true);
    const result = project
      ? await api({ method: "PUT", path: `/api/projects/${project.id}`, body })
      : await api({ method: "POST", path: "/api/projects", body });
    setBusy(false);
    if (result.ok) {
      toast.show(project ? t("Projects.67") : t("Projects.68"), { variant: "success" });
      const saved = result.data && typeof result.data === "object" ? (result.data as Project) : null;
      onSaved(saved);
    } else toast.error(result.error ?? t("AgentDetail.64"));
  };

  return (
    <Modal
      title={project ? t("Projects.39") : t("Nav.34")}
      icon={<Icon name={project ? "Pencil" : "FolderKanban"} size={16} color={ui.c.muted} />}
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12 }}>
          {Object.values(locked).some(Boolean) ? <Text style={ui.s.muted}>{t("Projects.redactedFields")}</Text> : null}
          {!locked.title ? <Field ui={ui} label={t("Projects.72")} value={title} onChangeText={setTitle} placeholder={t("Projects.73")} autoFocus /> : null}
          {!locked.description ? <Field
            ui={ui}
            label={t("AgentDetail.97")}
            value={description}
            onChangeText={setDescription}
            placeholder={t("Projects.75")}
            multiline
          /> : null}
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("IssueDetail.65")}</Text>
            <Select ui={ui} options={EDIT_STATUS.map((option) => ({ ...option, label: t(option.label) }))} value={status} onChange={setStatus} searchable={false} disabled={locked.status} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("IssueDetail.66")}</Text>
            <Select ui={ui} options={EDIT_PRIORITY.map((option) => ({ ...option, label: t(option.label) }))} value={priority} onChange={setPriority} searchable={false} disabled={locked.priority} />
          </View>
          {!project ? (
            <Chips<"workspace" | "private"> ui={ui} value={visibility} onChange={setVisibility} options={[
              { value: "workspace", label: t("Nav.47") }, { value: "private", label: t("RuntimeDetail.5") },
            ]} />
          ) : null}
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("model.8")}</Text>
            <Select
              ui={ui}
              value={leadId}
              disabled={locked.lead}
              placeholder={leadId ? t("AgentDetail.57") : t("Projects.64")}
              onChange={setLeadId}
              options={[
                { value: "", label: t("Projects.64"), icon: "UserMinus" },
                ...members.filter(member => member.user_id && member.role !== "guest").map(member => ({
                  value: `member:${member.user_id}`, label: member.name || member.email || t("Execution.11"), icon: "User",
                })),
                ...agents.map(agent => ({ value: `agent:${agent.id}`, label: agent.name, icon: "Bot" })),
              ]}
            />
          </View>
          <View style={[ui.s.row, { gap: 10 }]}>
            {!locked.start ? <View style={{ flex: 1 }}>
              <DateSelect ui={ui} label={t("Projects.78")} value={startDate} onChange={setStartDate} />
            </View> : null}
            {!locked.due ? <View style={{ flex: 1 }}>
              <DateSelect ui={ui} label={t("Projects.79")} value={dueDate} onChange={setDueDate} />
            </View> : null}
          </View>
          <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8, paddingTop: 4 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
            <Btn ui={ui} label={project ? t("AgentDetail.72") : t("Projects.82")} icon="Check" tone="primary" busy={busy} onPress={() => void submit()} />
          </View>
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}
