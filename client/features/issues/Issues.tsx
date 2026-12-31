import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { DisplayDialog, FilterDialog, ScopeDialog } from "./views/Controls";
import { useCatalog, useRows } from "./views/data";
import { Layouts } from "./views/Layouts";
import { boardTitleLines, saveTitleLines } from "./views/board";
import { SavedViews } from "./views/SavedViews";
import {
  columnKeys, defaults, filterCount, laneField, modes, routeScope, scopes,
  type Mode, type SavedView, type Scope, type ViewSettings,
} from "./views/view";
import { Btn, Empty, ErrorNote, IconBtn, LoadingRow, LoadMore, useUi } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { useWorkingAgents } from "./Execution";
import { t } from "../../i18n/i18n";
import { CreateIssueModal } from "./IssueCreate";

type Panel = "scope" | "filter" | "display" | "saved";
type IssueListMemory = {
  scope: Scope;
  settings: ViewSettings;
  active: SavedView | null;
  search: string;
  scroll: Record<string, number>;
};
const issueListMemory = new Map<string, IssueListMemory>();

export function IssuesPage() {
  const { api, scopeKey, theme, compact, narrow, params, navigate } = useWorkbench();
  const ui = useUi(theme, compact);
  const initialScope = routeScope(params);
  const remembered = issueListMemory.get(scopeKey);
  const sameScope = Boolean(remembered && remembered.scope.view === initialScope.view && remembered.scope.project === initialScope.project);
  const [width, setWidth] = useState(0);
  const small = compact || (width ? width < 720 : narrow);
  const [scope, setScope] = useState<Scope>(initialScope);
  const [settings, setSettings] = useState<ViewSettings>(() => remembered?.settings ?? defaults(compact ? "list" : "board"));
  const [active, setActive] = useState<SavedView | null>(() => sameScope ? remembered?.active ?? null : null);
  const [search, setSearch] = useState(() => remembered?.search ?? "");
  const scrollByMode = useRef<Record<string, number>>(sameScope && remembered ? { ...remembered.scroll } : {});
  const [panel, setPanel] = useState<Panel | null>(null);
  const [titleLines, setTitleLines] = useState(() => boardTitleLines(scopeKey));
  const [creating, setCreating] = useState<{ status?: string; project?: string } | null>(null);
  const input = useRef<TextInput>(null);
  const working = useWorkingAgents(api, scopeKey);
  const catalog = useCatalog(panel === "filter");
  const paged = useRows(scope, settings, catalog, working);
  const visible = paged.items;
  const statusKeys = columnKeys(scope.view, catalog.entries, settings.advancedFilter);
  const count = filterCount(settings.advancedFilter) + Number(Boolean(settings.dateFilter)) +
    Number(settings.activity !== "all") + Number(settings.unreadFilter);
  const grouping = settings.viewMode === "swimlane" ? laneField(settings.grouping) : settings.grouping;
  const projectName = scope.project ? catalog.valueLabel("project", scope.project) : t("Issues.31");
  const emptyBoard = !paged.error && !paged.hasMore && settings.viewMode === "board" && grouping === "status" && statusKeys.length > 0;

  useEffect(() => {
    const next = routeScope(params);
    if (next.view !== scope.view || next.project !== scope.project) {
      setScope(next);
      setActive(null);
      setPanel(null);
      scrollByMode.current = {};
    }
    if (params.create === "1") setCreating({ project: next.project });
    if (params.focus === "search") input.current?.focus();
  }, [params]);

  useEffect(() => {
    issueListMemory.set(scopeKey, {
      scope,
      settings,
      active,
      search,
      scroll: { ...scrollByMode.current },
    });
  }, [scopeKey, scope, settings, active, search]);

  useEffect(() => {
    const value = search.trim();
    if (value === settings.search) return;
    const timer = setTimeout(() => setSettings(current => ({ ...current, search: value })), 300);
    return () => clearTimeout(timer);
  }, [search, settings.search]);

  const close = () => setPanel(null);
  const controls = { ui, catalog, close };
  const selectScope = (next: Scope, saved: SavedView | null = null) => {
    setScope(next);
    setActive(saved);
    scrollByMode.current = {};
    close();
    navigate("issues", { view: next.view, ...(next.project && { project: next.project }) });
  };
  const apply = (next: ViewSettings) => {
    setSettings(next);
    close();
  };
  const sort = (sortBy: string) => {
    const desc = sortBy === settings.sortBy ? settings.sortDirection === "asc" : sortBy.endsWith("_at");
    setSettings({ ...settings, sortBy, sortDirection: desc ? "desc" : "asc" });
  };
  const open = (id: string) => navigate("issue", { id });
  const rememberScroll = (value: number) => {
    scrollByMode.current[settings.viewMode] = value;
    const saved = issueListMemory.get(scopeKey);
    if (saved) saved.scroll[settings.viewMode] = value;
  };
  const create = (status?: string, project?: string) => setCreating({ status, project: project ?? scope.project });
  const closeCreate = () => {
    setCreating(null);
    if (params.create) {
      const { create: omitted, ...rest } = params;
      navigate("issues", rest);
    }
  };
  const scopeButton = (icon: string, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setPanel("scope")}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        ui.s.chip,
        { minHeight: small ? 40 : 36, maxWidth: small ? "44%" : 220, flexShrink: 1 },
        hovered && { backgroundColor: ui.c.fillHover },
        pressed && ui.s.pressed,
      ]}>
      <Icon name={icon} size={14} color={ui.c.muted} />
      <Text style={[ui.s.h3, { flexShrink: 1 }]} numberOfLines={1}>{label}</Text>
      <Icon name="ChevronDown" size={12} color={ui.c.muted} />
    </Pressable>
  );
  return (
    <View style={ui.s.grow} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <View style={[ui.s.gap6, { padding: small ? 8 : 12, borderBottomWidth: 1, borderBottomColor: ui.c.line }]}>
        <Text numberOfLines={1} style={[ui.s.title, { fontSize: small ? 18 : 20 }]}>{t("Desk.issues")}</Text>
        <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
          {scopeButton(scope.view === "mine" ? "CircleUser" : "ListChecks", t(scopes[scope.view]))}
          {scopeButton("FolderKanban", projectName)}
          {scope.project ? <IconBtn ui={ui} icon="X" label={t("Issues.14")} onPress={() => selectScope({ view: scope.view, project: "" })} /> : null}
          <View style={[ui.s.row, ui.s.gap4, ui.s.input, { flexGrow: 1, flexBasis: 135, paddingVertical: 0, minHeight: small ? 40 : 36 }]}>
            <Icon name="Search" size={14} color={ui.c.muted} />
            <TextInput ref={input} value={search} maxLength={200} onChangeText={setSearch} accessibilityLabel={t("Issues.18")}
              placeholder={t("Issues.18")} placeholderTextColor={ui.c.faint} autoCapitalize="none" autoCorrect={false}
              style={[ui.s.grow, { color: ui.c.fg, fontSize: 14, paddingVertical: 6 }]} />
            {search ? <IconBtn ui={ui} label={t("Views.clearSearch")} icon="X" onPress={() => setSearch("")} /> : null}
          </View>
          <Btn ui={ui} icon="SlidersHorizontal" label={count ? t("Views.filterCount", { a: count }) : t("Views.filter")}
            onPress={() => setPanel("filter")} style={count ? ui.s.chipActive : undefined} />
          <Btn ui={ui} label={t("Nav.10")} icon="Plus" tone="primary" onPress={() => create()} />
        </View>
        <View style={[ui.s.row, ui.s.gap4, { flexWrap: "wrap" }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 1, flexBasis: small ? "100%" : 420 }}
            contentContainerStyle={[ui.s.row, ui.s.gap4]}>
            {(Object.keys(modes) as Mode[]).map(viewMode => {
              const [key, icon] = modes[viewMode];
              const current = settings.viewMode === viewMode;
              return (
                <Pressable key={viewMode} accessibilityRole="button" accessibilityLabel={t(key)} accessibilityState={{ selected: current }}
                  onPress={() => setSettings({ ...settings, viewMode })}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    ui.s.chip,
                    { minHeight: small ? 40 : 36, minWidth: small ? 44 : 38 },
                    current && ui.s.chipActive,
                    hovered && !current && { backgroundColor: ui.c.fillHover },
                    pressed && ui.s.pressed,
                  ]}>
                  <Icon name={icon} color={current ? ui.c.brand : ui.c.muted} size={14} />
                  {current || width >= 510 ? <Text style={current ? ui.s.chipTextActive : ui.s.chipText}>{t(key)}</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Views.display")} onPress={() => setPanel("display")}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              ui.s.menuItem,
              { maxWidth: small ? "52%" : 250, minHeight: small ? 40 : 36 },
              hovered && { backgroundColor: ui.c.fillHover },
              pressed && ui.s.pressed,
            ]}>
            <Icon name={settings.sortDirection === "asc" ? "ArrowUp" : "ArrowDown"} size={15} color={ui.c.muted} />
            <Text numberOfLines={1} style={[ui.s.chipText, { flexShrink: 1 }]}>
              {t("Views.summary", { a: catalog.label(grouping), b: catalog.label(settings.sortBy) })}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Views.saved")} onPress={() => setPanel("saved")}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              ui.s.menuItem,
              { maxWidth: small ? "45%" : 190, minHeight: small ? 40 : 36 },
              hovered && { backgroundColor: ui.c.fillHover },
              pressed && ui.s.pressed,
            ]}>
            <Icon name="Bookmark" size={15} color={active ? ui.c.brand : ui.c.muted} />
            <Text numberOfLines={1} style={[ui.s.chipText, { flexShrink: 1 }]}>{active?.name ?? t("Views.saved")}</Text>
          </Pressable>
        </View>
      </View>

      {paged.fallback ? <Text style={[ui.s.tiny, { paddingHorizontal: 12 }]}>{t("Views.fallback", { a: visible.length })}</Text> : null}
      {paged.fallback && scope.view === "mine" && catalog.agents.error ? (
        <ErrorNote ui={ui} message={catalog.agents.error} onRetry={catalog.agents.refresh} />
      ) : paged.fallback && scope.view === "mine" && catalog.agents.hasMore ? (
        <Btn ui={ui} label={t("Views.moreOptions")} busy={catalog.agents.loadingMore} onPress={catalog.agents.loadMore} />
      ) : null}
      {paged.error ? <ErrorNote ui={ui} message={paged.error} onRetry={paged.hasMore ? paged.loadMore : paged.refresh} /> : null}
      {paged.loading && !visible.length ? <LoadingRow ui={ui} /> : visible.length || emptyBoard ? (
        <Layouts key={settings.viewMode} ui={ui} small={small} catalog={catalog} settings={settings} issues={visible}
          titleLines={titleLines}
          statusKeys={statusKeys} working={working} open={open} create={create} sort={sort}
          scrollY={scrollByMode.current[settings.viewMode] ?? 0} onScrollY={rememberScroll} />
      ) : !paged.error ? (
        <ScrollView style={ui.s.grow}>
          <Empty ui={ui} icon="Inbox" title={t("Issues.24")} description={t(paged.hasMore ? "Views.nextPage" : "Issues.26")}
            action={paged.hasMore ? undefined : <Btn ui={ui} label={t("Issues.27")} icon="Plus" onPress={() => create()} />} />
        </ScrollView>
      ) : null}
      <View style={{ borderTopWidth: 1, borderTopColor: ui.c.line, paddingHorizontal: 6 }}>
        <LoadMore ui={ui} loaded={paged.loaded} total={paged.total} hasMore={paged.hasMore}
          loading={paged.loading} loadingMore={paged.loadingMore || paged.loading} onLoadMore={paged.loadMore} />
      </View>
      {panel === "scope" ? <ScopeDialog {...controls} scope={scope} apply={selectScope} /> : null}
      {panel === "filter" ? <FilterDialog {...controls} settings={settings} apply={apply} /> : null}
      {panel === "display" ? <DisplayDialog {...controls} settings={settings} titleLines={titleLines}
        apply={(next, lines) => {
          if (lines !== titleLines) {
            saveTitleLines(scopeKey, lines);
            setTitleLines(lines);
          }
          apply(next);
        }} /> : null}
      {panel === "saved" ? (
        <SavedViews {...controls} active={active} scope={scope} settings={{ ...settings, search }} onSaved={setActive}
          apply={(saved, next, value) => { setSettings(value); setSearch(value.search); selectScope(next, saved); }} />
      ) : null}
      {creating ? (
        <CreateIssueModal open projectId={creating.project || null} initialStatus={creating.status} onClose={closeCreate}
          onCreated={issue => { closeCreate(); if (issue?.id) open(issue.id); }} />
      ) : null}
    </View>
  );
}
