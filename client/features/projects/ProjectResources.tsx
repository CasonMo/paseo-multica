import { useState } from "react";
import { Text, View } from "react-native";
import { asList, useQuery } from "../../data/api";
import { Btn, Card, Chips, ErrorNote, Field, IconBtn, LoadingRow, Select, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { runtimeName, type AgentRuntime } from "../../data/model";
import { resourceBody, resourceDraft, type Resource } from "./project";
import { useAction } from "./useAction";

type Runtime = AgentRuntime & { daemon_id?: string | null };

export function ProjectResources({ ui, path }: { ui: Ui; path: string }) {
  const { api, scopeKey } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const [draft, setDraft] = useState<ReturnType<typeof resourceDraft> | null>(null);
  const endpoint = `${path}/resources`;
  const query = useQuery(api, endpoint, { select: data => asList<Resource>(data, "resources") }, scopeKey);
  const local = draft?.type === "local_directory";
  const runtimes = useQuery(api, local ? "/api/runtimes" : null, { select: data => asList<Runtime>(data, "runtimes") }, scopeKey);
  const daemons = new Map<string, string>();
  for (const runtime of runtimes.data ?? []) {
    if (runtime.daemon_id) daemons.set(runtime.daemon_id, runtimeName(runtime));
  }
  const body = draft && resourceBody(draft);
  const update = (changes: Partial<NonNullable<typeof draft>>) => setDraft(current => current && { ...current, ...changes });
  if (query.error) return <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />;
  if (!query.data) return <LoadingRow ui={ui} />;
  if (draft) return (
    <Card ui={ui} style={ui.s.gap12}>
      <Text style={ui.s.h2}>{draft.id ? t("Projects.editResource") : t("Projects.addResource")}</Text>
      {draft.id ? <Tag ui={ui} label={local ? t("Projects.directory") : t("Projects.repository")} /> : (
        <Chips<Resource["resource_type"]> ui={ui} value={draft.type} onChange={type => update({ type })} options={[
          { value: "github_repo", label: t("Projects.repository"), icon: "GitBranch" },
          { value: "local_directory", label: t("Projects.directory"), icon: "Folder" },
        ]} />
      )}
      <Field ui={ui} label={t("Projects.resourceName")} value={draft.label} maxLength={200} onChangeText={label => update({ label })} />
      {local ? (
        <>
          <Text style={ui.s.label}>{t("Projects.daemon")}</Text>
          {runtimes.error ? <ErrorNote ui={ui} message={runtimes.error} onRetry={runtimes.refresh} />
            : runtimes.loading ? <LoadingRow ui={ui} /> : !daemons.size ? <Text style={ui.s.muted}>{t("Projects.noDaemon")}</Text> : null}
          <Select ui={ui} placeholder={draft.daemon ? t("Projects.boundDaemon") : t("Projects.daemon")}
            value={draft.daemon} options={Array.from(daemons, ([value, label]) => ({ value, label }))}
            onChange={daemon => update({ daemon })} />
          <Field ui={ui} label={t("Projects.absolutePath")} value={draft.path} code maxLength={4096} onChangeText={path => update({ path })} />
          <Text style={ui.s.label}>{t("Automation.57")}</Text>
          <Chips<"in_place" | "worktree"> ui={ui} value={draft.mode} onChange={mode => update({ mode })} options={[
            { value: "in_place", label: t("Projects.inPlace") }, { value: "worktree", label: t("Projects.worktree") },
          ]} />
          <Text style={ui.s.muted}>{t("Projects.localWarning")}</Text>
        </>
      ) : (
        <>
          <Field ui={ui} label={t("Projects.repoUrl")} hint={t("Projects.urlHint")} code value={draft.url}
            maxLength={2048} onChangeText={url => update({ url })} />
          <Field ui={ui} label={t("Projects.defaultBranch")} value={draft.branch} maxLength={255} onChangeText={branch => update({ branch })} />
          <Field ui={ui} label={t("Projects.ref")} value={draft.ref} maxLength={255} onChangeText={ref => update({ ref })} />
          <Field ui={ui} label={t("Projects.sparse")} value={draft.sparse} multiline code maxLength={8000} onChangeText={sparse => update({ sparse })} />
        </>
      )}
      {!body ? <Text style={ui.s.muted}>{local ? t("Projects.localInvalid") : t("Projects.repoInvalid")}</Text> : null}
      <View style={[ui.s.row, ui.s.gap8]}>
        <Btn ui={ui} label={t("AgentDetail.40")} disabled={busy} onPress={() => setDraft(null)} />
        <Btn ui={ui} label={t("AgentDetail.72")} tone="primary" busy={busy} disabled={!body} onPress={() => body && run({
          request: { method: draft.id ? "PUT" : "POST", path: draft.id ? `${endpoint}/${draft.id}` : endpoint, body },
          confirm: local ? { label: t("AgentDetail.72"), message: t("Projects.localConfirm", { a: draft.path.trim() }) } : undefined,
          done: () => setDraft(null),
        })} />
      </View>
      {dialog}
    </Card>
  );
  return (
    <>
      <Btn ui={ui} label={t("Projects.addResource")} icon="Plus" onPress={() => setDraft(resourceDraft())} />
      {!query.data.length ? <Text style={ui.s.muted}>{t("Projects.noResources")}</Text> : null}
      {query.data.map(resource => {
        const item = resourceDraft(resource);
        const directory = item.type === "local_directory";
        const location = directory ? item.path : item.url || t("Projects.hiddenUrl");
        return (
          <Card key={resource.id} ui={ui} style={ui.s.gap8}>
            <View style={[ui.s.row, ui.s.gap8]}>
              <Text style={[ui.s.h3, ui.s.grow]}>{item.label || (directory ? t("Projects.directory") : t("Projects.repository"))}</Text>
              {!item.redacted ? <IconBtn ui={ui} label={t("Projects.editResource")} icon="Pencil" onPress={() => setDraft(item)} /> : null}
              <IconBtn ui={ui} label={t("Projects.deleteResource")} icon="Trash2" color={ui.c.danger} busy={busy} onPress={() => run({
                request: { method: "DELETE", path: `${endpoint}/${resource.id}` },
                confirm: { label: t("Projects.deleteResource"), message: t("Projects.resourceConfirm", { a: item.label || location }) },
              })} />
            </View>
            <Text style={ui.s.mono} selectable>{location}</Text>
            {item.redacted ? <Text style={ui.s.muted}>{t("Projects.redactedFields")}</Text> : null}
            {directory ? <Text style={ui.s.muted}>{item.mode === "worktree" ? t("Projects.worktree") : t("Projects.inPlace")}</Text>
              : item.ref || item.branch ? <Text style={ui.s.muted}>{item.ref || item.branch}</Text> : null}
            {item.sparse ? <Text style={ui.s.tiny}>{item.sparse}</Text> : null}
          </Card>
        );
      })}
      {dialog}
    </>
  );
}
