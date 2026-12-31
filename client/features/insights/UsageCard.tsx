import { t } from "../../i18n/i18n";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { summarize, type Measure } from "./summary";
import { formatCost } from "../issues/detail/logs";
import { Text, View } from "react-native";
import { asList, num, str, useQuery } from "../../data/api";
import { Bars, Btn, Card, Chips, LoadingRow, Select, Divider, ErrorNote, SectionHeader, Stat, Tag, useUi } from "../../ui/bits";
import { useWorkbench } from "../../app/context";

interface UsageRow {
  date?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  task_count?: number;
}

interface FailureRow {
  date?: string;
  failure_reason?: string;
  task_count?: number;
}

interface RuntimeRow {
  date?: string;
  total_seconds?: number;
  task_count?: number;
  failed_count?: number;
  cancelled_count?: number;
}

function compact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return t("UsageCard.1");
  if (seconds < 60) return t("UsageCard.2", { a: Math.round(seconds) });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("UsageCard.3", { a: minutes });
  const hours = Math.floor(minutes / 60);
  return t("UsageCard.4", { a: hours, b: minutes % 60 });
}

export function UsageCard() {
  const ctx = useWorkbench();
  const ui = useUi(ctx.theme, ctx.compact);
  const key = ctx.scopeKey;
  const [project, setProject] = useState("");
  const [group, setGroup] = useState<"agent" | "squad">("agent");
  const query = project ? { project_id: project } : {};
  const projects = useQuery(ctx.api, "/api/projects", {
    query: { limit: 100 }, select: data => asList<{ id: string; title: string }>(data, "projects"),
  });
  const names = useQuery(ctx.api, "/api/" + group + "s", {
    query: { limit: 100 }, select: data => asList<{ id: string; name: string }>(data, group + "s"),
  });
  const breakdown = { query, select: (data: unknown) => asList<Measure>(data, "rows") };
  const usage = useQuery(ctx.api, "/api/dashboard/usage/by-" + group, breakdown);
  const errors = useQuery(ctx.api, "/api/dashboard/failures/by-" + group, breakdown);
  const timers = useQuery(ctx.api, "/api/dashboard/" + group + "-runtime", breakdown);
  const totals = summarize(usage.data ?? [], errors.data ?? [], timers.data ?? [], group);

  const daily = useQuery(ctx.api, "/api/dashboard/usage/daily", { query, select: (data) => asList<UsageRow>(data) }, key);
  const failures = useQuery(ctx.api, "/api/dashboard/failures/daily", { query, select: (data) => asList<FailureRow>(data) }, key);
  const runtime = useQuery(ctx.api, "/api/dashboard/runtime/daily", { query, select: (data) => asList<RuntimeRow>(data) }, key);

  const days = new Map<string, { tokens: number; tasks: number }>();
  for (const row of daily.data ?? []) {
    const date = str(row.date);
    if (!date) continue;
    const entry = days.get(date) ?? { tokens: 0, tasks: 0 };
    entry.tokens += num(row.input_tokens) + num(row.output_tokens);
    entry.tasks += num(row.task_count);
    days.set(date, entry);
  }
  const points = Array.from(days.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([date, entry]) => ({ label: date.slice(5), value: entry.tokens }));

  const totalTokens = Array.from(days.values()).reduce((sum, entry) => sum + entry.tokens, 0);
  const totalTasks = Array.from(days.values()).reduce((sum, entry) => sum + entry.tasks, 0);

  const failureRows = (failures.data ?? []).filter((row) => str(row.failure_reason));
  const failureCount = failureRows.reduce((sum, row) => sum + num(row.task_count), 0);
  const reasons = new Map<string, number>();
  for (const row of failureRows) {
    const reason = str(row.failure_reason);
    reasons.set(reason, (reasons.get(reason) ?? 0) + num(row.task_count));
  }
  const reasonLabel = (code: string): string => {
    const known: Record<string, string> = {
      "agent_error.provider_auth_or_access": "UsageCard.17",
      "agent_error.provider_rate_limit": "UsageCard.18",
      "agent_error.provider_overloaded": "UsageCard.19",
      "agent_error.runtime_offline": "UsageCard.20",
      timeout: "UsageCard.21",
      cancelled: "UsageCard.22",
    };
    const key = known[code];
    if (key) return t(key);
    return code.replace(/^agent_error\./, "").replace(/_/g, " ");
  };

  const runtimeSeconds = (runtime.data ?? []).reduce((sum, row) => sum + num(row.total_seconds), 0);
  const runtimeTasks = (runtime.data ?? []).reduce((sum, row) => sum + num(row.task_count), 0);

  const loading = daily.loading && !daily.data;
  const refresh = () => {
    daily.refresh();
    failures.refresh();
    runtime.refresh();
    usage.refresh();
    errors.refresh();
    timers.refresh();
  };

  return (
    <Card ui={ui} style={{ gap: 12 }}>
      <SectionHeader
        ui={ui}
        title={t("UsageCard.5")}
        trailing={<Btn ui={ui} label={t("Nav.14")} icon="RefreshCw" onPress={refresh} />}
      />
      <Select ui={ui} value={project} onChange={setProject}
        options={[{ value: "", label: t("Data.allProjects") }, ...(projects.data ?? []).map(entry => ({value: entry.id, label: entry.title}))]} />
      {daily.error ? <ErrorNote ui={ui} message={daily.error} onRetry={daily.refresh} /> : null}
      <View style={[ui.s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Stat ui={ui} label={t("Detail.tokens")} value={loading ? "…" : compact(totalTokens)} icon="Cpu" hint={t("UsageCard.7")} />
        <Stat ui={ui} label={t("RuntimeDetail.9")} value={loading ? "…" : totalTasks} icon="CheckCircle2" hint={t("UsageCard.9")} />
        <Stat
          ui={ui}
          label={t("UsageCard.10")}
          value={failures.loading && !failures.data ? "…" : failureCount}
          icon="AlertTriangle"
          tone={failureCount > 0 ? ui.c.danger : undefined}
          hint={t("UsageCard.11", { a: failureRows.length })}
        />
        <Stat
          ui={ui}
          label={t("UsageCard.12")}
          value={runtimeTasks > 0 ? duration(runtimeSeconds / runtimeTasks) : "—"}
          icon="Timer"
          hint={t("UsageCard.13", { a: runtimeTasks })}
        />
      </View>

      {points.length > 0 ? (
        <View style={{ gap: 6 }}>
          <View style={[ui.s.row, { justifyContent: "space-between" }]}>
            <Text style={ui.s.label}>{t("UsageCard.14")}</Text>
            <Text style={ui.s.tiny}>{points.map((point) => point.label).join(" · ")}</Text>
          </View>
          <Bars ui={ui} points={points} height={56} />
        </View>
      ) : null}

      <Divider ui={ui} />
      <Chips<"agent" | "squad"> ui={ui} value={group} onChange={setGroup}
        options={[{ value: "agent", label: t("AgentDetail.23") }, { value: "squad", label: t("Nav.36") }]} />
      {[usage, errors, timers, failures, runtime].map((entry, index) =>
        entry.error ? <ErrorNote key={index} ui={ui} message={entry.status === 404 ? t("Data.unsupported") : entry.error} onRetry={entry.refresh} /> : null)}
      {usage.loading ? <LoadingRow ui={ui} /> : !totals.length && !usage.error ? <Text style={ui.s.muted}>{t("Desk.noMatch")}</Text> : null}
      {totals.map(entry => (
        <View key={entry.id} style={[ui.s.row, { gap: 7, flexWrap: "wrap" }]}>
          <Text style={[ui.s.h3, { minWidth: 100, flex: 1 }]} numberOfLines={1}>
            {names.data?.find(name => name.id === entry.id)?.name || t("Data.others")}
          </Text>
          <Text style={ui.s.tiny}>{t("Data.totals", { a: compact(entry.tokens), b: entry.count, c: errors.error ? "—" : entry.failed })}</Text>
          <Text style={ui.s.tiny}>{timers.error ? "—" : duration(entry.seconds)}</Text>
          <Text style={ui.s.mono}>{formatCost(entry.ticks)}</Text>
        </View>
      ))}
      {reasons.size > 0 ? (
        <>
          <Divider ui={ui} />
          <View style={{ gap: 6 }}>
            <Text style={ui.s.label}>{t("UsageCard.15")}</Text>
            {Array.from(reasons.entries())
              .sort(([, a], [, b]) => b - a)
              .slice(0, 4)
              .map(([reason, count]) => (
                <View key={reason} style={[ui.s.row, { gap: 8 }]}>
                  <Icon name="AlertTriangle" size={13} color={ui.c.warning} />
                  <Text numberOfLines={1} style={[ui.s.tiny, { flex: 1 }]}>
                    {reasonLabel(reason)}
                  </Text>
                  <Tag ui={ui} label={t("UsageCard.16", { a: count })} tone="warning" />
                </View>
              ))}
          </View>
        </>
      ) : null}
    </Card>
  );
}
