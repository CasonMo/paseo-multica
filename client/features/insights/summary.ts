export interface Measure {
  agent_id?: string;
  squad_id?: string;
  task_count?: number;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd_ticks?: number;
  total_seconds?: number;
}

export function summarize(rows: Measure[], failures: Measure[], runtimes: Measure[], group: "agent" | "squad") {
  const groups = new Map<string, { id: string; count: number; tokens: number; ticks?: number; failed: number; seconds: number }>();
  const finite = (value?: number) => typeof value === "number" && Number.isFinite(value) ? value : 0;
  const get = (row: Measure) => {
    const id = (group === "agent" ? row.agent_id : row.squad_id) ?? "";
    if (!groups.has(id)) groups.set(id, { id, count: 0, tokens: 0, failed: 0, seconds: 0 });
    return groups.get(id)!;
  };
  for (const row of rows) {
    const entry = get(row);
    entry.count += finite(row.task_count);
    entry.tokens += finite(row.input_tokens) + finite(row.output_tokens);
    if (row.cost_usd_ticks != null) entry.ticks = (entry.ticks ?? 0) + finite(row.cost_usd_ticks);
  }
  for (const row of failures) get(row).failed += finite(row.task_count);
  for (const row of runtimes) get(row).seconds += finite(row.total_seconds);
  return [...groups.values()].sort((left, right) => right.tokens - left.tokens);
}
