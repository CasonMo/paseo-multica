import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { Btn, Chips, ErrorNote, Field, IconBtn, Select, type Ui } from "../../../ui/bits";
import { t } from "../../../i18n/i18n";
import { options, type Catalog, type Option } from "./data";
import { titleOptions } from "./board";
import {
  condition, defaults, dimensions, filterCount, group, groupKeys, laneField, scopes, sortKeys, validDay, validValue,
  type Condition, type DateRange, type FilterValue, type Group, type Scope, type ViewSettings,
} from "./view";

export type Controls = { ui: Ui; catalog: Catalog; close(): void };

export function Dialog({ ui, title, close, children, footer, busy }: {
  ui: Ui; title: string; close(): void; children: ReactNode; footer?: ReactNode; busy?: boolean;
}) {
  const { height } = useWindowDimensions();
  return (
    <Modal title={title} open onOpenChange={open => { if (!open && !busy) close(); }}>
      <Modal.Content>
        <ScrollView style={{ maxHeight: Math.max(160, height * 0.56) }} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 12, padding: 2 }}>
          {children}
        </ScrollView>
        {footer ? <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap", justifyContent: "flex-end", marginTop: 12 }]}>{footer}</View> : null}
      </Modal.Content>
    </Modal>
  );
}

export function LookupNote({ ui, catalog }: Omit<Controls, "close">) {
  const { failed, next } = catalog;
  if (failed?.error) return <ErrorNote ui={ui} message={failed.error} onRetry={failed.refresh} />;
  return next ? <Btn ui={ui} label={t("Views.moreOptions")} busy={next.loadingMore} onPress={next.loadMore} /> : null;
}

export function Toggle({ ui, value, label, onChange }: { ui: Ui; value: boolean; label: string; onChange(value: boolean): void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} accessibilityLabel={label}
      onPress={() => onChange(!value)} style={({ pressed }) => [ui.s.menuItem, pressed && ui.s.pressed]}>
      <Icon name={value ? "SquareCheck" : "Square"} color={value ? ui.c.brand : ui.c.muted} size={16} />
      <Text style={[ui.s.body, ui.s.grow]}>{label}</Text>
    </Pressable>
  );
}

