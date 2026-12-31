import { Icon, Markdown, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, Text, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent, type TextStyle } from "react-native";
import { useKeyboardInset } from "../../platform/use-keyboard-inset";
import { searchMessages, visibleSessions, type PendingTask, type Session, type SessionFilter } from "./chat";
import { Queue } from "./Queue";
import { Schedule } from "./Schedule";
import { useAction } from "../projects/useAction";
import { redacted } from "../team/logic";
import { asList, useQuery } from "../../data/api";
import { Avatar, Btn, Chips, Empty, ErrorNote, Field, IconBtn, LoadingRow, Select, enterToSend, useUi, type Ui } from "../../ui/bits";
import { TaskStepsBlock } from "../issues/Execution";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { fmtDuration, relTime, type Agent, type ChatMessage } from "../../data/model";

const sessionDrafts = new Map<string, Record<string, string>>();

export function ChatPage({ sessionId, agentId }: { sessionId?: string; agentId?: string }) {
  const { theme, compact, api, scopeKey, live, toast, navigate } = useWorkbench();
  const ui = useUi(theme, compact);
  const { run, busy, dialog } = useAction(ui);
  const key = scopeKey;
  const [filter, setFilter] = useState<SessionFilter>("active");
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(!!agentId);
  const [pickAgentId, setPickAgentId] = useState(agentId ?? "");
  const [drafts, setDrafts] = useState(() => sessionDrafts.get(scopeKey) ?? {});
  useEffect(() => {
    sessionDrafts.set(scopeKey, drafts);
  }, [scopeKey, drafts]);
  const [previewId, setPreviewId] = useState("");
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardInset = useKeyboardInset(rootRef);
  const sessionsQuery = useQuery(api, "/api/chat/sessions", {
    query: { status: "all" }, pollMs: live ? 60000 : 15000, select: data => asList<Session>(data, "sessions"),
  }, key);
  const agentsQuery = useQuery(api, "/api/agents", { select: data => asList<Agent>(data, "agents") }, key);
  const agents = agentsQuery.data ?? [];
  const agentMap = useMemo(() => new Map((agentsQuery.data ?? []).map(agent => [agent.id, agent])), [agentsQuery.data]);
  const pins = useQuery(api, "/api/chat/pinned-agents", { select: data => asList<{ agent_id: string }>(data, "agents") }, key);
  const pinned = (pins.data ?? []).some(pin => pin.agent_id === pickAgentId);
  const sessions = useMemo(() => visibleSessions(sessionsQuery.data ?? [], agentMap, filter, search),
    [sessionsQuery.data, agentMap, filter, search]);
  const target = sessionId && /^[\w-]+$/.test(sessionId) ? sessionId : "";
  const listed = sessionsQuery.data?.find(item => item.id === target);
  const detail = useQuery<Session>(api, target && !listed && !sessionsQuery.loading ? `/api/chat/sessions/${target}` : null, {}, key);
  const active = target ? listed ?? (detail.data?.id === target ? detail.data : null)
    : compact ? null : sessions.find(item => item.id === previewId) ?? sessions[0];
  const activeId = active?.id;
  const archived = active?.status === "archived";
  const pending = useQuery(api, activeId && !archived ? `/api/chat/sessions/${activeId}/pending-task` : null,
    { pollMs: live ? 20000 : 4000, select: data => ({ task: data as PendingTask, sessionId: activeId }) }, key);
  const task = pending.data && pending.data.sessionId === activeId && !archived ? pending.data.task : null;

  useEffect(() => {
    if (!target && activeId) setPreviewId(activeId);
  }, [target, activeId]);
  useEffect(() => {
    if (agentId) {
      setPickAgentId(agentId);
      setPickerOpen(true);
    }
  }, [agentId]);
  useEffect(() => {
    if (target && archived) setFilter("archived");
  }, [target, archived]);

  const pick = (id = "") => {
    setPickAgentId(id);
    setPickerOpen(true);
  };
  const select = (id: string) => navigate("chat", { sessionId: id });
  const create = () => {
    if (!agentMap.has(pickAgentId)) return;
    run({
      request: { method: "POST", path: "/api/chat/sessions", body: { agent_id: pickAgentId } },
      confirm: { label: t("Chat.6"), message: t("Chat.createConfirm", { a: agentMap.get(pickAgentId)?.name ?? "" }) },
      done: data => {
        const created = data as Session | null;
        if (!created?.id) return toast.error(t("Chat.1"));
        setPickerOpen(false);
        setSearch("");
        setFilter("active");
        select(created.id);
      },
    });
  };
  const back = () => navigate("chat");
  const list = (
    <View style={[ui.s.grow, { borderRightWidth: compact ? 0 : 1, borderRightColor: ui.c.border }]}>
      <View style={[ui.s.gap8, { padding: 10, borderBottomWidth: 1, borderBottomColor: ui.c.border }]}>
        <View style={[ui.s.row, ui.s.gap6]}>
          <Text style={[ui.s.h3, ui.s.grow]}>{t("Chat.5")}</Text>
          <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} busy={sessionsQuery.refreshing} onPress={sessionsQuery.refresh} />
          <Btn ui={ui} label={t("Chat.6")} icon="Plus" tone="primary" onPress={() => pick()} />
        </View>
        <Field ui={ui} value={search} maxLength={200} onChangeText={setSearch} placeholder={t("Chat.searchSessions")} />
        <Chips<SessionFilter> ui={ui} value={filter} onChange={value => {
          setFilter(value);
          setPreviewId("");
          if (target) back();
        }} options={[
          { value: "active", label: t("Chat.active") }, { value: "pinned", label: t("Chat.pinned") },
          { value: "archived", label: t("AgentDetail.28") },
        ]} />
        {pins.data?.length ? (
          <ScrollView horizontal contentContainerStyle={ui.s.gap6}>
            {pins.data.map(pin => {
              const agent = agentMap.get(pin.agent_id);
              return agent ? <Btn key={agent.id} ui={ui} label={agent.name} icon="Bot" onPress={() => pick(agent.id)} /> : null;
            })}
          </ScrollView>
        ) : null}
      </View>
      <ScrollView contentContainerStyle={{ paddingVertical: 6 }} keyboardShouldPersistTaps="handled">
        {sessionsQuery.error ? <ErrorNote ui={ui} message={sessionsQuery.error} onRetry={sessionsQuery.refresh} />
          : sessionsQuery.loading && !sessions.length ? <LoadingRow ui={ui} />
          : !sessions.length ? (
            <Empty ui={ui} icon="MessagesSquare" title={search || filter !== "active" ? t("Chat.noMatch") : t("Chat.7")}
              description={t("Chat.8")} action={<Btn ui={ui} label={t("Chat.6")} icon="Plus" tone="primary" onPress={() => pick()} />} />
          ) : sessions.map(session => {
            const agent = agentMap.get(session.agent_id);
            const selected = session.id === activeId;
            return (
              <Pressable accessibilityRole="button" accessibilityState={{ selected }} key={session.id} onPress={() => select(session.id)}
                style={({ pressed }) => [ui.s.listRow, selected && { backgroundColor: ui.c.surface2 }, pressed && ui.s.pressed]}>
                <Avatar ui={ui} name={agent?.name ?? t("AgentDetail.23")} url={agent?.avatar_url} size={30} />
                <View style={[ui.s.grow, ui.s.gap4]}>
                  <View style={[ui.s.row, ui.s.gap4]}>
                    {session.pinned ? <Icon name="Pin" size={11} color={ui.c.muted} /> : null}
                    <Text numberOfLines={1} style={[ui.s.body, ui.s.grow, { fontWeight: selected ? "700" : "600" }]}>
                      {session.title || agent?.name || t("Chat.10")}
                    </Text>
                    {session.unread_count ? (
                      <Text style={{ color: ui.c.accentFg, backgroundColor: ui.c.accent, paddingHorizontal: 5, borderRadius: 8, fontSize: 11 }}>
                        {session.unread_count}
                      </Text>
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={[ui.s.tiny, selected && task?.task_id ? { color: ui.c.brand } : null]}>
                    {selected && task?.task_id ? t("Chat.38") : session.last_message?.content || t("Chat.11")}
                  </Text>
                </View>
                <Text style={ui.s.tiny}>{relTime(session.updated_at)}</Text>
              </Pressable>
            );
          })}
      </ScrollView>
    </View>
  );

  return (
    <View ref={rootRef} style={[ui.s.grow, { flexDirection: "row", marginBottom: Math.max(0, keyboardInset) }]}>
      {!compact ? <View style={{ width: 280 }}>{list}</View> : !target ? list : null}
      {compact && !target ? null : active ? (
        <Thread key={active.id} ui={ui} session={active} agent={agentMap.get(active.agent_id)}
          draft={drafts[active.id] ?? ""} setDraft={text => setDrafts(previous => ({ ...previous, [active.id]: text }))}
          task={task} taskError={pending.error} refreshTask={pending.refresh}
          refreshSession={listed || !target ? sessionsQuery.refresh : detail.refresh}
          onArchive={() => { setFilter(archived ? "active" : "archived"); back(); }} />
      ) : (
        <View style={ui.s.grow}>
          {target ? <Btn ui={ui} icon="ChevronLeft" label={t("Chat.12")} onPress={back} /> : null}
          {detail.error ? <ErrorNote ui={ui} message={detail.error} onRetry={detail.refresh} />
            : target && (sessionsQuery.loading || detail.loading) ? <LoadingRow ui={ui} />
            : <Empty ui={ui} icon="MessagesSquare" title={t("Chat.24")} description={t("Chat.25")} />}
        </View>
      )}
      <Modal title={t("Chat.26")} icon={<Icon name="Bot" size={16} color={ui.c.muted} />} open={pickerOpen}
        onOpenChange={open => { if (!busy) setPickerOpen(open); }}>
        <Modal.Content>
          <View style={ui.s.gap12}>
            {agentsQuery.error ? <ErrorNote ui={ui} message={agentsQuery.error} onRetry={agentsQuery.refresh} />
              : agentsQuery.loading ? <LoadingRow ui={ui} />
              : !agents.length ? <Empty ui={ui} icon="Bot" title={t("Chat.27")} description={t("Chat.28")} /> : (
                <>
                  <Select ui={ui} value={pickAgentId} placeholder={t("Chat.26")} onChange={setPickAgentId} disabled={busy}
                    options={agents.map(agent => ({ value: agent.id, label: agent.name, icon: "Bot" }))} />
                  {pins.error ? <ErrorNote ui={ui} message={pins.error} onRetry={pins.refresh} /> : null}
                  {agentMap.has(pickAgentId) && pins.data ? (
                    <Btn ui={ui} icon={pinned ? "PinOff" : "Pin"} label={pinned ? t("Chat.unpinAgent") : t("Chat.pinAgent")}
                      disabled={busy} onPress={() => run({
                        request: pinned
                          ? { method: "DELETE", path: `/api/chat/pinned-agents/${pickAgentId}` }
                          : { method: "POST", path: "/api/chat/pinned-agents", body: { agent_id: pickAgentId } },
                        confirm: {
                          label: t(pinned ? "Chat.unpinAgent" : "Chat.pinAgent"),
                          message: t(pinned ? "Chat.unpinConfirm" : "Chat.pinAgentConfirm", { a: agentMap.get(pickAgentId)?.name ?? "" }),
                        },
                      })} />
                  ) : null}
                  <View style={[ui.s.row, ui.s.gap8, { justifyContent: "flex-end" }]}>
                    <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setPickerOpen(false)} />
                    <Btn ui={ui} label={t("Chat.6")} icon="Plus" tone="primary" busy={busy} disabled={!agentMap.has(pickAgentId)} onPress={create} />
                  </View>
                </>
              )}
          </View>
        </Modal.Content>
      </Modal>
      {dialog}
    </View>
  );
}

