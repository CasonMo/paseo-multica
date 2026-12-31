import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Avatar, Dot, IconBtn, Tag, type Ui } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import { RunningChip, type WorkingAgent } from "../Execution";
import { t } from "../../../i18n/i18n";
import { issueStatusColor, relTime } from "../../../data/model";
import { IssueRow, PriorityMark } from "../../../ui/parts";
import { useBoardCounts, type Catalog } from "./data";
import { commentDelta, isAssigneeField, moveRequest } from "./board";
import { useStatusDrag } from "../../../platform/web";
import { useAction } from "../../projects/useAction";
import { groupRows, timeline, type Row } from "./issues";
import { laneField, localDay, priorities, sortKeys, type ViewSettings } from "./view";

type LayoutProps = {
  ui: Ui;
  small: boolean;
  titleLines: number;
  catalog: Catalog;
  settings: ViewSettings;
  issues: Row[];
  statusKeys: string[];
  working: Map<string, WorkingAgent>;
  open(id: string): void;
  create(status?: string, project?: string): void;
  sort(field: string): void;
  scrollY: number;
  onScrollY(value: number): void;
};

export function Layouts(props: LayoutProps) {
  const { ui, small, settings, issues, catalog, working, open, statusKeys, create, scrollY, onScrollY } = props;
  const { viewMode } = settings;
  const lanes = viewMode === "swimlane";
  const board = viewMode === "board";
  const grouping = lanes ? laneField(settings.grouping) : settings.grouping;
  const { scopeKey } = useWorkbench();
  const totals = useBoardCounts(board || lanes ? issues : null);
  const action = useAction(ui);
  const canDrag = board && grouping === "status" && catalog.canManage && !action.busy;
  const drag = useStatusDrag(canDrag, (id, from, status) => {
    const issue = issues.find(row => row.id === id && row.status === from);
    if (!issue) return;
    const request = moveRequest(issue, status, catalog.entries);
    if (request) action.run({
      request, success: t("IssueDetail.96"),
      confirm: { label: t("Views.move"), message: t("Views.moveConfirm", {
        a: issue.identifier, b: catalog.valueLabel("status", status),
      }) },
    });
  });
  const order = grouping === "status" ? statusKeys : grouping === "priority" ? priorities : [];
  const groups = [...groupRows(issues, grouping, order)].filter(([, rows]) => board || rows.length);
  const width = small ? 242 : 278;
  const names = new Map(issues.map(issue => [issue.id, issue.identifier + " " + issue.title]));

  const heading = (key: string, rows: Row[], field = grouping) => {
    if (field === "none") return null;
    const status = field === "status" ? catalog.entries.find(entry => entry.key === key) : null;
    const title = field === "parent" ? (key ? names.get(key) ?? t("Views.otherParent") : t("Views.noParent")) :
      rows.length ? catalog.text(rows[0], field) : catalog.valueLabel(field, key);
    const canCreate = (field === "status" && status) || (field === "project" && key);
    return (
      <View style={[ui.s.row, ui.s.gap6, { paddingHorizontal: 8, minHeight: 38, backgroundColor: ui.c.fill, borderRadius: 8 }]}>
        {status?.color ? <Dot color={status.color} /> : null}
        <Text numberOfLines={1} style={[ui.s.h3, { flexShrink: 1, maxWidth: small ? 180 : 360 }]}>{title || t("Views.unset")}</Text>
        <Text style={ui.s.tiny}>{rows.length}</Text>
        {canCreate ? (
          <IconBtn ui={ui} icon="Plus" label={t("Issues.53", { a: title })}
            onPress={() => field === "project" ? create(undefined, key) : create(key)} />
        ) : null}
      </View>
    );
  };
  const card = (issue: Row) => {
    const running = working.get(issue.id);
    const assignee = catalog.text(issue, "assignee");
    const total = totals.get(issue.id)?.total;
    const added = total === undefined ? 0 : commentDelta(scopeKey, issue.id, total);
    const labels = issue.labels ?? [];
    const accessible = [names.get(issue.id), catalog.text(issue, "label"),
      total !== undefined && t("Views.commentTotal", { a: total }), added > 0 && t("Views.newComments", { a: added })];
    const details: ReactNode[] = [];
    if (issue.project_id) details.push(catalog.text(issue, "project"));
    for (const property of catalog.properties) {
      const text = catalog.text(issue, `property:${property.id}`);
      if (!text) continue;
      const label = t("Views.change", { a: property.name, b: text });
      if (details.length) details.push(" · ");
      if (isAssigneeField(property.name)) {
        accessible.push(label);
        details.push(<Icon key={property.id} name="User" size={12} color={ui.c.muted} />, "\u00a0", text);
      } else details.push(label);
    }
    return (
      <Pressable key={issue.id} ref={drag.source(issue.id, issue.status)} accessibilityRole="button"
        accessibilityLabel={accessible.filter(Boolean).join(", ")} onPress={() => open(issue.id)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.card,
          ui.s.gap6,
          { borderColor: running ? ui.c.success : ui.c.border, padding: 10 },
          hovered && { borderColor: ui.c.faint },
          pressed && ui.s.pressed,
        ]}>
        <View style={[ui.s.row, ui.s.gap6]}>
          <Text style={[ui.s.idText, ui.s.grow]} numberOfLines={1}>{issue.identifier}</Text>
          <PriorityMark ui={ui} priority={issue.priority} />
        </View>
        <Text numberOfLines={props.titleLines || undefined} style={ui.s.h2}>{issue.title}</Text>
        {labels.length ? (
          <View style={[ui.s.row, ui.s.gap4, { flexWrap: "wrap" }]}>
            {labels.map(label => (
              <View key={label.id} style={{ maxWidth: "100%" }}>
                <Tag ui={ui} label={label.name} color={/^#[\da-f]{6}$/i.test(label.color) ? label.color : ui.c.muted} />
              </View>
            ))}
          </View>
        ) : null}
        <View style={[ui.s.row, ui.s.gap6]}>
          <Dot color={issueStatusColor(issue, catalog.entries)} />
          <Text style={[ui.s.tiny, ui.s.grow]} numberOfLines={1}>{catalog.text(issue, "status")}</Text>
          <Text style={ui.s.tiny}>{catalog.text(issue, "due_date") || relTime(issue.updated_at)}</Text>
        </View>
        {details.length ? <Text numberOfLines={2} style={ui.s.tiny}>{details}</Text> : null}
        <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
          {running ? <RunningChip ui={ui} agent={running} compact /> : (
            <>
              {issue.assignee_id ? <Avatar ui={ui} name={assignee} size={19} /> : null}
              <Text style={[ui.s.tiny, ui.s.grow]} numberOfLines={1}>{assignee}</Text>
            </>
          )}
          {total !== undefined ? (
            <View style={[ui.s.row, ui.s.gap4, { marginLeft: "auto" }]}>
              <Icon name="MessageSquare" size={13} color={ui.c.muted} />
              <Text style={ui.s.tiny}>{total}</Text>
              {added > 0 ? <Tag ui={ui} tone="accent" label={t("Views.newComments", { a: added })} /> : null}
            </View>
          ) : null}
        </View>
      </Pressable>
    );
  };

  if (board && grouping === "none") return (
    <ScrollBox offset={scrollY} onOffset={onScrollY} contentContainerStyle={[ui.s.rowTop, ui.s.gap8, { padding: 10, flexWrap: "wrap" }]}>
      {issues.map(issue => <View key={issue.id} style={{ width, maxWidth: "100%" }}>{card(issue)}</View>)}
    </ScrollBox>
  );
  if (board) return (
    <>
      {action.dialog}
      <ScrollBox horizontal offset={scrollY} onOffset={onScrollY} contentContainerStyle={[ui.s.gap12, { flexGrow: 1, padding: 10 }]}>
        {groups.map(([key, rows]) => (
          <View key={key} ref={drag.target(catalog.entries.find(entry => entry.key === key)?.key)}
            style={[ui.s.gap8, {
              width, flexGrow: 1, backgroundColor: ui.c.fill, borderRadius: 10, padding: 4,
              borderWidth: 2, borderColor: drag.over === key ? ui.c.brand : "transparent",
            }]}>
            {heading(key, rows)}
            <ScrollView nestedScrollEnabled contentContainerStyle={ui.s.gap8}>
              {rows.map(card)}
              {!rows.length ? <Text style={[ui.s.tiny, { textAlign: "center", paddingVertical: 16 }]}>{t("Issues.54")}</Text> : null}
            </ScrollView>
          </View>
        ))}
      </ScrollBox>
    </>
  );

  const grouped = (render: (issue: Row) => ReactNode) => groups.map(([key, rows]) => (
    <View key={key}>
      {heading(key, rows)}
      {rows.map(issue => (
        <View key={issue.id} style={[ui.s.row, { minHeight: 42, borderBottomWidth: 1, borderBottomColor: ui.c.line }]}>
          {render(issue)}
        </View>
      ))}
    </View>
  ));
  if (viewMode === "list") return (
    <ScrollBox offset={scrollY} onOffset={onScrollY} contentContainerStyle={{ padding: small ? 6 : 12 }}>
      {grouped(issue => small ? (
        <Pressable accessibilityRole="button" accessibilityLabel={names.get(issue.id)} onPress={() => open(issue.id)}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            ui.s.grow,
            ui.s.gap4,
            { paddingVertical: 9, paddingHorizontal: 6, borderRadius: 8 },
            hovered && ui.s.hoverSurface,
            pressed && ui.s.pressed,
          ]}>
          <View style={[ui.s.row, ui.s.gap6]}>
            <Dot color={issueStatusColor(issue, catalog.entries)} />
            <Text style={ui.s.idText}>{issue.identifier}</Text>
            <Text numberOfLines={1} style={[ui.s.tiny, ui.s.grow]}>{catalog.text(issue, "status")}</Text>
            <PriorityMark ui={ui} priority={issue.priority} />
          </View>
          <Text numberOfLines={2} style={ui.s.h2}>{issue.title}</Text>
          <Text numberOfLines={1} style={ui.s.tiny}>
            {[working.get(issue.id)?.name || catalog.text(issue, "assignee"), catalog.text(issue, "due_date")].filter(Boolean).join(" · ")}
          </Text>
        </Pressable>
      ) : (
        <View style={ui.s.grow}>
          <IssueRow ui={ui} issue={issue} statuses={catalog.entries} running={working.get(issue.id)}
            subtitle={catalog.text(issue, "assignee")} onPress={() => open(issue.id)} />
        </View>
      ))}
    </ScrollBox>
  );

  const grid = (size: number, header: ReactNode, body: ReactNode) => (
    <ScrollBox horizontal offset={scrollY} onOffset={onScrollY} contentContainerStyle={{ minWidth: "100%", paddingHorizontal: 8 }}>
      <View style={{ width: size, flexGrow: 1 }}>
        <View style={[ui.s.row, { minHeight: 42, backgroundColor: ui.c.canvas }]}>{header}</View>
        <ScrollView nestedScrollEnabled contentContainerStyle={{ paddingBottom: 12 }}>{body}</ScrollView>
      </View>
    </ScrollBox>
  );
  if (lanes) {
    const columns = groupRows(issues, "status", statusKeys);
    return grid(columns.size * width, [...columns].map(([key, rows]) => (
      <View key={key} style={{ width, paddingRight: 6 }}>{heading(key, rows, "status")}</View>
    )), groups.map(([key, rows]) => {
      const cells = groupRows(rows, "status");
      return (
        <View key={key}>
          {heading(key, rows)}
          <View style={[ui.s.rowTop, { paddingVertical: 8 }]}>
            {[...columns.keys()].map(status => (
              <View key={status} style={[ui.s.gap6, { width, paddingRight: 6 }]}>
                {cells.get(status)?.map(card) ?? <View style={{ height: 44, backgroundColor: ui.c.fill, borderRadius: 8 }} />}
              </View>
            ))}
          </View>
        </View>
      );
    }));
  }
  const nameWidth = small ? 178 : 280;
  const nameCell = (issue: Row, subtitle: string) => (
    <View style={{ width: nameWidth, padding: 6 }}>
      <Text style={ui.s.h3} numberOfLines={1}>{issue.title}</Text>
      <Text style={ui.s.tiny} numberOfLines={1}>{subtitle}</Text>
    </View>
  );
  if (viewMode === "table") {
    const columns = ["title", "status", "priority", "assignee", "project", "label", "start_date", "due_date", "creator", "updated_at", ...catalog.propertyKeys];
    const cellWidth = (field: string) => field === "title" ? nameWidth : 144;
    return grid(nameWidth + 144 * (columns.length - 1), columns.map(field => {
      const sortable = sortKeys.includes(field) || catalog.sortable.includes(field);
      return (
        <Pressable key={field} accessibilityRole={sortable ? "button" : "header"} disabled={!sortable}
          accessibilityLabel={catalog.label(field)} onPress={() => props.sort(field)}
          style={[ui.s.row, ui.s.gap4, { width: cellWidth(field), paddingHorizontal: 6, minHeight: 40 }]}>
          <Text numberOfLines={1} style={[ui.s.h3, { flexShrink: 1 }]}>{catalog.label(field)}</Text>
          {sortable ? <Icon size={13} color={field === settings.sortBy ? ui.c.brand : ui.c.muted}
            name={field !== settings.sortBy ? "ArrowUpDown" : settings.sortDirection === "asc" ? "ArrowUp" : "ArrowDown"} /> : null}
        </Pressable>
      );
    }), grouped(issue => (
      <Pressable accessibilityRole="button" accessibilityLabel={names.get(issue.id)} onPress={() => open(issue.id)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.row,
          ui.s.grow,
          hovered && ui.s.hoverSurface,
          pressed && ui.s.pressed,
        ]}>
        {nameCell(issue, issue.identifier)}
        {columns.slice(1).map(field => (
          <View key={field} style={[ui.s.row, ui.s.gap6, { width: cellWidth(field), paddingHorizontal: 6 }]}>
            {field === "status" ? <Dot color={issueStatusColor(issue, catalog.entries)} /> : null}
            <Text style={[ui.s.muted, ui.s.grow]} numberOfLines={2}>{catalog.text(issue, field)}</Text>
          </View>
        ))}
      </Pressable>
    )));
  }

  const scale = timeline(issues, localDay());
  return grid(nameWidth + scale.width, (
    <>
      <Text style={[ui.s.h3, { width: nameWidth, paddingLeft: 6 }]}>{t("Views.schedule")}</Text>
      <View style={{ width: scale.width, height: 30, overflow: "hidden" }}>
        {scale.ticks.map(tick => (
          <Text key={tick.date} style={[ui.s.tiny, { position: "absolute", top: 7, left: tick.left }]}>{tick.date}</Text>
        ))}
      </View>
    </>
  ), grouped(issue => {
    const span = scale.spans.get(issue.id);
    const dates = [catalog.text(issue, "start_date"), catalog.text(issue, "due_date")].filter(Boolean);
    const subtitle = !span ? t("Views.unscheduled") : span.reversed ? t("Views.reversed") :
      dates.length === 2 ? dates.join(" – ") : t(issue.start_date ? "Views.starts" : "Views.due", { a: dates[0] });
    const barWidth = span ? Math.max(6, (span.end - span.start + 1) * scale.unit) : 0;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${names.get(issue.id)} ${subtitle}`} onPress={() => open(issue.id)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          ui.s.row,
          ui.s.grow,
          hovered && ui.s.hoverSurface,
          pressed && ui.s.pressed,
        ]}>
        {nameCell(issue, subtitle)}
        <View style={{ width: scale.width, height: 48, justifyContent: "center", overflow: "hidden" }}>
          {scale.ticks.map(tick => (
            <View key={tick.date} style={{ position: "absolute", height: "100%", width: 1, left: tick.left, backgroundColor: ui.c.line }} />
          ))}
          {span ? (
            <View style={{
              marginLeft: Math.min(scale.width - barWidth, (span.start - scale.first) * scale.unit), width: barWidth,
              backgroundColor: span.reversed ? ui.c.danger : issueStatusColor(issue, catalog.entries), height: 15, borderRadius: 5,
            }} />
          ) : null}
          {scale.today != null ? <View accessibilityLabel={t("Views.today")} style={{
            position: "absolute", left: scale.today, height: "100%", width: 1, backgroundColor: ui.c.brand,
          }} /> : null}
        </View>
      </Pressable>
    );
  }));
}

function ScrollBox({
  horizontal = false,
  offset,
  onOffset,
  contentContainerStyle,
  children,
}: {
  horizontal?: boolean;
  offset: number;
  onOffset(value: number): void;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const ref = useRef<ScrollView>(null);
  useEffect(() => {
    if (!offset) return;
    ref.current?.scrollTo(horizontal ? { x: offset, y: 0, animated: false } : { x: 0, y: offset, animated: false });
  }, []);
  return (
    <ScrollView
      ref={ref}
      horizontal={horizontal}
      contentContainerStyle={contentContainerStyle}
      onScroll={(event) => {
        const { contentOffset } = event.nativeEvent;
        onOffset(horizontal ? contentOffset.x : contentOffset.y);
      }}
      scrollEventThrottle={100}
    >
      {children}
    </ScrollView>
  );
}
