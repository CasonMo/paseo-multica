import { t, errorMessage, localizeError, useLocaleOverride, setLocaleOverride, type LocaleOverride } from "../../i18n/i18n";
import { Icon, Modal, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Confirm } from "../team/Controls";
import { LocalRuntime } from "../runtime/LocalRuntime";
import { IssueSettings } from "./IssueSettings";
import { Integrations } from "./Integrations";
import { API_ROUTES, routeVisible } from "../../../shared/routes";
import { PLUGIN_VERSION } from "../../../shared/version";
import {
  OFFICIAL_BASE_URL,
  OFFICIAL_WEB_URL,
  connectionsActivateRpc,
  connectionsRemoveRpc,
  connectionsSaveRpc,
  connectionsTestRpc,
  preferencesSaveRpc,
  type ConnectionTestOutput,
  type ServerView,
} from "../../../shared/contracts/rpc";
import { Avatar, Btn, Card, Chips, Divider, Empty, ErrorNote, Field, Tag, useUi , Select } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { useKeyboardInset } from "../../platform/use-keyboard-inset";
import { relTime } from "../../data/model";
import { AccountSettings, WorkspaceMembersSettings } from "./SettingsSections";
import { ApiExplorerPage } from "./ApiExplorer";
import { openExternalUrl } from "@getpaseo/plugin/client";

export type SettingsTab = "connection" | "workspace" | "account" | "api" | "runtime" | "apps" | "fields";

function displayServerName(item: ServerView) {
  if (item.isOfficial && (item.name === "Multica" || item.name === "Multica 官方云" || item.name === "Multica official cloud")) {
    return t("Settings.48");
  }
  if (item.name === "Environment server" || item.name === "环境变量服务器") return t("Settings.envServer");
  return item.name;
}