export function PickValues({ ui, choices, values, change, multiple, limit = 50 }: {
  ui: Ui; choices: Option[]; values: string[]; change(values: string[]): void; multiple: boolean; limit?: number;
}) {
  const available = multiple ? choices.filter(option => !values.includes(option.value)) : choices;
  return (
    <View style={ui.s.gap6}>
      {multiple && values.length ? (
        <View style={[ui.s.row, ui.s.gap4, { flexWrap: "wrap" }]}>
          {values.map(value => {
            const label = choices.find(option => option.value === value)?.label ?? t("Views.unavailable");
            return (
              <Pressable key={value} accessibilityRole="button" accessibilityLabel={t("Views.remove", { a: label })}
                style={[ui.s.chip, { maxWidth: "100%", minHeight: 34 }]} onPress={() => change(values.filter(item => item !== value))}>
                <Text numberOfLines={1} style={[ui.s.chipText, { flexShrink: 1 }]}>{label}</Text>
                <Icon name="X" size={14} color={ui.c.muted} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {values.length < limit && (available.length || !values.length) ? (
        <Select ui={ui} value={multiple ? null : values[0]} options={available}
          placeholder={available.length ? t("Views.choose") : t("ApiExplorer.6")} disabled={!available.length}
          onChange={value => change(multiple ? [...values, value] : [value])} />
      ) : null}
    </View>
  );
}

export function ScopeDialog({ ui, catalog, close, scope, apply }: Controls & { scope: Scope; apply(value: Scope): void }) {
  const [draft, setDraft] = useState(scope);
  return (
    <Dialog ui={ui} title={t("Issues.28")} close={close}
      footer={<Btn ui={ui} tone="primary" label={t("Views.apply")} onPress={() => apply(draft)} />}>
      <Chips ui={ui} options={options(scopes)} value={draft.view}
        onChange={view => setDraft({ view: view as Scope["view"], project: draft.project })} />
      <Text style={ui.s.label}>{t("CreateIssue.project")}</Text>
      <Select ui={ui} options={[{ value: "", label: t("Issues.31") }, ...catalog.choices.project.slice(1)]}
        value={draft.project} placeholder={t("Views.unavailable")} onChange={project => setDraft({ project, view: draft.view })} />
      <LookupNote ui={ui} catalog={catalog} />
    </Dialog>
  );
}

function fieldOptions(catalog: Catalog, keys: string[]) {
  return keys.map(value => ({ value, label: catalog.label(value) }));
}

export function DisplayDialog({ ui, catalog, close, settings, titleLines, apply }: Controls & {
  settings: ViewSettings; titleLines: number; apply(value: ViewSettings, lines: number): void;
}) {
  const [draft, setDraft] = useState(settings);
  const [lines, setLines] = useState(String(titleLines));
  const lanes = draft.viewMode === "swimlane";
  const groups = groupKeys.filter(key => !lanes || !["status", "none"].includes(key));
  return (
    <Dialog ui={ui} title={t("Views.display")} close={close}
      footer={<Btn ui={ui} label={t("Views.apply")} tone="primary" onPress={() => apply(draft, Number(lines))} />}>
      <Text style={ui.s.label}>{t(lanes ? "Views.lanesBy" : "Views.groupBy")}</Text>
      <Select ui={ui} value={lanes ? laneField(draft.grouping) : draft.grouping}
        options={fieldOptions(catalog, [...groups, ...catalog.propertyKeys])} placeholder={t("Views.unavailable")}
        onChange={grouping => setDraft({ ...draft, grouping })} />
      <Text style={ui.s.label}>{t("Views.sortBy")}</Text>
      <Select ui={ui} value={draft.sortBy} options={fieldOptions(catalog, [...sortKeys, ...catalog.sortable])}
        placeholder={t("Views.unavailable")} onChange={sortBy => setDraft({
          ...draft, sortBy, sortDirection: ["updated_at", "created_at", "last_activity"].includes(sortBy) ? "desc" : "asc",
        })} />
      {draft.sortBy !== "position" ? (
        <Chips ui={ui} options={options({ asc: "Views.asc", desc: "Views.desc" })} value={draft.sortDirection}
          onChange={direction => setDraft({ ...draft, sortDirection: direction === "asc" ? "asc" : "desc" })} />
      ) : null}
      <Toggle ui={ui} label={t("Views.subIssues")} value={draft.showSubIssues}
        onChange={showSubIssues => setDraft({ ...draft, showSubIssues })} />
      {draft.viewMode === "board" || lanes ? (
        <>
          <Text style={ui.s.label}>{t("Views.titleLines")}</Text>
          <Chips ui={ui} value={lines} onChange={setLines} options={titleOptions.map(value => ({
            value: String(value), label: value ? t("Views.lines", { a: value }) : t("Views.unlimited"),
          }))} />
        </>
      ) : null}
      <LookupNote ui={ui} catalog={catalog} />
    </Dialog>
  );
}

const operatorKeys = {
  text: { contains: "Views.contains" }, url: { contains: "Views.contains" },
  number: { gt: "Views.gt", gte: "Views.gte", lt: "Views.lt", lte: "Views.lte" },
  date: { before: "Views.before", after: "Views.after" },
};

function RuleValues({ ui, catalog, rule, change }: Omit<Controls, "close"> & {
  rule: Condition; change(values: FilterValue[]): void;
}) {
  const property = catalog.propertyFor(rule.field);
  const choices = catalog.choices[rule.field];
  if (choices) return (
    <PickValues ui={ui} multiple choices={property ? [...choices, { value: "__none__", label: t("Views.unset") }] : choices}
      values={rule.values.filter((value): value is string => typeof value === "string")} change={change} />
  );
  if (!property) return <Text style={ui.s.muted}>{t("Views.unavailable")}</Text>;
  const operators = options({ equal: "Views.equal", ...operatorKeys[property.type as keyof typeof operatorKeys], unset: "Views.unset" });
  const values = rule.values.length ? rule.values : [""];
  return (
    <View style={ui.s.gap6}>
      {values.map((item, index) => {
        const op = typeof item === "string" ? item === "__none__" ? "unset" : "equal" : item.op;
        const text = typeof item === "string" ? op === "unset" ? "" : item : item.value;
        const update = (operator: string, value: string) => {
          const next = operator === "unset" ? "__none__" : operator === "equal" ? value : { op: operator, value };
          change(values.map((entry, position) => position === index ? next as FilterValue : entry));
        };
        return (
          <View key={index} style={ui.s.gap4}>
            <Select ui={ui} value={op} options={operators} onChange={value => update(value, text)} />
            {op !== "unset" ? (
              <Field ui={ui} value={text} onChangeText={value => update(op, value)} maxLength={4096}
                hint={property.type === "date" ? t("Views.dateHint") : undefined} />
            ) : null}
            {values.length > 1 ? <Btn ui={ui} label={t("SettingsSections.68")} onPress={() => change(values.filter((entry, pos) => pos !== index))} /> : null}
          </View>
        );
      })}
    </View>
  );
}

function filterValid(tree: Group, catalog: Catalog): boolean {
  return tree.children.every(node => {
    if (node.type === "group") return node.children.length > 0 && filterValid(node, catalog);
    const type = catalog.propertyFor(node.field)?.type;
    return node.values.length > 0 && node.values.every(value => value === "__none__" ||
      validValue(type === "url" || type === "multi_url" ? "text" : type ?? "text", typeof value === "string" ? value : value.value));
  });
}

function Rules({ ui, catalog, tree, change, depth = 0 }: Omit<Controls, "close"> & {
  tree: Group; change(value: Group): void; depth?: number;
}) {
  const fields = fieldOptions(catalog, [...Object.keys(dimensions), ...catalog.propertyKeys]);
  const append = (node: Group | Condition) => change({ ...tree, children: [...tree.children, node] });
  return (
    <View style={ui.s.gap8}>
      <Chips ui={ui} options={options({ all: "Views.matchAll", any: "Views.matchAny" })} value={tree.match}
        onChange={match => change({ ...tree, match: match === "any" ? "any" : "all" })} />
      {tree.children.map(node => {
        const update = (replacement: Condition | Group) =>
          change({ ...tree, children: tree.children.map(item => item === node ? replacement : item) });
        return (
          <View key={node.id} style={[ui.s.card, ui.s.gap6, { padding: 8 }]}>
            <View style={[ui.s.rowTop, ui.s.gap6]}>
              <View style={ui.s.grow}>
                {node.type === "condition" ? (
                  <Select ui={ui} value={node.field} options={fields} placeholder={t("Views.unavailable")}
                    onChange={field => update({ ...node, field, values: [] })} />
                ) : <Text style={ui.s.label}>{t("Views.group")}</Text>}
              </View>
              <IconBtn ui={ui} icon="X" label={t("SettingsSections.68")}
                onPress={() => change({ ...tree, children: tree.children.filter(item => item !== node) })} />
            </View>
            {node.type === "group" ? <Rules ui={ui} catalog={catalog} tree={node} change={update} depth={depth + 1} /> : (
              <>
                <Chips ui={ui} options={options({ is: "Views.is", not: "Views.isNot" })} value={node.negated ? "not" : "is"}
                  onChange={value => update({ ...node, negated: value === "not" })} />
                <RuleValues ui={ui} catalog={catalog} rule={node} change={values => update({ ...node, values })} />
              </>
            )}
          </View>
        );
      })}
      {tree.children.length < 40 ? (
        <View style={[ui.s.row, { flexWrap: "wrap" }]}>
          <Btn ui={ui} icon="Plus" label={t("Views.rule")} onPress={() => append(condition("status"))} />
          {depth < 2 ? <Btn ui={ui} icon="Plus" label={t("Views.group")} onPress={() => append(group([condition("status")]))} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Dates({ ui, value, change }: { ui: Ui; value: DateRange | null; change(value: DateRange | null): void }) {
  const ranges = options({ today: "Views.today", last_3_days: "Views.lastThree", last_7_days: "Views.lastSeven", custom: "Views.customDates" });
  return (
    <View style={ui.s.gap6}>
      <Text style={ui.s.label}>{t("Views.dateRange")}</Text>
      <Chips ui={ui} value={value?.field ?? "none"} options={options({ none: "Views.any", created_at: "IssueDetail.80", updated_at: "AgentDetail.32" })}
        onChange={field => change(field === "none" ? null : { ...(value ?? { preset: "today" }), field: field as DateRange["field"] })} />
      {value ? (
        <Select ui={ui} value={"preset" in value ? value.preset : "custom"} options={ranges}
          onChange={preset => change(preset === "custom" ? { field: value.field, from: "", to: "" } :
            { field: value.field, preset: preset as "today" | "last_3_days" | "last_7_days" })} />
      ) : null}
      {value && "from" in value ? (
        <View style={[ui.s.row, ui.s.gap6]}>
          <View style={ui.s.grow}><Field ui={ui} label={t("Views.from")} value={value.from} maxLength={10}
            placeholder={t("Views.dateHint")} onChangeText={from => change({ ...value, from })} /></View>
          <View style={ui.s.grow}><Field ui={ui} label={t("Views.to")} value={value.to} maxLength={10}
            placeholder={t("Views.dateHint")} onChangeText={to => change({ ...value, to })} /></View>
        </View>
      ) : null}
    </View>
  );
}

export function FilterDialog({ ui, catalog, close, settings, apply }: Controls & {
  settings: ViewSettings; apply(value: ViewSettings): void;
}) {
  const [draft, setDraft] = useState(settings);
  const range = draft.dateFilter;
  const valid = filterValid(draft.advancedFilter, catalog) && filterCount(draft.advancedFilter) <= 40 &&
    (!range || "preset" in range || (validDay(range.from) && validDay(range.to) && range.from <= range.to));
  return (
    <Dialog ui={ui} title={t("Views.advanced")} close={close} footer={
      <>
        <Btn ui={ui} label={t("Views.reset")} onPress={() => setDraft({
          ...draft, advancedFilter: defaults(draft.viewMode).advancedFilter, dateFilter: null, activity: "all", unreadFilter: false,
        })} />
        <Btn ui={ui} label={t("Views.apply")} tone="primary" disabled={!valid} onPress={() => apply(draft)} />
      </>
    }>
      <Rules ui={ui} catalog={catalog} tree={draft.advancedFilter} change={advancedFilter => setDraft({ ...draft, advancedFilter })} />
      <Dates ui={ui} value={range} change={dateFilter => setDraft({ ...draft, dateFilter })} />
      <Text style={ui.s.label}>{t("Views.work")}</Text>
      <Chips ui={ui} value={draft.activity} options={options({ all: "Views.any", running: "model.22", idle: "model.21" })}
        onChange={value => setDraft({ ...draft, activity: value as ViewSettings["activity"] })} />
      <Toggle ui={ui} label={t("Views.unread")} value={draft.unreadFilter} onChange={unreadFilter => setDraft({ ...draft, unreadFilter })} />
      <LookupNote ui={ui} catalog={catalog} />
      {!valid ? <Text style={[ui.s.tiny, { color: ui.c.danger }]}>{t("Views.invalid")}</Text> : null}
    </Dialog>
  );
}
