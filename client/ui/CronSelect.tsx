import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { t } from "../i18n/i18n";
import { CRON_PRESETS } from "../data/presets";
import { Field, Select, type Ui } from "./bits";

const CUSTOM = "__custom__";

export function CronSelect({
  ui,
  label,
  value,
  onChange,
  hint,
}: {
  ui: Ui;
  label?: string;
  value: string;
  onChange(value: string): void;
  hint?: string;
}) {
  const matched = CRON_PRESETS.find((preset) => preset.cron === value.trim());
  const [customMode, setCustomMode] = useState(false);
  const custom = customMode || (Boolean(value.trim()) && !matched);
  useEffect(() => {
    setCustomMode(Boolean(value.trim()) && !CRON_PRESETS.some((preset) => preset.cron === value.trim()));
  }, [value]);

  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={ui.s.label}>{label}</Text> : null}
      <Select
        ui={ui}
        value={custom ? CUSTOM : matched?.cron ?? ""}
        searchable={false}
        placeholder={t("Cron.custom")}
        onChange={(next) => {
          if (next === CUSTOM) {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          onChange(next);
        }}
        options={[
          ...CRON_PRESETS.map((preset) => ({ value: preset.cron, label: t(preset.label) })),
          { value: CUSTOM, label: t("Cron.custom") },
        ]}
      />
      {custom ? (
        <Field ui={ui} value={value} onChangeText={onChange} code maxLength={128} />
      ) : null}
      {hint ? <Text style={ui.s.tiny}>{hint}</Text> : null}
    </View>
  );
}