interface ThreadProps {
  ui: Ui;
  session: Session;
  agent?: Agent;
  draft: string;
  setDraft(text: string): void;
  task: PendingTask | null;
  taskError: string | null;
  refreshTask(): void;
  refreshSession(): void;
  onArchive(): void;
}

function Thread({ ui, session, agent, draft, setDraft, task, taskError, refreshTask, refreshSession, onArchive }: ThreadProps) {
  const { api, compact, live, scopeKey, navigate, toast, params } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const [panel, setPanel] = useState(params.tab === "schedule" ? "schedule" : "messages");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const follow = useRef(true);
  const archived = session.status === "archived";
  const path = `/api/chat/sessions/${session.id}`;
  const query = useQuery(api, `${path}/messages`, {
    pollMs: archived || panel !== "messages" ? undefined : live ? 20000 : 4000,
    select: data => asList<ChatMessage>(data, "messages"),
  }, scopeKey);
  const messages = searchMessages(query.data ?? [], search);
  const runningTask = task?.task_id ? { id: task.task_id, status: task.status, started_at: task.created_at } : null;
  const queued = task?.queued_tasks?.length ?? 0;
  const agentName = agent?.name ?? t("AgentDetail.23");
  const title = session.title || agentName;
  const refresh = () => {
    refreshTask();
    query.refresh();
    refreshSession();
  };
  useEffect(() => {
    if (sentAt == null) return;
    if (task?.task_id) {
      setSentAt(null);
      return;
    }
    const timer = setTimeout(() => setSentAt(null), 45000);
    return () => clearTimeout(timer);
  }, [sentAt, task?.task_id]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    follow.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 24;
  };
  const scroll = () => {
    if (follow.current && !searchOpen) scrollRef.current?.scrollToEnd({ animated: false });
  };
  const send = (steer = false) => {
    const content = draft.trim();
    if (!content || busy || archived || (steer && !task?.can_supplement)) return;
    run({
      request: {
        method: "POST", path: `${path}/messages`,
        body: { content, ...(steer ? { steer: true } : task?.task_id ? { preserve_order: true } : {}) },
      },
      confirm: {
        label: t(steer ? "Chat.steer" : "IssueDetail.138"),
        message: t(steer ? "Chat.steerConfirm" : "Chat.sendConfirm", { a: title, b: agentName }),
      },
      done: data => {
        setDraft("");
        setSearch("");
        setSearchOpen(false);
        follow.current = true;
        if ((data as { queued?: boolean } | null)?.queued) toast.show(t("Chat.queued"), { variant: "success" });
        else setSentAt(Date.now());
      },
    });
  };
  return (
    <View style={ui.s.grow}>
      <View style={[ui.s.gap8, { padding: 10, borderBottomWidth: 1, borderBottomColor: ui.c.border }]}>
        <View style={[ui.s.row, ui.s.gap6]}>
          {compact ? <IconBtn ui={ui} icon="ChevronLeft" label={t("Chat.12")} onPress={() => navigate("chat")} /> : null}
          <Avatar ui={ui} name={agentName} url={agent?.avatar_url} size={26} />
          <View style={ui.s.grow}>
            <Text numberOfLines={1} style={ui.s.h3}>{session.title || t("Chat.10")}</Text>
            <Text style={ui.s.tiny} numberOfLines={1}>{agentName}{archived ? ` · ${t("AgentDetail.28")}` : ""}</Text>
          </View>
          {!archived && (session.has_unread || session.unread_count || session.is_project_main) ? <IconBtn ui={ui} icon="MailCheck" label={t("IssueDetail.85")}
            busy={busy} onPress={() => run({
              request: { method: "POST", path: `${path}/read` }, success: t("Inbox.28"),
              confirm: { label: t("IssueDetail.85"), message: t("Chat.readConfirm", { a: title }) },
            })} /> : null}
          {session.is_project_main && session.project_id ? (
            <IconBtn ui={ui} icon="FolderKanban" label={t("Projects.37")}
              onPress={() => navigate("projects", { id: session.project_id!, tab: "chat" })} />
          ) : (
            <>
              {!archived ? <IconBtn ui={ui} icon="Pin" label={session.pinned ? t("Chat.unpin") : t("Chat.pin")}
                color={session.pinned ? ui.c.accent : ui.c.muted} busy={busy} onPress={() => run({
                  request: { method: "PATCH", path: `${path}/pin`, body: { pinned: !session.pinned } },
                  confirm: {
                    label: t(session.pinned ? "Chat.unpin" : "Chat.pin"),
                    message: t(session.pinned ? "Chat.unpinSessionConfirm" : "Chat.pinSessionConfirm", { a: title }),
                  },
                })} /> : null}
              <IconBtn ui={ui} icon={archived ? "ArchiveRestore" : "Archive"} label={archived ? t("AgentDetail.34") : t("AgentDetail.35")}
                busy={busy} onPress={() => run({
                  request: { method: "PATCH", path: `${path}/archive`, body: { archived: !archived } },
                  confirm: {
                    label: t(archived ? "AgentDetail.34" : "AgentDetail.35"),
                    message: t(archived ? "Chat.restoreSessionConfirm" : "Chat.archiveConfirm", { a: title }),
                  },
                  done: onArchive,
                })} />
            </>
          )}
          <IconBtn ui={ui} icon="RefreshCw" label={t("Nav.14")} onPress={refresh} busy={query.refreshing} />
        </View>
        <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
          <Chips ui={ui} value={panel} onChange={value => { setPanel(value); follow.current = true; }} options={[
            { value: "messages", label: t("Nav.5") },
            ...(!archived ? [{ value: "queue", label: t("Chat.queue", { a: queued }) }] : []),
            { value: "schedule", label: t("Chat.schedule") },
          ]} />
          {panel === "messages" ? <IconBtn ui={ui} icon={searchOpen ? "X" : "Search"} label={searchOpen ? t("Execution.32") : t("Chat.searchMessages")}
            onPress={() => { setSearchOpen(!searchOpen); setSearch(""); follow.current = true; }} /> : null}
        </View>
        {panel === "messages" && searchOpen ? (
          <Field ui={ui} value={search} onChangeText={setSearch} placeholder={t("Chat.searchMessages")} autoFocus maxLength={200}
            hint={t("Chat.matches", { a: messages.length })} />
        ) : null}
      </View>
      {panel === "schedule" ? (
        <ScrollView contentContainerStyle={{ gap: 12, padding: 12 }} keyboardShouldPersistTaps="handled">
          <Schedule ui={ui} session={session} />
        </ScrollView>
      ) : panel === "queue" && !archived ? (
        <ScrollView contentContainerStyle={{ gap: 12, padding: 12 }} keyboardShouldPersistTaps="handled">
          {taskError ? <ErrorNote ui={ui} message={taskError} onRetry={refreshTask} /> : !task ? <LoadingRow ui={ui} />
            : <Queue ui={ui} sessionId={session.id} pending={task} refresh={refresh} />}
        </ScrollView>
      ) : (
        <>
          <ScrollView ref={scrollRef} contentContainerStyle={{ padding: compact ? 12 : 18, gap: 12 }}
            onScroll={onScroll} scrollEventThrottle={16} onLayout={scroll} onContentSizeChange={scroll}>
            {query.loading ? <LoadingRow ui={ui} /> : null}
            {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
            {!query.loading && !query.error && !messages.length ? (
              <View style={{ paddingVertical: 32, alignItems: "center", gap: 6 }}>
                <Icon name="Sparkles" size={22} color={ui.c.accent} />
                <Text style={ui.s.h3}>{search ? t("Chat.noMatch") : archived ? t("Chat.11") : t("Chat.start", { a: agentName })}</Text>
                {!search && !archived ? <Text style={ui.s.muted}>{t("Chat.19")}</Text> : null}
              </View>
            ) : null}
            {messages.map((message, index) => {
              const pending = !search && index === messages.length - 1 && message.role === "user" && (runningTask || sentAt != null)
                ? {
                    taskId: runningTask?.id ?? null,
                    startedAt: runningTask?.started_at ?? (sentAt != null ? new Date(sentAt).toISOString() : null),
                    queued: runningTask?.status !== "running",
                  }
                : null;
              return <Bubble key={message.id} ui={ui} message={message} agentName={agentName}
                runningTask={runningTask} pending={pending} onQuickAction={archived || busy ? undefined : setDraft} />;
            })}
          </ScrollView>
          {!archived ? (
            <View style={{ borderTopWidth: 1, borderTopColor: ui.c.border, padding: compact ? 10 : 12, gap: 8, backgroundColor: ui.c.surface2 }}>
              <View style={[ui.s.rowTop, ui.s.gap8]}>
                <TextInput value={draft} onChangeText={setDraft} editable={!busy} placeholder={t("Chat.20")}
                  accessibilityLabel={t("Chat.20")} placeholderTextColor={ui.c.muted} multiline blurOnSubmit={false}
                  {...enterToSend(() => send())}
                  style={[ui.s.input, { flex: 1, minHeight: 42, maxHeight: 140, paddingTop: 11, backgroundColor: ui.c.surface0 }]} />
                <Pressable accessibilityRole="button" accessibilityLabel={t("IssueDetail.138")}
                  onPress={() => send()} disabled={busy || !draft.trim()} style={({ pressed }) => [
                    { width: 42, height: 42, borderRadius: 10, alignItems: "center", justifyContent: "center",
                      backgroundColor: draft.trim() ? ui.c.accent : ui.c.surface2 },
                    (busy || !draft.trim()) && ui.s.btnDisabled, pressed && ui.s.pressed,
                  ]}>
                  <Icon name={busy ? "Loader" : "ArrowUp"} size={18} color={draft.trim() ? ui.c.accentFg : ui.c.muted} />
                </Pressable>
              </View>
              <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
                <Text style={[ui.s.tiny, ui.s.grow]}>{task?.task_id && task.supports_queue ? t("Chat.sendQueued")
                  : live ? t("Chat.live") : t("Chat.21") + " " + (query.refreshing ? t("Chat.22") : t("Chat.23"))}</Text>
                {task?.can_supplement ? <Btn ui={ui} label={t("Chat.steer")} disabled={busy || !draft.trim()} onPress={() => send(true)} /> : null}
              </View>
            </View>
          ) : null}
        </>
      )}
      {dialog}
    </View>
  );
}

function Bubble({
  ui,
  message,
  agentName,
  runningTask,
  pending,
  onQuickAction,
}: {
  ui: Ui;
  message: ChatMessage;
  agentName?: string;
  runningTask?: { id: string; status?: string; started_at?: string | null } | null;
  pending?: { taskId: string | null; startedAt: string | null; queued: boolean } | null;
  onQuickAction?(text: string): void;
}) {
  const mine = message.role === "user";
  const failed = Boolean(message.failure_reason);
  const turnRunning = Boolean(mine && runningTask && runningTask.id === message.task_id);
  const quickActions = Array.isArray(message.quick_actions) ? message.quick_actions : [];
  return (
    <View style={{ alignItems: mine ? "flex-end" : "flex-start", gap: 4 }}>
      <View style={[ui.s.row, { gap: 6 }]}>
        <Text style={ui.s.tiny}>{mine ? t("Chat.33") : agentName ?? t("AgentDetail.23")}</Text>
        <Text style={ui.s.tiny}>{relTime(message.created_at)}</Text>
        {message.elapsed_ms ? <Text style={ui.s.tiny}>{fmtDuration(message.elapsed_ms)}</Text> : null}
      </View>
      <View
        style={{
          maxWidth: "88%",
          minWidth: 0,
          paddingHorizontal: 12,
          paddingVertical: 9,
          borderRadius: 12,
          borderTopRightRadius: mine ? 4 : 12,
          borderTopLeftRadius: mine ? 12 : 4,
          backgroundColor: failed ? `${ui.c.danger}14` : mine ? ui.c.accent : ui.c.surface2,
          borderWidth: mine && !failed ? 0 : 1,
          borderColor: failed ? `${ui.c.danger}55` : ui.c.border,
        }}
      >
        {failed ? (
          <View style={[ui.s.row, { gap: 6, marginBottom: 4 }]}>
            <Icon name="AlertTriangle" size={13} color={ui.c.danger} />
            <Text style={[ui.s.tiny, { color: ui.c.danger }]}>
              {message.failure_reason === "timeout" ? t("Chat.35") : t("Chat.36")}
            </Text>
          </View>
        ) : null}
        {mine ? (
          <Text style={{ color: ui.c.accentFg, fontSize: 14, lineHeight: 21, overflowWrap: "anywhere" } as TextStyle}>{message.content}</Text>
        ) : message.content ? (
          <Markdown>{message.content}</Markdown>
        ) : (
          <Text style={ui.s.muted}>{t("Chat.37")}</Text>
        )}
        {message.failure_reason && message.content ? (
          <Text style={[ui.s.tiny, { color: ui.c.danger, marginTop: 6 }]}>{message.failure_reason}</Text>
        ) : null}
      </View>
      {message.task_id && (!mine || turnRunning) ? (
        <View style={{ alignSelf: "stretch", maxWidth: "88%" }}>
          <TaskStepsBlock
            ui={ui}
            taskId={message.task_id}
            running={turnRunning}
            startedAt={runningTask?.started_at ?? message.created_at}
            elapsedMs={mine ? null : message.elapsed_ms}
            queued={turnRunning && runningTask?.status !== "running"}
          />
          {!mine && onQuickAction && quickActions.length > 0 ? (
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap", marginTop: 6, alignItems: "center" }]}>
              <Text style={ui.s.tiny}>{t("Chat.42")}</Text>
              {quickActions.map((action, index) => {
                if (typeof action !== "string" && redacted(action, "text", "label", "title")) return null;
                const text =
                  typeof action === "string"
                    ? action
                    : String((action as Record<string, unknown>).text ?? (action as Record<string, unknown>).label ?? (action as Record<string, unknown>).title ?? "");
                if (!text) return null;
                return <Btn key={index} ui={ui} label={text.slice(0, 40)} onPress={() => onQuickAction?.(text)} />;
              })}
            </View>
          ) : null}
        </View>
      ) : pending ? (
        <View style={{ alignSelf: "stretch", maxWidth: "88%" }}>
          <TaskStepsBlock ui={ui} taskId={pending.taskId} running startedAt={pending.startedAt} elapsedMs={null} queued={pending.queued} />
        </View>
      ) : null}
    </View>
  );
}
