import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { asList, useQuery } from "../../../data/api";
import { Btn, Chips, ErrorNote, Field, IconBtn, LoadingRow } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import { t } from "../../../i18n/i18n";
import { Dialog, type Controls } from "./Controls";
import { options } from "./data";
import { restoreView, savedView, viewDefinition, type SavedView, type Scope, type ViewSettings } from "./view";

export function SavedViews({ ui, catalog, close, active, scope, settings, apply, onSaved }: Controls & {
  active: SavedView | null;
  scope: Scope;
  settings: ViewSettings;
  apply(view: SavedView, scope: Scope, settings: ViewSettings): void;
  onSaved(view: SavedView | null): void;
}) {
  const { api, scopeKey, user, toast } = useWorkbench();
  const list = useQuery(api, "/api/issue-views", {
    query: { scope_type: "all" }, select: data => asList(data, "views").map(savedView),
  }, scopeKey);
  const [action, setAction] = useState<"new" | "update" | "delete" | null>(null);
  const [target, setTarget] = useState<SavedView | null>(null);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState(false);
  const definition = viewDefinition(scope, settings, catalog.entries);
  const editable = active?.owner_id === user?.id && active?.scope_type === definition.scope_type &&
    (active?.scope_id ?? null) === definition.scope_id;
  const start = (next: typeof action, view: SavedView | null = null) => {
    setTarget(view);
    setAction(next);
    setName(view?.name ?? "");
    setShared(view?.visibility === "workspace");
    setError("");
    setReview(next === "delete");
  };
  const load = (view: SavedView) => {
    const restored = restoreView(view);
    if (!restored) return setError(t("Views.unsupported"));
    apply(view, restored.scope, restored.settings);
  };
  const submit = async () => {
    if (busy || !action || !review) return;
    if (action !== "new" && (!target || target.owner_id !== user?.id)) return;
    const path = target ? `/api/issue-views/${target.id}` : "/api/issue-views";
    const fields = { name: name.trim(), visibility: shared ? "workspace" : "private" };
    setBusy(true);
    setError("");
    const result = action === "delete" ? await api({ method: "DELETE", path }) :
      target ? await api({ method: "PATCH", path, body: {
        ...fields, expected_revision: target.revision, definition_version: 1,
        query: definition.query, display: { ...target.display, ...definition.display },
      } }) : await api({ method: "POST", path, body: { ...definition, ...fields } });
    setBusy(false);
    if (!result.ok) {
      if (result.status === 409) {
        start(null);
        list.refresh();
        setError(t("Views.conflict"));
      } else setError(result.error || t("api.1", { a: result.status }));
      return;
    }
    if (action === "delete") {
      if (active?.id === target?.id) onSaved(null);
      start(null);
      toast.show(t("Views.deleted"), { variant: "success" });
    } else {
      const saved = savedView(result.data);
      onSaved(saved ?? null);
      toast.show(t(saved ? "Views.savedOk" : "Views.reloadSaved"), { variant: "success" });
      close();
    }
  };
  const confirm = action === "delete" ? t("Docs.6") : t("AgentDetail.72");
  const feedback = error ? <ErrorNote ui={ui} message={error} /> : null;
  if (action) return (
    <Dialog ui={ui} title={t(action === "delete" ? "Views.delete" : action === "new" ? "Views.saveAs" : "Views.update")}
      close={close} busy={busy} footer={
        <>
          <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => start(null)} />
          <Btn ui={ui} label={review ? confirm : t("Views.review")} busy={busy}
            disabled={action !== "delete" && !name.trim()} tone={action === "delete" ? "danger" : "primary"}
            onPress={review ? submit : () => setReview(true)} />
        </>
      }>
      {action === "delete" ? (
        <Text style={ui.s.body}>{t("Views.confirmDelete", { a: name })}</Text>
      ) : review ? (
        <View style={ui.s.gap8}>
          <Text style={ui.s.h2}>{name.trim()}</Text>
          <Text style={ui.s.body}>{t(action === "new" ? "Views.confirmNew" : "Views.confirmUpdate")}</Text>
          <Text style={ui.s.muted}>{t(shared ? "Views.shareWarning" : "Views.privateHint")}</Text>
          {settings.search.trim() ? <Text style={ui.s.body}>{t("Views.searchIncluded", { a: settings.search.trim() })}</Text> : null}
          <Btn ui={ui} label={t("AgentDetail.33")} disabled={busy} onPress={() => setReview(false)} />
        </View>
      ) : (
        <>
          <Field ui={ui} value={name} onChangeText={setName} label={t("AgentDetail.95")} maxLength={80} />
          {definition.scope_type !== "my" ? (
            <Chips ui={ui} value={shared ? "workspace" : "private"}
              options={options({ private: "RuntimeDetail.5", workspace: "Views.shared" })}
              onChange={value => setShared(value === "workspace")} />
          ) : <Text style={ui.s.tiny}>{t("Views.privateHint")}</Text>}
        </>
      )}
      {feedback}
    </Dialog>
  );
  return (
    <Dialog ui={ui} title={t("Views.saved")} close={close}>
      <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
        <Btn ui={ui} icon="Plus" label={t("Views.saveAs")} tone="primary" onPress={() => start("new")} />
        {editable ? <Btn ui={ui} label={t("Views.update")} onPress={() => start("update", active)} /> : null}
      </View>
      {feedback}
      {list.loading ? <LoadingRow ui={ui} /> : null}
      {list.error ? <ErrorNote ui={ui} message={list.error} onRetry={list.refresh} /> : null}
      {list.data?.some(view => !view) ? <Text style={ui.s.muted}>{t("Views.unsupported")}</Text> : null}
      {list.data?.length === 0 ? <Text style={ui.s.muted}>{t("Views.noSaved")}</Text> : null}
      {(["private", "workspace"] as const).map(visibility => {
        const views = list.data?.filter((view): view is SavedView => view?.visibility === visibility);
        return views?.length ? (
          <View key={visibility} style={ui.s.gap6}>
            <Text style={ui.s.label}>{t(visibility === "private" ? "RuntimeDetail.5" : "Views.shared")}</Text>
            {views.map(view => (
              <View key={view.id} style={[ui.s.row, active?.id === view.id && ui.s.hoverSurface]}>
                <Pressable accessibilityRole="button" accessibilityLabel={view.name}
                  accessibilityState={{ selected: active?.id === view.id }} onPress={() => load(view)}
                  style={({ pressed }) => [ui.s.grow, { padding: 8 }, pressed && ui.s.pressed]}>
                  <Text numberOfLines={2} style={ui.s.h3}>{view.name}</Text>
                  <Text numberOfLines={1} style={ui.s.tiny}>
                    {view.scope_id ? catalog.valueLabel("project", view.scope_id) : t(view.scope_type === "my" ? "Nav.21" : "Nav.47")}
                  </Text>
                </Pressable>
                {view.owner_id === user?.id ? (
                  <IconBtn ui={ui} icon="Trash2" label={t("Views.delete")} color={ui.c.danger} onPress={() => start("delete", view)} />
                ) : null}
              </View>
            ))}
          </View>
        ) : null;
      })}
    </Dialog>
  );
}
