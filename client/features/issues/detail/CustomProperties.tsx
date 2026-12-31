import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { t } from "../../../i18n/i18n";
import type { IssuePropertyValue } from "../../../data/model";
import { useWorkbench } from "../../../app/context";
import { DateSelect } from "../../../ui/DateSelect";
import { IconBtn, Select, type Ui } from "../../../ui/bits";
import type { Property } from "../views/issues";
import { parsePropertyDraft, validDateOnly } from "./propertyDraft";

type Member = { id: string; name: string; avatar_url?: string | null };
type Option = { value: string; label: string; icon?: string; color?: string };

export function CustomProperties({
  ui,
  issueId,
  properties,
  values,
  members,
  canManage,
  onChanged,
}: {
  ui: Ui;
  issueId: string;
  properties: Property[];
  values: Record<string, IssuePropertyValue>;
  members: Member[];
  canManage: boolean;
  onChanged(): void;
}) {
  const { api, toast } = useWorkbench();
  const [saving, setSaving] = useState<string | null>(null);
  if (!properties.length) return null;
  const save = async (property: Property, next: IssuePropertyValue | undefined) => {
    if (!canManage || saving) return;
    setSaving(property.id);
    const path = `/api/issues/${issueId}/properties/${property.id}`;
    const result = next === undefined
      ? await api({ method: "DELETE", path })
      : await api({ method: "PUT", path, body: { value: next } });
    setSaving(null);
    if (!result.ok) {
      toast.error(result.error ?? t("AgentDetail.42"));
      return;
    }
    onChanged();
  };
  return (
    <View style={{ gap: 4 }}>
      {properties.map(property => (
        <PropertyRow
          key={property.id}
          ui={ui}
          property={property}
          value={values[property.id]}
          members={members}
          disabled={!canManage || saving !== null}
          busy={saving === property.id}
          onSave={next => void save(property, next)}
        />
      ))}
    </View>
  );
}

function PropertyRow({
  ui,
  property,
  value,
  members,
  disabled,
  busy,
  onSave,
}: {
  ui: Ui;
  property: Property;
  value: IssuePropertyValue | undefined;
  members: Member[];
  disabled: boolean;
  busy: boolean;
  onSave(value: IssuePropertyValue | undefined): void;
}) {
  const memberOptions = members.filter(member => member.id).map(member => ({
    value: `member:${member.id}`,
    label: member.name || t("Execution.11"),
    icon: "User",
  }));
  let control: ReactNode;
  if (property.type === "select") {
    const current = typeof value === "string" ? value : "";
    const options: Option[] = [
      { value: "", label: t("Views.unset") },
      ...(property.config.options ?? []).map(option => ({
        value: option.id,
        label: option.name,
        color: option.color,
      })),
    ];
    if (current && !options.some(option => option.value === current)) {
      options.push({ value: current, label: t("Views.unavailable") });
    }
    control = (
      <Select
        ui={ui}
        inline
        value={current}
        disabled={disabled}
        onChange={next => onSave(next || undefined)}
        options={options}
      />
    );
  } else if (property.type === "checkbox") {
    const current = value === true ? "true" : value === false ? "false" : "";
    control = (
      <Select
        ui={ui}
        inline
        searchable={false}
        value={current}
        disabled={disabled}
        onChange={next => onSave(next ? next === "true" : undefined)}
        options={[
          { value: "", label: t("Views.unset") },
          { value: "true", label: t("Views.yes") },
          { value: "false", label: t("Views.no") },
        ]}
      />
    );
  } else if (property.type === "actor") {
    const current = typeof value === "string" ? value : "";
    const options: Option[] = [{ value: "", label: t("Views.unset") }, ...memberOptions];
    if (current && !options.some(option => option.value === current)) {
      options.push({ value: current, label: t("Views.unavailable"), icon: "User" });
    }
    control = (
      <Select
        ui={ui}
        inline
        value={current}
        disabled={disabled}
        onChange={next => onSave(next || undefined)}
        options={options}
      />
    );
  } else if (property.type === "multi_select" || property.type === "multi_actor") {
    const options: Option[] = property.type === "multi_actor"
      ? memberOptions
      : (property.config.options ?? []).map(option => ({
          value: option.id,
          label: option.name,
          color: option.color,
        }));
    control = <MultiValueEditor ui={ui} value={value} options={options} disabled={disabled} busy={busy} onChange={onSave} />;
  } else if (property.type === "date") {
    control = <DatePropertyEditor ui={ui} value={typeof value === "string" ? value : ""} disabled={disabled} onSave={onSave} />;
  } else if (["text", "url", "number", "multi_text", "multi_url"].includes(property.type)) {
    control = <DraftPropertyEditor ui={ui} type={property.type} value={value} disabled={disabled} busy={busy} onSave={onSave} />;
  } else {
    control = <Text style={ui.s.tiny}>{t("Detail.unsupportedProperty")}</Text>;
  }
  return (
    <View style={[ui.s.row, { gap: 8, minHeight: 32, paddingHorizontal: 7, alignItems: "flex-start" }]}>
      <Text numberOfLines={1} style={{ width: 64, fontSize: 13, color: ui.c.muted, paddingTop: ui.compact ? 12 : 7 }}>
        {property.name}
      </Text>
      <View style={{ flex: 1, minWidth: 0 }}>{control}</View>
    </View>
  );
}

