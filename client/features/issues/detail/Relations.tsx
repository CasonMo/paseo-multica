import { openExternalUrl } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { asList, useQuery, type ApiFn } from "../../../data/api";
import { Btn, ErrorNote, Field, IconBtn, LoadingRow, Select, Tag, type Ui } from "../../../ui/bits";
import { useWorkbench } from "../../../app/context";
import { t } from "../../../i18n/i18n";
import { displayMentions, statusLabel } from "../../../data/model";
import { treeRows, validId, webUrl, type Blocker, type DetailIssue, type RelatedIssue } from "./detail";

type QuickAction = { id: string; name: string; status: string; target_missing?: boolean; target_name?: string; description?: string; prompt?: string };
type PullRequest = {
  id: string; title: string; repo_owner: string; repo_name: string; number: number; state: string;
  merged_at?: string; html_url: string; checks_total?: number; checks_passed?: number; checks_failed?: number;
};
type Tree = { root_id: string; nodes: (RelatedIssue & { parent_issue_id?: string | null })[]; truncated?: boolean };
type Write = { label: string; hint: string; request: Parameters<ApiFn>[0] };

export function QuickActions({ ui, issueId }: { ui: Ui; issueId: string }) {
  const { api, toast } = useWorkbench();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const query = useQuery(api, open ? "/api/quick-actions" : null, {
    select: (data) => asList<QuickAction>(data, "quick_actions").filter((item) => validId(item?.id) && item.status === "active" && !item.target_missing),
  });
  const action = query.data?.find((item) => item.id === selected);
  const run = async () => {
    if (!action || busy) return;
    setBusy(true);
    const result = await api({ method: "POST", path: `/api/issues/${issueId}/quick-actions/${action.id}/run` });
    setBusy(false);
    if (!result.ok) return toast.error(result.error ?? t("Automation.13"));
    setOpen(false);
    setSelected("");
    const outcomes = asList<{ status: string }>(result.data, "trigger_outcomes");
    if (outcomes.some((entry) => entry.status === "blocked")) toast.show(t("Detail.actionBlocked"));
    else toast.show(t("IssueDetail.13"), { variant: "success" });
  };
  return (
    <View style={{ gap: 8 }}>
      <Btn ui={ui} label={t("Detail.quick")} icon="Zap" onPress={() => setOpen(!open)} style={{ alignSelf: "flex-start" }} />
      {open ? query.loading ? <LoadingRow ui={ui} /> : query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> :
        query.data?.length ? (
          <View style={{ gap: 6 }}>
            <Select ui={ui} value={selected} placeholder={t("Detail.pickAction")} disabled={busy} onChange={setSelected}
              options={query.data.map((item) => ({ value: item.id, label: [item.name, item.target_name].filter(Boolean).join(" · ") }))} />
            {action ? (
              <>
                {action.description ? <Text style={ui.s.muted}>{action.description}</Text> : null}
                {action.prompt ? <Text style={ui.s.body}>{displayMentions(action.prompt)}</Text> : null}
                <Btn ui={ui} tone="primary" label={t("Detail.runAction")} busy={busy} onPress={() => void run()} />
              </>
            ) : null}
          </View>
        ) : <Text style={ui.s.tiny}>{t("Detail.noActions")}</Text> : null}
    </View>
  );
}

