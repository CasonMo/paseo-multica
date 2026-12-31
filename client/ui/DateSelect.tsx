import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { t } from "../i18n/i18n";
import { localDate } from "../data/presets";
import { Field, Select, type Ui } from "./bits";

const CUSTOM = "__custom__";

function isPresetDate(value: string) {
  return [0, 1, 3, 7, 30].some((offset) => localDate(offset) === value);
}

export function DateSelect({
  ui,
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  ui: Ui;
  label?: string;
  value: string;
  onChange(value: string): void;
  error?: string;
  disabled?: boolean;
}) {
  const presets = [
    { value: "", label: t("Date.none") },
    { value: localDate(0), label: t("Date.today") },
    { value: localDate(1), label: t("Date.tomorrow") },
    { value: localDate(3), label: t("Date.threeDays") },
    { value: localDate(7), label: t("Date.week") },
    { value: localDate(30), label: t("Date.month") },
  ];
  const matched = presets.find((preset) => preset.value === value.trim());
  const [customMode, setCustomMode] = useState(false);
  const custom = customMode || (Boolean(value.trim()) && !matched);
  useEffect(() => {
    setCustomMode(Boolean(value.trim()) && !isPresetDate(value.trim()));
    // 只在外部值变化时同步自定义态；选择“自定义”不会改 value
  }, [value]);

  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={ui.s.label}>{label}</Text> : null}
      <Select
        ui={ui}
        value={custom ? CUSTOM : matched?.value ?? ""}
        searchable={false}
        placeholder={t("Date.none")}
        disabled={disabled}
        onChange={(next) => {
          if (next === CUSTOM) {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          onChange(next);
        }}
        options={[...presets, { value: CUSTOM, label: t("Date.custom") }]}
      />
      {custom ? (
        <Field ui={ui} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" disabled={disabled} />
      ) : null}
      {error ? <Text style={[ui.s.tiny, { color: ui.c.danger }]}>{error}</Text> : null}
    </View>
  );
}
