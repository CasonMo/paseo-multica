import { useState } from "react";
import { Text, View } from "react-native";
import { asList, useQuery } from "../../data/api";
import { Avatar, Btn, Card, ErrorNote, IconBtn, LoadingRow, Select, Tag, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { t } from "../../i18n/i18n";
import { statusLabel, type Workflow } from "../../data/model";
import { workflowMapping, type MappingRequirement, type Member, type ProjectDetails } from "./project";
import { useAction } from "./useAction";

export function Subscription({ ui, path }: { ui: Ui; path: string }) {
  const { api, scopeKey } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const endpoint = `${path}/subscription`;
  const query = useQuery<{ subscribed: boolean }>(api, endpoint, {}, scopeKey);
  if (query.error) return <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />;
  if (!query.data) return <LoadingRow ui={ui} />;
  const subscribed = query.data.subscribed;
  return (
    <>
      <Btn ui={ui} busy={busy} icon={subscribed ? "BellOff" : "Bell"}
        label={subscribed ? t("Projects.unsubscribe") : t("Projects.subscribe")} onPress={() => run({
          request: { method: subscribed ? "DELETE" : "PUT", path: endpoint },
          confirm: subscribed ? { label: t("Projects.unsubscribe"), message: t("Projects.unsubscribeConfirm") } : undefined,
        })} />
      {dialog}
    </>
  );
}

interface Props {
  project: ProjectDetails;
  ui: Ui;
}

export function ProjectMembers({ project, members, ui }: Props & { members: Member[] }) {
  const { api, user, scopeKey } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const [selected, setSelected] = useState("");
  const path = `/api/projects/${project.id}`;
  const endpoint = `${path}/members`;
  const query = useQuery<{ members: Member[]; manager_id?: string | null }>(api, endpoint, {}, scopeKey);
  if (query.error) return <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />;
  if (!query.data) return <LoadingRow ui={ui} />;
  const assigned = query.data.members ?? [];
  const assignedIds = new Set(assigned.map(member => member.user_id));
  const options = members.filter(member => member.user_id && !assignedIds.has(member.user_id));
  const choice = options.find(option => option.user_id === selected);
  const role = members.find(member => member.user_id === user?.id)?.role;
  const manage = role === "admin" || role === "owner" || (!!user && user.id === query.data.manager_id);
  const privateProject = project.visibility === "private";
  const name = (member: Member) => member.name || member.email || t("Execution.11");
  return (
    <>
      <Card ui={ui} style={ui.s.gap12}>
        <Text style={ui.s.h2}>{t("Projects.members")} · {assigned.length}</Text>
        <Text style={ui.s.muted}>{privateProject ? t("Projects.privateMembers") : t("Projects.workspaceMembers")}</Text>
        {assigned.map(member => {
          const lead = project.lead_type === "member" && member.user_id === project.lead_id;
          return (
            <View key={member.user_id} style={[ui.s.row, ui.s.gap8]}>
              <Avatar ui={ui} name={name(member)} url={member.avatar_url} size={26} />
              <Text style={[ui.s.body, ui.s.grow]} numberOfLines={1}>{name(member)}</Text>
              {lead ? <Tag ui={ui} label={t("model.8")} /> : null}
              {query.data?.manager_id === member.user_id ? <Tag ui={ui} label={t("Projects.manager")} /> : null}
              {manage && !lead ? (
                <IconBtn ui={ui} busy={busy} icon="UserMinus" color={ui.c.danger}
                  label={t("SquadDetail.12", { a: name(member) })} onPress={() => run({
                    request: { method: "DELETE", path: `${endpoint}/${member.user_id}` },
                    confirm: { label: t("SettingsSections.77"), message: t("Projects.removeConfirm", { a: name(member) }) },
                  })} />
              ) : null}
            </View>
          );
        })}
        {manage && options.length ? (
          <>
            <Select ui={ui} placeholder={t("Projects.51")} value={selected} onChange={setSelected}
              options={options.map(member => ({ value: member.user_id, label: name(member), icon: "User" }))} />
            <Btn ui={ui} icon="UserPlus" label={t("SquadDetail.5")} disabled={busy || !choice} onPress={() => choice && run({
              request: { method: "POST", path: endpoint, body: { user_ids: [choice.user_id] } },
              confirm: { label: t("SquadDetail.5"), message: t("Projects.addConfirm", { a: name(choice) }) },
              done: () => setSelected(""),
            })} />
          </>
        ) : null}
        {manage ? (
          <Btn ui={ui} disabled={busy} label={privateProject ? t("Projects.share") : t("Projects.restrict")}
            onPress={() => run({
              request: { method: "PUT", path, body: { visibility: privateProject ? "workspace" : "private" } },
              confirm: privateProject
                ? { label: t("Projects.share"), message: t("Projects.shareConfirm") }
                : { label: t("Projects.restrict"), message: t("Projects.restrictConfirm") },
            })} />
        ) : null}
      </Card>
      {!privateProject && members.length ? (
        <Card ui={ui} style={ui.s.gap8}>
          <Text style={ui.s.label}>{t("Projects.51")}</Text>
          <View style={[ui.s.row, ui.s.gap8, { flexWrap: "wrap" }]}>
            {members.map(member => (
              <View key={member.user_id} style={[ui.s.row, ui.s.gap6]}>
                <Avatar ui={ui} name={name(member)} url={member.avatar_url} size={18} />
                <Text style={ui.s.tiny}>{name(member)}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      {dialog}
    </>
  );
}

interface Plan {
  required: MappingRequirement[];
  total_issues: number;
  affected_issues: number;
}

export function ProjectWorkflow({ ui, project }: Props) {
  const { api, statuses, scopeKey, toast } = useWorkbench();
  const { run, busy, dialog } = useAction(ui);
  const current = project.workflow_id ?? "";
  const [target, setTarget] = useState(current);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const query = useQuery(api, "/api/issue-workflows", { select: data => asList<Workflow>(data, "workflows") }, scopeKey);
  if (query.error) return <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} />;
  if (!query.data) return <LoadingRow ui={ui} />;
  const workflows = query.data;
  const options = [
    { value: "", label: workflows.find(item => item.is_default)?.name ?? t("IssueDetail.73") },
    ...workflows.filter(item => !item.is_default).map(item => ({ value: item.id, label: item.name })),
  ];
  const selected = workflows.find(item => target ? item.id === target : item.is_default);
  const targets = target ? (selected?.steps ?? []).map(step => step.status_key) : statuses.map(status => status.key);
  const label = (key: string) => {
    const status = statuses.find(item => item.key === key);
    return status ? statusLabel(status) : key;
  };
  const path = `/api/projects/${project.id}/workflow`;
  const mapping = plan && workflowMapping(plan.required, targets, choices);
  return (
    <Card ui={ui} style={ui.s.gap12}>
      <Text style={ui.s.h2}>{t("Projects.currentFlow", { a: options.find(option => option.value === current)?.label ?? t("AgentDetail.57") })}</Text>
      <Select ui={ui} options={options} value={target} disabled={busy} onChange={value => {
        setTarget(value);
        setPlan(null);
        setChoices({});
      }} />
      {selected?.description ? <Text style={ui.s.muted}>{selected.description}</Text> : null}
      <View style={[ui.s.row, ui.s.gap6, { flexWrap: "wrap" }]}>
        {targets.map(key => <Tag key={key} ui={ui} label={label(key)} />)}
      </View>
      {current !== target ? (
        <Btn ui={ui} label={t("Projects.preview")} busy={busy} onPress={() => run({
          request: { method: "POST", path, body: { workflow_id: target || null, dry_run: true } },
          done: data => {
            const preview = (data as { plan?: Plan } | null)?.plan;
            if (!preview || !Array.isArray(preview.required)) return toast.error(t("Automation.13"));
            setPlan(preview);
            setChoices({});
          },
        })} />
      ) : null}
      {plan ? (
        <>
          <Text style={ui.s.body}>{t("Projects.impact", { a: plan.total_issues, b: plan.affected_issues })}</Text>
          {plan.required.map(item => (
            <View key={item.status_key} style={ui.s.gap6}>
              <Text style={ui.s.label}>{t("Projects.mapFrom", { a: label(item.status_key), b: item.issue_count })}</Text>
              <Select ui={ui} value={choices[item.status_key] ?? item.suggested_status_key}
                onChange={value => setChoices(previous => ({ ...previous, [item.status_key]: value }))}
                options={targets.map(key => ({ value: key, label: label(key) }))} />
            </View>
          ))}
          <Btn ui={ui} tone="primary" label={t("Projects.applyFlow")} disabled={!mapping || busy} onPress={() => run({
            request: { method: "POST", path, body: { workflow_id: target || null, status_mapping: mapping } },
            confirm: { label: t("Projects.applyFlow"), message: t("Projects.changeFlow", { a: plan.affected_issues }) },
            success: t("Projects.67"), done: () => setPlan(null),
          })} />
        </>
      ) : null}
      {dialog}
    </Card>
  );
}
