import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, SectionList, Text, TextInput, View } from "react-native";
import { useWorkbench } from "../../app/context";
import { asList, usePagedQuery, useQuery } from "../../data/api";
import { Btn, Empty, ErrorNote, IconBtn, LoadingRow, Tag, useUi } from "../../ui/bits";
import { t } from "../../i18n/i18n";
import { issueStatusLabel, relTime, withAlpha, type Agent, type Issue } from "../../data/model";
import { IssueDetailPage } from "../issues/IssueDetail";
import { CreateIssueModal } from "../issues/IssueCreate";
import { memberIdentity, runStatusLabel } from "../issues/detail/detail";
import { buildQueue, followUpQuery, type Notice, type QueueItem, type Snapshot } from "./queue";

const counters = ["decisions", "active", "failed", "followUp"] as const;
const groups = [...counters, "recovered"] as const;
type Group = typeof groups[number];
const icons = { decisions: "MessageCircleQuestion", active: "Activity", failed: "AlertTriangle", followUp: "ListTodo" };

type RowNode = {
  closest?(selector: string): RowNode | null;
  focus?(): void;
  getAttribute?(name: string): string | null;
  isContentEditable?: boolean;
  setAttribute?(name: string, value: string): void;
  tagName?: string;
};
type KeyEvent = { key: string; preventDefault(): void; target?: unknown };
type KeyDoc = {
  activeElement: RowNode | null;
  addEventListener(type: string, fn: (event: KeyEvent) => void): void;
  querySelectorAll(selector: string): ArrayLike<RowNode>;
  removeEventListener(type: string, fn: (event: KeyEvent) => void): void;
};

function markRow(key: string) {
  return (node: unknown) => {
    const el = node as RowNode | null;
    if (el?.getAttribute?.("data-multica-row") !== key) el?.setAttribute?.("data-multica-row", key);
  };
}