function MultiValueEditor({
  ui,
  value,
  options,
  disabled,
  busy,
  onChange,
}: {
  ui: Ui;
  value: IssuePropertyValue | undefined;
  options: Option[];
  disabled: boolean;
  busy: boolean;
  onChange(value: IssuePropertyValue | undefined): void;
}) {
  const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const remaining = options.filter(option => !selected.includes(option.value));
  return (
    <View style={{ gap: 4 }}>
      {selected.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {selected.map(id => {
            const option = options.find(item => item.value === id);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={t("AgentDetail.88", { a: option?.label ?? id })}
                disabled={disabled || busy}
                onPress={() => {
                  const next = selected.filter(item => item !== id);
                  onChange(next.length ? next : undefined);
                }}
                style={({ pressed }) => [
                  ui.s.row,
                  { gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: ui.c.fill },
                  pressed && ui.s.pressed,
                ]}
              >
                {option?.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: option.color }} /> : null}
                <Text numberOfLines={1} style={{ fontSize: 12, color: ui.c.fg }}>{option?.label ?? id}</Text>
                {!disabled && !busy ? <Icon name="X" size={10} color={ui.c.muted} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {!disabled && remaining.length > 0 ? (
        <Select
          ui={ui}
          inline
          value={null}
          placeholder={t("Views.choose")}
          disabled={disabled || busy}
          onChange={next => {
            if (next) onChange([...selected, next]);
          }}
          options={remaining}
        />
      ) : null}
    </View>
  );
}

function DatePropertyEditor({
  ui,
  value,
  disabled,
  onSave,
}: {
  ui: Ui;
  value: string;
  disabled: boolean;
  onSave(value: IssuePropertyValue | undefined): void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const trimmed = draft.trim();
  const invalid = Boolean(trimmed) && !validDateOnly(trimmed);
  return (
    <DateSelect
      ui={ui}
      value={draft}
      disabled={disabled}
      error={invalid ? t("CreateIssue.dueDateInvalid") : undefined}
      onChange={next => {
        if (disabled) return;
        setDraft(next);
        if (next === value) return;
        if (!next.trim()) onSave(undefined);
        else if (validDateOnly(next.trim())) onSave(next.trim());
      }}
    />
  );
}

function DraftPropertyEditor({
  ui,
  type,
  value,
  disabled,
  busy,
  onSave,
}: {
  ui: Ui;
  type: string;
  value: IssuePropertyValue | undefined;
  disabled: boolean;
  busy: boolean;
  onSave(value: IssuePropertyValue | undefined): void;
}) {
  const initial = textValue(value);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(initial);
    setError(null);
  }, [initial]);
  const multiline = type === "multi_text" || type === "multi_url";
  const commit = () => {
    if (disabled || busy || draft === initial) return;
    const parsed = parsePropertyDraft(type, draft);
    if (!parsed.ok) {
      setError(t(parsed.errorKey));
      return;
    }
    setError(null);
    onSave(parsed.value);
  };
  return (
    <View style={{ gap: 4 }}>
      <View style={[ui.s.row, { gap: 4, alignItems: "flex-start" }]}>
        <TextInput
          value={draft}
          onChangeText={next => {
            setDraft(next);
            setError(null);
          }}
          editable={!disabled && !busy}
          multiline={multiline}
          onSubmitEditing={multiline ? undefined : commit}
          placeholder={t("Views.choose")}
          placeholderTextColor={ui.c.faint}
          maxLength={multiline ? 40000 : type === "number" ? 32 : type === "url" ? 2048 : 2000}
          style={[
            ui.s.input,
            {
              flex: 1,
              minHeight: multiline ? 64 : ui.compact ? 44 : 32,
              paddingHorizontal: 8,
              paddingVertical: 5,
              fontSize: 13,
              color: ui.c.fg,
              textAlignVertical: multiline ? "top" : "center",
            },
          ]}
        />
        <IconBtn
          ui={ui}
          icon="Check"
          label={t("AgentDetail.72")}
          busy={busy}
          disabled={disabled || draft === initial}
          onPress={commit}
        />
      </View>
      {multiline ? <Text style={ui.s.tiny}>{t("Detail.onePerLine")}</Text> : null}
      {error ? <Text style={[ui.s.tiny, { color: ui.c.danger }]}>{error}</Text> : null}
    </View>
  );
}

function textValue(value: IssuePropertyValue | undefined) {
  return Array.isArray(value) ? value.map(String).join("\n") : value === undefined || value === null ? "" : String(value);
}