export function SettingsPage({ initialTab }: { initialTab?: SettingsTab }) {
  const ctx = useWorkbench();
  const { theme, compact, connections, server, servers, user, workspaces, workspaceId, toast, locale } = ctx;
  const override = useLocaleOverride();
  const ui = useUi(theme, compact);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardInset = useKeyboardInset(rootRef);
  const saveRpc = useRpc(connectionsSaveRpc);
  const removeRpc = useRpc(connectionsRemoveRpc);
  const activateRpc = useRpc(connectionsActivateRpc);
  const testRpc = useRpc(connectionsTestRpc);
  const prefRpc = useRpc(preferencesSaveRpc);

  const [tab, setTab] = useState<SettingsTab>(initialTab ?? "connection");
  const [editing, setEditing] = useState<ServerView | "new" | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<ServerView | null>(null);
  const [allowInternalBusy, setAllowInternalBusy] = useState(false);

  const afterChange = async (message?: string) => {
    await ctx.reloadBootstrap();
    await ctx.reloadConnections();
    ctx.refresh();
    if (message) toast.show(message, { variant: "success" });
  };

  const activate = async (item: ServerView) => {
    setBusyId(item.id);
    try {
      await activateRpc({ id: item.id });
      await afterChange(t("context.2", { a: displayServerName(item) }));
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: ServerView) => {
    setConfirmRemove(null);
    setBusyId(item.id);
    try {
      await removeRpc({ id: item.id });
      await afterChange(t("Settings.2"));
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const internalLabel = t(server?.allowInternal ? "Settings.internalOff" : "Settings.internalOn");
  const toggleInternal = async () => {
    if (!server || allowInternalBusy) return;
    setAllowInternalBusy(true);
    try {
      await prefRpc({ serverId: server.id, connectionVersion: server.updatedAt, allowInternal: !server.allowInternal });
      await ctx.reloadConnections();
      toast.show(server.allowInternal ? t("Settings.3") : t("Settings.4"), { variant: "success" });
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setAllowInternalBusy(false);
    }
  };

  return (
    <View
      ref={rootRef}
      style={[{ flex: 1 }, keyboardInset > 0 ? { marginBottom: keyboardInset } : null]}
    >
      <View style={{ paddingHorizontal: compact ? 12 : 20, paddingTop: compact ? 12 : 20, gap: 14 }}>
        <View>
          <Text style={ui.s.title}>{t("Nav.15")}</Text>
          <Text style={ui.s.muted}>{t("Settings.6")}{PLUGIN_VERSION} · {locale}</Text>
        </View>

        {ctx.bootstrapError && (server || !connections) ? <ErrorNote ui={ui} message={ctx.bootstrapError} onRetry={() => void ctx.reloadBootstrap()} /> : null}

        <Chips
          ui={ui}
          options={[
            { value: "connection", label: t("Settings.7"), icon: "Plug" },
            { value: "workspace", label: t("Nav.47"), icon: "Users" },
            { value: "fields", label: t("Fields.title"), icon: "ListChecks" },
            { value: "apps", label: t("Data.apps"), icon: "Blocks" },
            { value: "runtime", label: t("Data.local"), icon: "Monitor" },
            { value: "api", label: t("Nav.48"), icon: "Terminal" },
            { value: "account", label: t("Nav.16"), icon: "User" },
          ] as const}
          value={tab}
          onChange={(next) => setTab(next as typeof tab)}
        />
        <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
          <Text style={ui.s.label}>{t("Settings.68")}</Text>
          <Chips
            ui={ui}
            options={[
              { value: "auto", label: t("Settings.69") },
              { value: "en", label: t("Settings.70") },
              { value: "zh-CN", label: t("Settings.71") },
            ] as const}
            value={override}
            onChange={(next) => setLocaleOverride(next as LocaleOverride)}
          />
        </View>
      </View>

      {tab === "api" ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          <ApiExplorerPage />
        </View>
      ) : (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: compact ? 12 : 20, paddingTop: 14, gap: 14 }}>

      {tab === "connection" ? (
      <Card ui={ui} style={{ gap: 10 }}>
        <View style={[ui.s.row, { justifyContent: "space-between" }]}>
          <View style={{ gap: 2 }}>
            <Text style={ui.s.h2}>{t("Nav.46")}</Text>
            <Text style={ui.s.tiny}>{t("Settings.12")}</Text>
          </View>
          <Btn ui={ui} label={t("IssueDetail.51")} icon="Plus" tone="primary" onPress={() => setEditing("new")} />
        </View>

        {servers.length === 0 ? (
          <Empty
            ui={ui}
            icon="ServerOff"
            title={t("Settings.14")}
            description={t("Settings.15")}
            action={<Btn ui={ui} label={t("Settings.16")} icon="Cloud" tone="primary" onPress={() => setEditing("new")} />}
          />
        ) : (
          servers.map((item) => {
            const active = item.id === (connections?.activeServerId ?? "");
            return (
              <View
                key={item.id}
                style={{
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: active ? `${ui.c.accent}77` : ui.c.border,
                  backgroundColor: active ? `${ui.c.accent}0d` : ui.c.surface0,
                  padding: 11,
                  gap: 8,
                }}
              >
                <View style={[ui.s.rowTop, { gap: 9 }]}>
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 9,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: active ? ui.c.accent : ui.c.surface2,
                    }}
                  >
                    <Icon name={item.isOfficial ? "Cloud" : "Server"} size={16} color={active ? ui.c.accentFg : ui.c.muted} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={[ui.s.row, { gap: 6 }]}>
                      <Text numberOfLines={1} style={[ui.s.body, { fontWeight: "700" }]}>
                        {displayServerName(item)}
                      </Text>
                      {active ? <Tag ui={ui} label={t("Settings.17")} tone="success" /> : null}
                      {item.isOfficial ? <Tag ui={ui} label={t("Settings.18")} tone="accent" /> : null}
                    </View>
                    <Text numberOfLines={1} style={[ui.s.tiny, { fontFamily: "Menlo" }]}>
                      {item.baseUrl}
                    </Text>
                    <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
                      <Text style={ui.s.tiny}>
                        {item.tokenConfigured ? `Key ${item.tokenMasked}` : t("Settings.19")}
                      </Text>
                      {item.workspaceSlug ? <Text style={ui.s.tiny}>{t("Nav.47")} {item.workspaceSlug}</Text> : null}
                      <Text style={ui.s.tiny}>{t("Projects.48")} {relTime(item.updatedAt)}</Text>
                    </View>
                  </View>
                </View>
                <View style={[ui.s.row, { gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }]}>
                  {!active ? (
                    <Btn ui={ui} label={t("Settings.22")} busy={busyId === item.id} onPress={() => void activate(item)} />
                  ) : null}
                  <Btn ui={ui} label={t("AgentDetail.33")} icon="Pencil" onPress={() => setEditing(item)} />
                  <Btn ui={ui} label={t("SquadDetail.21")} icon="Trash2" tone="danger" onPress={() => setConfirmRemove(item)} />
                </View>
              </View>
            );
          })
        )}
      </Card>
      ) : null}

      {tab === "workspace" ? (
      <>
      {server ? (
        <Card ui={ui} style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Text style={ui.s.h2}>{t("Nav.47")}</Text>
            <Text style={ui.s.tiny}>{t("Settings.26")}</Text>
          </View>
          {workspaces.length === 0 ? (
            <Empty ui={ui} icon="Layers" title={t("Shell.2")} description={t("Settings.28")} />
          ) : (
            <View style={{ gap: 6 }}>
              {workspaces.map((workspace) => {
                const active = workspace.id === workspaceId;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={workspace.id}
                    onPress={() => !active && void ctx.selectWorkspace(workspace.id)}
                    style={({ pressed }) => [
                      ui.s.row,
                      {
                        gap: 9,
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: active ? ui.c.accent : ui.c.border,
                        backgroundColor: active ? `${ui.c.accent}0d` : ui.c.surface0,
                      },
                      pressed && ui.s.pressed,
                    ]}
                  >
                    <Avatar ui={ui} name={workspace.name} url={workspace.avatar_url} size={28} />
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
              })}
            </View>
          )}
        </Card>
      ) : null}
      <WorkspaceMembersSettings />
      </>
      ) : null}

      {tab === "account" ? user ? <AccountSettings /> : <Empty ui={ui} icon="Plug" title={t("Nav.46")} /> : null}
      {tab === "runtime" ? <LocalRuntime /> : null}
      {tab === "apps" ? <Integrations /> : null}
      {tab === "fields" ? user && workspaceId ? <IssueSettings /> : <Empty ui={ui} icon="Layers" title={t("Shell.2")} /> : null}

      {tab === "connection" ? (
      <>
      <Card ui={ui} style={{ gap: 10 }}>
        <Text style={ui.s.h2}>{t("Data.features")}</Text>
        <Text style={ui.s.muted}>{ctx.capabilities?.version ?? t(ctx.capabilities?.available ? "Data.unversioned" : "Data.unknown")}</Text>
        <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
          {Object.entries(ctx.capabilities?.features ?? {}).map(([key, enabled]) =>
            <Tag key={key} ui={ui} icon={enabled ? "Check" : "Minus"} label={t("Data." + key)} tone={enabled ? "success" : "muted"} />)}
        </View>
        <Divider ui={ui} />
        <Text style={ui.s.h2}>{t("Settings.29")}</Text>
        <View style={[ui.s.row, { gap: 10, paddingVertical: 4, flexWrap: "wrap" }]}>
          <Icon name="ShieldAlert" size={17} color={server?.allowInternal ? ui.c.warning : ui.c.muted} />
          <View style={{ flex: 1, minWidth: 140, gap: 2 }}>
            <Text style={[ui.s.body, { fontWeight: "600" }]}>{t("Settings.30")} · {t(server?.allowInternal ? "AgentDetail.47" : "AgentDetail.48")}</Text>
            <Text style={ui.s.tiny}>{t("Settings.31")}</Text>
          </View>
          <Confirm ui={ui} label={internalLabel} busy={allowInternalBusy} disabled={!server || ctx.loading}
            message={t("Settings.internalConfirm", { a: server?.name ?? "", b: internalLabel })} onPress={toggleInternal} />
        </View>
        <Divider ui={ui} />
        <View style={{ gap: 4 }}>
          <Text style={ui.s.tiny}>{t("Settings.32")}</Text>
          <Text selectable style={[ui.s.tiny, { fontFamily: "Menlo" }]}>
            {connections?.storePath ?? "—"}
          </Text>
          <Btn
            ui={ui}
            label={t("Settings.33")}
            icon="Copy"
            onPress={async () => {
              if (!connections?.storePath) return;
              await copyText(connections.storePath);
              toast.show(t("Settings.34"), { variant: "success" });
            }}
          />
        </View>
      </Card>

      <Card ui={ui} style={{ gap: 8 }}>
        <Text style={ui.s.h2}>{t("Settings.35")}</Text>
        <Text style={ui.s.muted}>
          {t("Settings.36")}
        </Text>
        {user ? (
          <View style={[ui.s.row, { gap: 8, paddingVertical: 4 }]}>
            <Avatar ui={ui} name={user.name} url={user.avatar_url} size={26} />
            <View style={{ flex: 1 }}>
              <Text style={ui.s.body}>{user.name}</Text>
              <Text style={ui.s.tiny}>{user.email}</Text>
            </View>
          </View>
        ) : null}
        <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
          <Btn ui={ui} label={t("Settings.37")} icon="Globe" onPress={() => void openExternalUrl(OFFICIAL_WEB_URL)} />
          <Btn ui={ui} label={t("Settings.38")} icon="BookOpen" onPress={() => void openExternalUrl(`${OFFICIAL_WEB_URL}/docs`)} />
          <Btn ui={ui} label={t("Settings.39")} icon="Terminal" onPress={() => setTab("api")} />
        </View>
        <Text style={ui.s.tiny}>
          {t("Settings.40")} {API_ROUTES.filter(route => routeVisible(route, server?.allowInternal)).length} {t("Settings.41")}
        </Text>
      </Card>
      </>
      ) : null}
      </ScrollView>
      )}

      <ConnectionModal
        ui={ui}
        target={editing}
        onClose={() => setEditing(null)}
        onSave={async (input) => {
          try {
            await saveRpc(input);
            setEditing(null);
            await afterChange(t("Settings.42"));
            return null;
          } catch (cause) {
            return errorMessage(cause);
          }
        }}
        onTest={(input) => testRpc(input)}
      />

      <Modal
        title={t("Settings.43")}
        icon={<Icon name="Trash2" size={16} color={ui.c.danger} />}
        open={Boolean(confirmRemove)}
        onOpenChange={(next) => !next && setConfirmRemove(null)}
      >
        <Modal.Content>
          <Text style={ui.s.body}>{t("Automation.48")}{confirmRemove ? displayServerName(confirmRemove) : ""}{t("Settings.45")}</Text>
          <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
            <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setConfirmRemove(null)} />
            <Btn ui={ui} label={t("SquadDetail.21")} tone="danger" onPress={() => confirmRemove && void remove(confirmRemove)} />
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}