export function Desk() {
  const { theme, compact, api, user, workspaceId, statuses, statusesLoading, navigate, width, live, refresh } = useWorkbench();
  const ui = useUi(theme, compact);
  const [mine, setMine] = useState(true);
  const [filter, setFilter] = useState<Group | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<QueueItem | null>(null);
  const [settled, setSettled] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const searchRef = useRef<TextInput>(null);
  const pollMs = live ? 60000 : 12000;
  const inbox = useQuery(api, "/api/inbox", {
    pollMs, select: data => asList<Notice>(data, "inbox", "items"),
  });
  const snapshot = useQuery(api, "/api/agent-task-snapshot", {
    pollMs, select: data => asList<Snapshot>(data, "tasks"),
  });
  const agents = usePagedQuery<Agent>(api, "/api/agents", { pageSize: 100, autoExhaust: true }, undefined, "agents");
  const issues = usePagedQuery<Issue>(api, "/api/issues", {
    enabled: !!user && !statusesLoading && (!mine || (!agents.loading && !agents.error)),
    query: followUpQuery(statuses, agents.items, mine ? user?.id : undefined),
    pageSize: 100, autoExhaust: true, maxPages: 2, pollMs: live ? undefined : 60000,
  }, undefined, "issues");
  const members = usePagedQuery(api, mine ? null : `/api/workspaces/${workspaceId}/members`,
    { pageSize: 100, autoExhaust: true }, undefined, "members");
  const runError = snapshot.error || (mine && agents.error);
  const unavailable = {
    decisions: inbox.error, active: runError, failed: runError || inbox.error,
    followUp: runError || inbox.error || issues.error || !user,
  };
  const candidates = !unavailable.followUp && inbox.data && snapshot.data ? issues.items : undefined;
  const queue = useMemo(() => {
    const names = new Map<string, string>();
    for (const entry of members.items) {
      const member = memberIdentity(entry);
      names.set(member.id, member.name);
    }
    if (user) names.set(user.id, user.name);
    return buildQueue((inbox.data ?? []).filter(item => item?.type !== "agent_question" ||
      !item.details?.comment_id || !settled.includes(item.details.comment_id)),
      snapshot.data ?? [], agents.items, user?.id ?? "", mine, { workspaceId, statuses, issues: candidates, members: names });
  }, [inbox.data, snapshot.data, agents.items, user, mine, settled, workspaceId, statuses, candidates, members.items]);
  const needle = search.trim().toLowerCase();
  const sections = groups.filter(group => !filter || filter === group).map(group => ({
    key: group, data: needle ? queue[group].filter(row => [row.identifier, row.title, row.info].join(" ").toLowerCase().includes(needle)) : queue[group],
  })).filter(section => section.data.length);
  const visibleRows = sections.flatMap(section => section.data);
  const rowsRef = useRef<QueueItem[]>([]);
  rowsRef.current = visibleRows;
  const split = !compact && width >= 745;
  const foundVisible = selection ? visibleRows.find(row => row.key === selection) : undefined;
  const anyFound = selection ? groups.flatMap(group => queue[group]).find(row => row.key === selection) : undefined;
  const autoRow = split && selection === null ? visibleRows[0] : undefined;
  const stale = Boolean(selection && selection !== "" && !anyFound && selectedRow);
  const hidden = Boolean(selection && selection !== "" && selectedRow && !foundVisible && anyFound);
  const selected = foundVisible ?? autoRow ?? (stale || hidden ? selectedRow : undefined);
  const showOnlyDetail = selected && (!split || expanded);
  const busy = statusesLoading || inbox.loading || snapshot.loading || agents.loading || issues.loading;
  const errors = [inbox, snapshot, agents, issues, members].filter(query => query.error);
  const tones = { decisions: ui.c.brand, active: ui.c.success, failed: ui.c.danger, followUp: ui.c.warning, recovered: ui.c.success };
  const emptyTitle = errors.length ? t("Desk.partial") :
    needle ? t("Desk.noSearch", { a: search.trim() }) :
    filter ? t("Desk.noGroup", { a: t("Desk." + filter) }) : t("Desk.clearQueue");
  const emptyAction = errors.length || (!needle && !filter) ? (
    <Btn ui={ui} label={t("Nav.20")} icon="ListTodo" onPress={() => navigate("issues")} />
  ) : needle ? (
    <Btn ui={ui} label={t("Desk.clear")} icon="X" onPress={() => setSearch("")} />
  ) : (
    <Btn ui={ui} label={t("Desk.clearFilter")} icon="X" onPress={() => { if (filter) selectGroup(filter); }} />
  );
  const chooseRow = (item: QueueItem) => {
    setSelection(item.key);
    setSelectedRow(item);
    setExpanded(false);
  };
  const chooseNext = () => {
    const next = visibleRows.find(row => row.key !== selection);
    if (next) {
      setSelection(next.key);
      setSelectedRow(next);
    } else {
      setSelection("");
      setSelectedRow(null);
    }
    setExpanded(false);
  };
  const closeDetail = () => {
    setSelection("");
    setSelectedRow(null);
    setExpanded(false);
  };
  const selectGroup = (group: Group) => {
    setFilter(current => current === group ? null : group);
    setSelection(null);
    setSelectedRow(null);
    setExpanded(false);
  };
  useEffect(() => {
    if (selection === null && split) {
      const first = visibleRows[0];
      if (first) {
        setSelection(first.key);
        setSelectedRow(first);
      }
      return;
    }
    if (foundVisible && selectedRow !== foundVisible) setSelectedRow(foundVisible);
  }, [selection, split, visibleRows, foundVisible, selectedRow]);
  useEffect(() => {
    const doc = (globalThis as { document?: KeyDoc }).document;
    if (!doc) return;
    const onKey = (event: KeyEvent) => {
      const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
      const tag = target?.tagName?.toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select" || Boolean(target?.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (typing) return;
      const current = doc.activeElement?.closest?.("[data-multica-row]");
      if (!current) return;
      const delta = event.key === "ArrowDown" || event.key === "j" ? 1 :
        event.key === "ArrowUp" || event.key === "k" ? -1 : 0;
      if (!delta) return;
      const rows = Array.from(doc.querySelectorAll("[data-multica-row]"));
      const index = rows.indexOf(current);
      const next = index >= 0 ? rows[index + delta] : undefined;
      if (!next) return;
      event.preventDefault();
      const key = next.getAttribute?.("data-multica-row");
      const row = key ? rowsRef.current.find(item => item.key === key) : undefined;
      if (row) {
        setSelection(row.key);
        setSelectedRow(row);
      }
      next.focus?.();
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: ui.c.canvas }}>
      {!showOnlyDetail ? (
        <View style={[ui.s.row, { gap: 7, paddingHorizontal: compact ? 12 : 20, minHeight: 56, borderBottomWidth: 1, borderColor: ui.c.line }]}>
          <Text numberOfLines={1} style={[ui.s.title, compact && { fontSize: 18 }]}>{t("Desk.home")}</Text>
          <Tag ui={ui} label={t(live ? "Desk.live" : "Desk.poll")} tone={live ? "success" : "muted"} />
          <View style={ui.s.grow} />
          <IconBtn ui={ui} label={t("Nav.14")} icon="RefreshCw" busy={busy} onPress={refresh} />
          <Btn ui={ui} label={t(compact ? "Nav.10" : "Desk.newIssue")} icon="Plus" tone="primary" onPress={() => setCreating(true)} />
        </View>
      ) : null}
      <View style={[ui.s.grow, { flexDirection: "row", minHeight: 0 }]}>
        <View style={[split ? { width: width >= 1100 ? 344 : 292 } : { flex: 1 },
          { display: showOnlyDetail ? "none" : "flex", borderRightWidth: selected || split ? 1 : 0, borderColor: ui.c.border }]}>
          <View style={{ gap: 12, padding: 13 }}>
            <View style={[ui.s.row, { gap: 5 }]}>
              {[true, false].map(personal => (
                <Pressable key={String(personal)} accessibilityRole="button" accessibilityState={{ selected: mine === personal }}
                  aria-selected={mine === personal}
                  onPress={() => { setMine(personal); setSelection(null); setSelectedRow(null); }}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    ui.s.chip,
                    mine === personal && ui.s.chipActive,
                    hovered && mine !== personal && { backgroundColor: ui.c.fillHover },
                    pressed && ui.s.pressed,
                  ]}>
                  <Text style={[ui.s.chipText, mine === personal && ui.s.chipTextActive]}>{t(personal ? "Nav.21" : "Desk.space")}</Text>
                </Pressable>
              ))}
            </View>
            <View style={[ui.s.row, { gap: 6, flexWrap: "wrap" }]}>
              {counters.map(group => (
                <Pressable key={group} accessibilityRole="button" accessibilityState={{ selected: filter === group }}
                  aria-selected={filter === group}
                  onPress={() => selectGroup(group)}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [ui.s.row, { flexBasis: "48%", flexGrow: 1, minHeight: 44, borderRadius: 9,
                    gap: 6, padding: 8, borderWidth: 1, borderColor: filter === group ? tones[group] : ui.c.line,
                    backgroundColor: filter === group ? ui.c.fill : ui.c.card },
                    hovered && { borderColor: filter === group ? tones[group] : ui.c.faint },
                    pressed && ui.s.pressed]}>
                  <Icon name={icons[group]} size={15} color={tones[group]} />
                  <Text style={[ui.s.grow, ui.s.tiny]}>{t("Desk." + group)}</Text>
                  <Text style={ui.s.h2}>{unavailable[group] ? "—" : busy && !queue[group].length ? "…" : queue[group].length}</Text>
                </Pressable>
              ))}
            </View>
            <View style={[ui.s.row, { borderWidth: 1, borderColor: ui.c.border, borderRadius: 8, paddingHorizontal: 10, gap: 8,
              minHeight: compact ? 44 : 36 }]}>
              <Icon name="Search" size={15} color={ui.c.muted} />
              <TextInput ref={searchRef} value={search} onChangeText={setSearch} accessibilityLabel={t("Desk.search")}
                placeholder={t("Desk.search")} placeholderTextColor={ui.c.muted}
                style={[ui.s.grow, ui.s.body, { minHeight: compact ? 44 : 32 }]} />
              {search ? <IconBtn ui={ui} icon="X" label={t("Desk.clear")} onPress={() => setSearch("")} /> : null}
            </View>
          </View>
          {filter === "followUp" || !mine ? (
            <Text style={[ui.s.tiny, { paddingHorizontal: 15, paddingBottom: 8 }]}>
              {t(filter === "followUp" ? "Desk.followUpHint" : "Desk.onlyMine")}
            </Text>
          ) : null}
          {issues.hasMore && !errors.length ? (
            <Text style={[ui.s.tiny, { paddingHorizontal: 15, paddingBottom: 8 }]}>
              {t("Desk.followUpLimited", { a: issues.items.length })}
            </Text>
          ) : null}
          <SectionList
            key={String(mine) + filter}
            style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingHorizontal: 9, paddingBottom: 25 }}
            sections={sections} keyExtractor={item => item.key} stickySectionHeadersEnabled={false}
            initialNumToRender={12} maxToRenderPerBatch={8} windowSize={5}
            ListHeaderComponent={<>{errors.map((query, index) => <ErrorNote key={index} ui={ui}
              message={"status" in query && query.status === 404 ? t("Data.unsupported") : query.error!} onRetry={query.refresh} />)}</>}
            ListEmptyComponent={busy ? <LoadingRow ui={ui} /> : (
              <Empty ui={ui} icon="Inbox" title={emptyTitle} action={emptyAction} />
            )}
            renderSectionHeader={({ section }) => (
              <Text accessibilityRole="header" style={[ui.s.label, {
                backgroundColor: section.key === "recovered" ? ui.c.fill : withAlpha(tones[section.key], ui.c.dark ? 0.2 : 0.12),
                color: ui.c.fg, fontWeight: "600", borderRadius: 6, overflow: "hidden",
                paddingHorizontal: 10, paddingVertical: 6, marginVertical: 4,
              }]}>
                {t("Desk." + section.key)} · {section.data.length}
              </Text>
            )}
            renderItem={({ item, index, section }) => {
              const group = section.key;
              const chosen = selected?.key === item.key;
              const label = item.issue ? issueStatusLabel(item.issue, statuses) :
                group === "active" ? runStatusLabel(t, item) : t(item.reason ?? "Desk." + item.status);
              const fallback = item.info || (item.issue && t(!item.issue.assignee_id ? "model.7" :
                item.issue.assignee_type === "agent" ? "AgentDetail.23" : item.issue.assignee_type === "squad" ? "Nav.36" : "Execution.11"));
              const failed = group === "failed" || item.status === "failed" || item.status === "checkFailure";
              const info = failed && item.failureReason ? [item.failureReason, item.info].filter(Boolean).join(" · ") : fallback;
              const anyVisibleChosen = Boolean(selection && visibleRows.some(row => row.key === selection));
              const tabbable = chosen || (!anyVisibleChosen && section.key === sections[0]?.key && index === 0);
              return (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: chosen }}
                  aria-selected={chosen} tabIndex={tabbable ? 0 : -1} ref={markRow(item.key)}
                  onPress={() => chooseRow(item)}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [{ gap: 5, marginBottom: 4, padding: 10, borderRadius: 9, borderWidth: 1,
                    backgroundColor: chosen || pressed ? ui.c.fill : ui.c.canvas,
                    borderColor: chosen ? ui.c.border : hovered ? ui.c.line : "transparent" },
                    hovered && !chosen && { backgroundColor: ui.c.fillHover },
                    pressed && ui.s.pressed]}>
                  <View style={[ui.s.row, { gap: 7 }]}>
                    <Text numberOfLines={1} style={[ui.s.tiny, { maxWidth: "50%", color: item.issue ? ui.c.fg : tones[group] }]}>{label}</Text>
                    <Text numberOfLines={1} style={[ui.s.grow, ui.s.tiny]}>{item.identifier}</Text>
                    <Text style={ui.s.tiny}>{relTime(item.time)}</Text>
                  </View>
                  <Text style={ui.s.h3} numberOfLines={2}>{item.title}</Text>
                  {info ? <Text numberOfLines={1} style={ui.s.tiny}>{item.recovered ? t("Desk.recovered") + " · " : ""}{info}</Text> : null}
                </Pressable>
              );
            }}
          />
        </View>
        {!selected && split ? (
          <View style={[ui.s.grow, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
            <Empty ui={ui} icon="ListTodo" title={t("Desk.selectHint")} />
          </View>
        ) : null}
        {selected ? (
          <View style={ui.s.grow}>
            {stale ? (
              <View style={[ui.s.row, { gap: 6, flexWrap: "wrap", padding: 10, backgroundColor: ui.c.fill,
                borderBottomWidth: 1, borderColor: ui.c.line }]}>
                <Text style={[ui.s.muted, { flex: 1, minWidth: 140 }]}>{t("Desk.handled")}</Text>
                <Btn ui={ui} label={t("Desk.next")} icon="ArrowRight" onPress={chooseNext} />
                <IconBtn ui={ui} icon="X" label={t("Desk.closeDetail")} onPress={closeDetail} />
              </View>
            ) : null}
            <IssueDetailPage key={selected.key} issueId={selected.issueId} embedded={!showOnlyDetail || !split}
              focusComment={selected.status === "question" ? selected.commentId : undefined}
              startOnRun={!selected.issue && selected.status !== "question" && selected.status !== "action"}
              onSettled={id => setSettled(previous => previous.includes(id) ? previous : [...previous, id])}
              onClose={closeDetail}
              onExpand={split ? () => setExpanded(value => !value) : undefined} />
          </View>
        ) : null}
      </View>
      {creating ? <CreateIssueModal open onClose={() => setCreating(false)}
        onCreated={issue => { setCreating(false); if (issue) navigate("issue", { id: issue.id }); }} /> : null}
    </View>
  );
}
