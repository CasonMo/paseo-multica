import { t } from "../i18n/i18n";
import { Icon, Loading, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Btn, Card, Empty, ErrorNote, injectChrome, useUi } from "../ui/bits";
import { useWorkbench } from "./context";
import { initials } from "../data/model";
import { Navigation } from "./Nav";
import { Desk } from "../features/workbench/Desk";
import { AutomationPage, type Filter } from "../features/team/Automation";
import { ChatPage } from "../features/chat/ChatPage";
import { InboxPage } from "../features/workbench/Inbox";
import { IssueDetailPage } from "../features/issues/IssueDetail";
import { CreateIssueModal } from "../features/issues/IssueCreate";
import { IssuesPage } from "../features/issues/Issues";
import { LabelsPage } from "../features/settings/Labels";
import { DocsPage } from "../features/docs/DocsPage";
import { OverviewPage } from "../features/insights/Overview";
import { ProjectsPage } from "../features/projects/Projects";
import { SettingsPage, type SettingsTab } from "../features/settings/Settings";
import { TeamPage, type Tab } from "../features/team/Team";
import { WorkflowsPage } from "../features/team/Workflows";

export function Shell({ detail, onClose }: { detail: string | null; onClose(): void }) {
  const ctx = useWorkbench();
  const { theme, compact, page, params, navigate, server, workspaces, workspaceId } = ctx;
  const ui = useUi(theme, compact);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [issueCreateOpen, setIssueCreateOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const showDetail = !!detail && !!server?.tokenConfigured && !!ctx.user && !!workspaceId;
  const hideList = showDetail && (expanded || ctx.stacked);
  const nav = <Navigation onWorkspacePicker={() => setPickerOpen(true)} onCreate={() => setCreateOpen(true)} />;
  useEffect(() => setExpanded(false), [detail]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    injectChrome(ui.c.dark, ui.c.brand);
  }, [ui.c.dark, ui.c.brand]);

  const switchWorkspace = async (id: string) => {
    setPickerOpen(false);
    if (id === workspaceId) return;
    setBusy(true);
    await ctx.selectWorkspace(id);
    setBusy(false);
  };

  return (
    <View testID="multica" style={{ flex: 1, flexDirection: compact ? "column" : "row", position: "relative", backgroundColor: ui.c.canvas }}>
      {!compact && !hideList ? nav : null}
      <View style={{ flex: 1, minWidth: 0, display: hideList ? "none" : "flex" }}>
        {ctx.offline && page !== "settings" ? (
          <View style={[ui.s.row, { gap: 8, paddingHorizontal: compact ? 12 : 18, paddingVertical: 7,
            backgroundColor: `${ui.c.warning}18`, borderBottomWidth: 1, borderBottomColor: `${ui.c.warning}44` }]}>
            <Icon name="WifiOff" size={14} color={ui.c.warning} />
            <Text style={[ui.s.tiny, ui.s.grow]}>{t("Shell.offline")}</Text>
            <Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={ctx.refresh} />
          </View>
        ) : null}
        <View style={{ flex: 1, minHeight: 0 }}>
        {page !== "settings" && !server && ctx.loading ? <Loading />
        : page !== "settings" && !server?.tokenConfigured ? <SettingsPage initialTab="connection" />
        : page !== "settings" && !ctx.user ? (
          <NoConnection loading={ctx.loading} error={ctx.bootstrapError} onSetup={() => navigate("settings")} />
        ) : page !== "settings" && !workspaceId ? (
          <Empty ui={ui} icon="Layers" title={t("Shell.2")} description={t("Shell.3")}
            action={<Btn ui={ui} label={t("Shell.6")} onPress={() => navigate("settings")} />} />
        ) : page === "home" ? (
          <Desk />
        ) : page === "overview" ? (
          <OverviewPage />
        ) : page === "issues" ? (
          <IssuesPage />
        ) : page === "issue" ? (
          <IssueDetailPage key={params.id} issueId={params.id ?? ""} embedded={ctx.stacked} onClose={() => navigate("issues")} />
        ) : page === "docs" ? (
          <DocsPage docId={params.id} folderId={params.folderId} edit={params.edit} />
        ) : page === "projects" ? (
          <ProjectsPage />
        ) : page === "inbox" ? (
          <InboxPage />
        ) : page === "labels" ? (
          <LabelsPage />
        ) : page === "workflows" ? (
          <WorkflowsPage />
        ) : page === "team" ? (
          <TeamPage key={params.tab ?? "agents"} initialTab={params.tab as Tab} />
        ) : page === "chat" ? (
          <ChatPage sessionId={params.sessionId} agentId={params.agentId} />
        ) : page === "autopilot" ? (
          <AutomationPage key={params.filter ?? "all"} initialFilter={params.filter as Filter} />
        ) : (
          <SettingsPage key={params.tab ?? "connection"} initialTab={params.tab as SettingsTab} />
        )}
        </View>
      </View>

      {showDetail ? (
        <View style={[hideList ? { flex: 1 } : { width: "49%", minWidth: 380 }, { borderLeftWidth: hideList ? 0 : 1, borderColor: ui.c.border }]}>
          <IssueDetailPage key={detail} issueId={detail} embedded={!hideList || ctx.stacked} onClose={onClose}
            onExpand={!ctx.stacked ? () => setExpanded(value => !value) : undefined} />
        </View>
      ) : null}
      {compact && !showDetail ? nav : null}
      <Modal
        title={t("Nav.9")}
        icon={<Icon name="Layers" size={16} color={ui.c.muted} />}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
      >
        <Modal.Content>
          <View style={{ gap: 8 }}>
            {workspaces.length === 0 ? (
              <Empty ui={ui} icon="Layers" title={t("Shell.2")} description={t("Shell.3")} />
            ) : (
              workspaces.map((workspace) => {
                const active = workspace.id === workspaceId;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={workspace.id}
                    accessibilityLabel={t("Shell.4", { a: workspace.name })}
                    accessibilityState={{ selected: active }}
                    onPress={() => void switchWorkspace(workspace.id)}
                    style={({ pressed }) => [
                      {
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        padding: 12,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: active ? ui.c.accent : ui.c.border,
                        backgroundColor: active ? ui.c.surface2 : ui.c.surface0,
                      },
                      pressed && ui.s.pressed,
                    ]}
                  >
                    <View
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: ui.c.surface2,
                      }}
                    >
                      <Text style={{ color: ui.c.fg, fontWeight: "700", fontSize: 12 }}>
                        {initials(workspace.name)}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[ui.s.body, { fontWeight: "600" }]}>{workspace.name}</Text>
                      <Text style={ui.s.tiny}>
                        {workspace.slug}
                        {workspace.issue_prefix ? ` · ${workspace.issue_prefix}` : ""}
                      </Text>
                    </View>
                    {active ? <Icon name="Check" size={16} color={ui.c.accent} /> : null}
                  </Pressable>
                );
              })
            )}
            <View style={{ marginTop: 4 }}>
              <Btn
                ui={ui}
                label={busy ? t("Shell.5") : t("Shell.6")}
                icon="Plug"
                onPress={() => {
                  setPickerOpen(false);
                  navigate("settings");
                }}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
      <Modal
        title={t("Nav.10")}
        icon={<Icon name="Plus" size={16} color={ui.c.muted} />}
        open={createOpen}
        onOpenChange={setCreateOpen}
      >
        <Modal.Content>
          <View style={{ gap: 4 }}>
            {[
              { key: "issue", label: t("CreateIssue.manualTitle"), icon: "ListTodo", run: () => setIssueCreateOpen(true) },
              { key: "project", label: t("Nav.34"), icon: "FolderKanban", run: () => navigate("projects", { create: "1" }) },
              { key: "doc", label: t("Docs.2"), icon: "FilePlus", run: () => navigate("docs", { create: "doc" }) },
              { key: "agent", label: t("TeamCreate.3"), icon: "Bot", run: () => navigate("team", { tab: "agents", create: "agent" }) },
            ].map(item => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => { setCreateOpen(false); item.run(); }}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  ui.s.menuItem,
                  { minHeight: compact ? 44 : 40, gap: 10 },
                  hovered && { backgroundColor: ui.c.fillHover },
                  pressed && ui.s.pressed,
                ]}
              >
                <Icon name={item.icon} size={16} color={ui.c.accent} />
                <Text style={ui.s.body}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </Modal.Content>
      </Modal>
      <CreateIssueModal
        open={issueCreateOpen}
        onClose={() => setIssueCreateOpen(false)}
        onCreated={issue => {
          setIssueCreateOpen(false);
          if (issue?.id) navigate("issue", { id: issue.id });
        }}
      />
    </View>
  );
}

function NoConnection({
  loading,
  error,
  onSetup,
}: {
  loading: boolean;
  error: string | null;
  onSetup: () => void;
}) {
  const { theme, compact } = useWorkbench();
  const ui = useUi(theme, compact);
  if (loading) return <Loading />;
  return (
    <ScrollView contentContainerStyle={{ padding: compact ? 16 : 28 }}>
      <Card ui={ui} style={{ padding: compact ? 18 : 26, gap: 12, alignItems: "flex-start" }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: ui.c.surface2,
          }}
        >
          <Icon name="PlugZap" size={22} color={ui.c.accent} />
        </View>
        <Text style={{ color: ui.c.fg, fontSize: 18, fontWeight: "700" }}>{t("Shell.7")}</Text>
        <Text style={ui.s.muted}>
          {t("Shell.8")}
        </Text>
        {error ? <ErrorNote ui={ui} message={error} /> : null}
        <Btn ui={ui} label={t("Shell.9")} icon="ArrowRight" tone="primary" onPress={onSetup} />
      </Card>
    </ScrollView>
  );
}