function ConnectionModal({
  ui,
  target,
  onClose,
  onSave,
  onTest,
}: {
  ui: ReturnType<typeof useUi>;
  target: ServerView | "new" | null;
  onClose(): void;
  onSave(input: { id?: string; connectionVersion?: string; name: string; baseUrl: string; token?: string; workspaceId?: string | null }): Promise<string | null>;
  onTest(input: { baseUrl?: string; token?: string; id?: string }): Promise<ConnectionTestOutput>;
}) {
  const toast = useToast();
  const existing = target && target !== "new" ? target : null;
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState(OFFICIAL_BASE_URL);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConnectionTestOutput | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const targetKey = target ? (target === "new" ? "new" : target.id) : null;
  // 与 daemon normalizeBaseUrl 同口径的轻量归一，仅用于表单提示；强校验在 daemon
  const normalizeUrl = (value: string) => {
    let s = value.trim();
    if (!s) return "";
    if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
    if (/^https?:\/\/(multica\.ai|app\.multica\.ai|www\.multica\.ai)$/i.test(s)) return OFFICIAL_BASE_URL;
    return s.replace(/\/+$/, "").replace(/\/api$/i, "");
  };
  const destinationChanged = Boolean(existing) && baseUrl.trim() !== "" && normalizeUrl(baseUrl) !== normalizeUrl(existing?.baseUrl ?? "");
  const needsNewKey = destinationChanged && !token.trim();

  const testVersion = useRef(0);
  const clearProbe = () => {
    testVersion.current++;
    setTesting(false);
    setResult(null);
    setError(null);
    setWorkspaceId(null);
  };
  useEffect(() => {
    setName(existing ? displayServerName(existing) : t("Settings.48"));
    setBaseUrl(existing?.baseUrl ?? OFFICIAL_BASE_URL);
    setToken("");
    clearProbe();
    return () => { testVersion.current++; };
  }, [targetKey]);

  return (
    <Modal
      title={existing ? t("Settings.49") : t("Settings.50")}
      icon={<Icon name="Plug" size={16} color={ui.c.muted} />}
      open={Boolean(target)}
      onOpenChange={(next) => !next && onClose()}
    >
      <Modal.Content>
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }}>
          <Field ui={ui} label={t("AgentDetail.95")} value={name} onChangeText={setName} placeholder={t("Settings.52")} />
          <Field
            ui={ui}
            label={t("Settings.53")}
            value={baseUrl}
            onChangeText={next => { clearProbe(); setBaseUrl(next); }}
            placeholder="https://api.multica.ai"
            hint={t("Settings.54")}
            code
          />
          <Field
            ui={ui}
            label="API Key"
            value={token}
            onChangeText={next => { clearProbe(); setToken(next); }}
            placeholder={existing?.tokenConfigured ? t("Settings.55", { a: existing.tokenMasked }) : "mul_…"}
            secureTextEntry
            hint={needsNewKey ? t("Settings.72") : t("Settings.56")}
          />

          <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
            <Btn
              ui={ui}
              label={t("Settings.57")}
              icon="Activity"
              busy={testing}
              disabled={needsNewKey || busy || !baseUrl.trim()}
              onPress={async () => {
                if (needsNewKey) return setError(t("Settings.72"));
                clearProbe();
                const version = testVersion.current;
                setTesting(true);
                try {
                  const next = await onTest({
                    baseUrl: baseUrl.trim(),
                    token: token.trim() || undefined,
                    id: existing?.id,
                  });
                  if (testVersion.current !== version) return;
                  setResult(next);
                  if (!next.ok) setError(localizeError(next.error) ?? t("Settings.58"));
                  else {
                    const preferred = !destinationChanged && !token.trim() ? existing?.workspaceId : null;
                    setWorkspaceId(next.workspaces?.find(item => item.id === preferred)?.id ?? next.workspaces?.[0]?.id ?? null);
                    toast.show(t("Settings.59", { a: next.workspaces?.length ?? 0 }), { variant: "success" });
                  }
                } catch (cause) {
                  if (testVersion.current === version) setError(errorMessage(cause));
                } finally {
                  if (testVersion.current === version) setTesting(false);
                }
              }}
            />
            {existing?.isOfficial || baseUrl.includes("multica.ai") ? (
              <Btn ui={ui} label={t("Settings.60")} icon="Cloud" onPress={() => { clearProbe(); setBaseUrl(OFFICIAL_BASE_URL); }} />
            ) : null}
          </View>

          {error ? <ErrorNote ui={ui} message={error} /> : null}

          {result?.ok ? (
            <View style={{ gap: 8 }}>
              {result.user ? (
                <View style={[ui.s.row, { gap: 8 }]}>
                  <Avatar ui={ui} name={result.user.name} url={result.user.avatar_url} size={26} />
                  <View style={{ flex: 1 }}>
                    <Text style={ui.s.body}>{result.user.name}</Text>
                    <Text style={ui.s.tiny}>{result.user.email}</Text>
                  </View>
                  <Tag ui={ui} label={t("Settings.61")} tone="success" icon="Check" />
                </View>
              ) : null}
              {(result.workspaces ?? []).length > 0 ? (
                <View style={{ gap: 6 }}>
                  <Text style={ui.s.label}>{t("Settings.62")}</Text>
                  <Select
                    ui={ui}
                    value={workspaceId}
                    placeholder={t("Settings.62")}
                    onChange={setWorkspaceId}
                    options={(result.workspaces ?? []).map((workspace) => ({ value: workspace.id, label: `${workspace.name} (${workspace.slug})` }))}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        <View style={[ui.s.row, { gap: 8, justifyContent: "flex-end", marginTop: 12 }]}>
          <Btn ui={ui} label={t("AgentDetail.40")} onPress={onClose} />
          <Btn
            ui={ui}
            label={t("AgentDetail.72")}
            tone="primary"
            busy={busy}
            disabled={needsNewKey || testing}
            onPress={async () => {
              if (!name.trim()) return setError(t("AgentDetail.92"));
              if (!baseUrl.trim()) return setError(t("Settings.66"));
              if (!existing && !token.trim()) return setError(t("Settings.67"));
              if (needsNewKey) return setError(t("Settings.72"));
              setBusy(true);
              setError(null);
              const failure = await onSave({
                id: existing?.id,
                name: name.trim(),
                baseUrl: baseUrl.trim(),
                token: token.trim() || undefined,
                connectionVersion: existing?.updatedAt,
                workspaceId: result?.ok ? workspaceId ?? undefined : undefined,
              });
              setBusy(false);
              if (failure) setError(failure);
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