export function Relations({ ui, issue, canManage }: { ui: Ui; issue: DetailIssue; canManage: boolean }) {
  const { api, navigate, statuses, toast } = useWorkbench();
  const [section, setSection] = useState("");
  const [pending, setPending] = useState<Write | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [relation, setRelation] = useState("blocked_by");
  const [link, setLink] = useState("");
  const base = `/api/issues/${issue.id}`;
  const tree = useQuery<Tree>(api, section === "tree" ? `${base}/tree` : null);
  const duplicates = useQuery(api, section === "links" ? `${base}/duplicates` : null, {
    select: (data) => asList<RelatedIssue>(data, "duplicates"),
  });
  const matches = useQuery(api, canManage && section === "links" && term ? "/api/issues/search" : null, {
    query: { q: term, limit: 12, include_closed: relation === "duplicate" },
    select: (data) => asList<RelatedIssue>(data, "issues").filter((item) => validId(item?.id) && item.id !== issue.id),
  });
  const pulls = useQuery(api, section === "pulls" ? `${base}/pull-requests` : null, {
    select: (data) => asList<PullRequest>(data, "pull_requests").filter((item) => validId(item?.id)),
  });
  const apply = async () => {
    if (!pending || busy || !canManage) return;
    setBusy(true);
    const result = await api(pending.request);
    setBusy(false);
    if (!result.ok) return toast.error(result.error ?? t("Automation.13"));
    setPending(null);
    setTerm("");
    setSearch("");
    setLink("");
    toast.show(t("IssueDetail.11"), { variant: "success" });
  };
  const row = (item: RelatedIssue, depth = 0, action?: Write) => {
    const status = statuses.find((entry) => entry.key === item.status);
    return (
      <View key={item.id} style={[ui.s.row, { gap: 4, paddingLeft: Math.min(depth, 6) * 12 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${item.identifier} ${item.title}`} disabled={issue.id === item.id}
          onPress={() => navigate("issue", { id: item.id })}
          style={({ pressed }) => [ui.s.row, { flex: 1, gap: 6, minHeight: 30 }, pressed && ui.s.pressed]}>
          <Icon name={depth ? "CornerDownRight" : "Link"} color={status?.color ?? ui.c.muted} size={13} />
          <Text style={ui.s.idText}>{item.identifier}</Text>
          <Text style={[ui.s.body, { flex: 1 }, item.id === issue.id && { color: ui.c.brand }]} numberOfLines={1}>{item.title}</Text>
          {status ? <Text style={ui.s.tiny}>{statusLabel(status)}</Text> : null}
        </Pressable>
        {action && canManage ? <IconBtn ui={ui} icon="X" label={action.label} onPress={() => setPending(action)} /> : null}
      </View>
    );
  };
  const blockers = (list: Blocker[], incoming: boolean) => {
    const visible = list.filter((entry) => validId(entry?.id) && !entry.closed);
    const hidden = incoming ? Math.max(0, (issue.blocked_count ?? 0) - visible.length) : 0;
    if (!visible.length && !hidden) return null;
    return (
      <View style={{ gap: 2 }}>
        <Text style={ui.s.label}>{incoming ? t("Detail.waits") : t("Detail.blocks")}</Text>
        {visible.map((entry) => row(entry, 0, entry.via === "manual" ? {
          label: t("Detail.removeBlocker"), hint: t("Detail.removeHint", { a: entry.identifier }),
          request: { method: "PUT", path: incoming ? base : `/api/issues/${entry.id}`, body: { remove_blocked_by: [incoming ? entry.id : issue.id] } },
        } : undefined))}
        {hidden ? <Text style={ui.s.tiny}>{t("Detail.restricted", { a: hidden })}</Text> : null}
      </View>
    );
  };
  const select = (target: RelatedIssue) => {
    const reverse = relation === "blocking";
    const duplicate = relation === "duplicate";
    setPending({
      label: duplicate ? t("Detail.duplicate") : t("IssueDetail.51"),
      hint: duplicate ? t("Detail.duplicateHint", { a: target.identifier }) :
        t("Detail.waitHint", { a: reverse ? target.identifier : issue.identifier, b: reverse ? issue.identifier : target.identifier }),
      request: {
        method: "PUT", path: reverse ? `/api/issues/${target.id}` : base,
        body: duplicate ? { duplicate_of_issue_id: target.id } : { blocked_by: [reverse ? issue.id : target.id] },
      },
    });
  };
  const url = webUrl(link.trim())?.split(/[?#]/)[0];
  const query = section === "tree" ? tree : section === "links" ? duplicates : pulls;
  return (
    <View style={{ gap: 8 }}>
      {issue.duplicate_of ? <View><Text style={ui.s.label}>{t("Detail.duplicateOf")}</Text>{row(issue.duplicate_of)}</View> : null}
      {blockers(asList<Blocker>(issue.blocked_by), true)}
      {blockers(asList<Blocker>(issue.blocking), false)}
      <View style={[ui.s.row, { flexWrap: "wrap", gap: 6 }]}>
        {[
          { key: "links", label: t("Detail.links"), icon: "Link" },
          { key: "tree", label: t("Detail.tree"), icon: "GitBranch" },
          { key: "pulls", label: t("Detail.pulls"), icon: "GitPullRequest" },
        ].map((entry) => (
          <Btn key={entry.key} ui={ui} label={entry.label} icon={entry.icon} tone={section === entry.key ? "primary" : "ghost"}
            onPress={() => setSection(section === entry.key ? "" : entry.key)} />
        ))}
      </View>
      {section && query.loading ? <LoadingRow ui={ui} /> : null}
      {section && query.error ? <ErrorNote ui={ui} message={query.error} onRetry={query.refresh} /> : null}
      {section === "tree" && tree.data ? (
        <View>
          {treeRows(asList(tree.data.nodes), tree.data.root_id).map(({ node, depth }) => row(node, depth))}
          {tree.data.truncated ? <Text style={ui.s.tiny}>{t("Detail.truncated")}</Text> : null}
        </View>
      ) : null}
      {section === "links" ? (
        <View style={{ gap: 6 }}>
          <Text style={ui.s.label}>{t("Detail.duplicates", { a: duplicates.data?.length ?? 0 })}</Text>
          {duplicates.data?.map((item) => row(item))}
          {canManage ? (
            <>
              <Select ui={ui} value={relation} onChange={(value) => { setRelation(value); setTerm(""); }} searchable={false}
                options={[
                  { value: "blocked_by", label: t("Detail.addBlocker") },
                  { value: "blocking", label: t("Detail.addBlocking") },
                  ...(!issue.duplicate_of && !duplicates.data?.length && statuses.some((entry) => entry.key === "cancelled")
                    ? [{ value: "duplicate", label: t("Detail.duplicate") }] : []),
                ]} />
              <View style={[ui.s.row, { gap: 6 }]}>
                <View style={{ flex: 1 }}><Field ui={ui} value={search} placeholder={t("Issues.18")} maxLength={180}
                  onChangeText={(value) => { setSearch(value); setTerm(""); }} /></View>
                <Btn ui={ui} label={t("Nav.11")} disabled={!search.trim()} busy={matches.loading} onPress={() => setTerm(search.trim())} />
              </View>
              {term && matches.error ? <ErrorNote ui={ui} message={matches.error} onRetry={matches.refresh} /> : null}
              {term && !matches.loading && matches.data?.length === 0 ? <Text style={ui.s.muted}>{t("Issues.24")}</Text> : null}
              {term ? matches.data?.map((target) => (
                <Pressable key={target.id} accessibilityRole="button" accessibilityLabel={`${target.identifier} ${target.title}`}
                  onPress={() => select(target)} style={({ pressed }) => [ui.s.menuItem, pressed && ui.s.pressed]}>
                  <Icon name="Plus" size={14} color={ui.c.brand} />
                  <Text style={[ui.s.body, { flex: 1 }]} numberOfLines={1}>{target.identifier} · {target.title}</Text>
                </Pressable>
              )) : null}
            </>
          ) : null}
        </View>
      ) : null}
      {section === "pulls" ? (
        <View style={{ gap: 8 }}>
          {pulls.data?.length === 0 ? <Text style={ui.s.tiny}>{t("Detail.noPulls")}</Text> : null}
          {pulls.data?.map((pull) => {
            const href = webUrl(pull.html_url);
            const title = `${pull.repo_owner}/${pull.repo_name}#${pull.number}`;
            return (
              <View key={pull.id} style={[ui.s.row, { gap: 6 }]}>
                <Tag ui={ui} label={pull.merged_at ? t("Detail.merged") : pull.state === "open" ? t("Detail.open") : t("Detail.closed")}
                  tone={pull.merged_at ? "success" : "muted"} />
                <Pressable accessibilityRole="link" accessibilityLabel={title} disabled={!href} style={{ flex: 1 }}
                  onPress={() => { if (href) void openExternalUrl(href).catch(() => toast.error(t("Detail.openFailed"))); }}>
                  <Text style={ui.s.body} numberOfLines={2}>{title} · {pull.title}</Text>
                  {pull.checks_total ? <Text style={[ui.s.tiny, pull.checks_failed ? { color: ui.c.danger } : null]}>
                    {t("Detail.checks", { a: pull.checks_passed ?? 0, b: pull.checks_total })}
                  </Text> : null}
                </Pressable>
                {canManage ? <IconBtn ui={ui} label={t("Detail.unlink")} icon="Unlink" onPress={() => setPending({
                  label: t("Detail.unlink"), hint: t("Detail.unlinkHint", { a: title }),
                  request: { method: "DELETE", path: `${base}/pull-requests/${pull.id}` },
                })} /> : null}
              </View>
            );
          })}
          {canManage ? (
            <View style={[ui.s.row, { gap: 6 }]}>
              <View style={{ flex: 1 }}><Field ui={ui} value={link} maxLength={2048} placeholder={t("Detail.prUrl")} onChangeText={setLink} /></View>
              <Btn ui={ui} label={t("Detail.link")} disabled={!url} onPress={() => {
                if (url) setPending({ label: t("Detail.link"), hint: url, request: { method: "POST", path: `${base}/pull-requests`, body: { url } } });
              }} />
            </View>
          ) : null}
        </View>
      ) : null}
      <Modal open={Boolean(pending)} title={pending?.label ?? ""} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <Text style={ui.s.body}>{pending?.hint}</Text>
            <View style={[ui.s.row, { justifyContent: "flex-end", gap: 8 }]}>
              <Btn ui={ui} label={t("AgentDetail.40")} onPress={() => setPending(null)} />
              <Btn ui={ui} label={pending?.label} tone={pending?.request.method === "DELETE" ? "danger" : "primary"} busy={busy} onPress={() => void apply()} />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
