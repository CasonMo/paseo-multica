import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useWorkbench } from "../../app/context";
import { asRecord, str, useQuery } from "../../data/api";
import { t } from "../../i18n/i18n";
import { Card, Chips, ErrorNote, LoadingRow, Select, type Ui } from "../../ui/bits";
import { Confirm } from "../team/Controls";
import { archive, changedPreferences, events } from "./notifications";

export function NotificationCard({ ui }: { ui: Ui }) {
  const { api, toast } = useWorkbench();
  const path = "/api/notification-preferences";
  const query = useQuery(api, path, { select: data => asRecord(asRecord(data).preferences) });
  const [tab, setTab] = useState<"events" | "archive">("events");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const preferences = changedPreferences(query.data ?? {}, draft);
  const count = Object.keys(preferences).length;
  useEffect(() => { setDraft({}); }, [query.data]);
  const save = async () => {
    if (!count || busy || query.error || !query.data) return;
    setBusy(true);
    const result = await api({ method: "PATCH", path, body: { preferences } });
    setBusy(false);
    if (!result.ok) return toast.error(result.error ?? t("AgentDetail.64"));
    setDraft({});
    toast.show(t("Prefs.saved"), { variant: "success" });
  };

  return (
    <Card ui={ui} style={{ gap: 10 }}>
      <Text style={ui.s.h2}>{t("SettingsSections.92")}</Text>
      <Text style={ui.s.tiny}>{t("Prefs.hint")}</Text>
      <Chips ui={ui} value={tab} onChange={next => setTab(next as typeof tab)} options={[
        { value: "events", label: t("Prefs.events") }, { value: "archive", label: t("Prefs.auto") },
      ] as const} />
      {query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {query.loading ? <LoadingRow ui={ui} /> : null}
      {query.data ? (tab === "archive" ? archive : events).map(key => {
        const special = key === "others_issues";
        return (
          <View key={key} style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
            <Text style={[ui.s.body, { flex: 1, minWidth: 130 }]}>{t("Prefs." + key)}</Text>
            <Select ui={ui} searchable={false} disabled={busy || !!query.error}
              value={draft[key] ?? str(query.data?.[key])} placeholder={t("Prefs.follow")}
              options={[
                { value: "all", label: t(tab === "archive" ? "AgentDetail.47" : "Nav.30") },
                { value: special ? "key_updates" : "muted", label: t(special ? "Prefs.key" : tab === "archive" ? "AgentDetail.48" : "SettingsSections.97") },
              ]}
              onChange={value => setDraft(previous => ({ ...previous, [key]: value }))} />
          </View>
        );
      }) : null}
      <Confirm ui={ui} label={t("Docs.42")} icon="Save" disabled={!count || !!query.error} tone="primary" busy={busy}
        message={t("Prefs.confirm", { a: count })} onPress={save} />
    </Card>
  );
}
