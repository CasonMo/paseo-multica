import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { t } from "../i18n/i18n";
import { COLOR_PRESETS } from "../data/presets";
import { Field, Select, type Ui } from "./bits";

const CUSTOM = "__custom__";

export function ColorSelect({
  ui,
  label,
  value,
  onChange,
}: {
  ui: Ui;
  label?: string;
  value: string;
  onChange(value: string): void;
}) {
  const normalized = value.trim().toLowerCase();
  const matched = COLOR_PRESETS.includes(normalized);
  const [customMode, setCustomMode] = useState(false);
  const custom = customMode || (Boolean(normalized) && !matched);
  useEffect(() => {
    setCustomMode(Boolean(value.trim()) && !COLOR_PRESETS.includes(value.trim().toLowerCase()));
  }, [value]);

  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={ui.s.label}>{label}</Text> : null}
      <Select
        ui={ui}
        value={custom ? CUSTOM : normalized}
        searchable={false}
        placeholder={t("Labels.44")}
        onChange={(next) => {
          if (next === CUSTOM) {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          onChange(next);
        }}
        options={[
          ...COLOR_PRESETS.map((color) => ({ value: color, label: color, color })),
          { value: CUSTOM, label: t("Labels.customColor") },
        ]}
      />
      {custom ? <Field ui={ui} value={value} onChangeText={onChange} placeholder="#3b82f6" code maxLength={7} /> : null}
    </View>
  );
}
