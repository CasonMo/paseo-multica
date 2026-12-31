import { logText } from "../../../../shared/redaction";
export { logText };

export type RawMessage = {
  call_id?: string;
  seq?: number;
  type?: string;
  tool?: string;
  input?: Record<string, unknown>;
  output?: string;
  content?: string;
  created_at?: string;
};

export function logSteps(messages: RawMessage[], startedAt: string | null, labels: { tool: string; think: string; text: string; error: string }, hideTools = false) {
  const results = new Map<string, RawMessage>();
  const calls = new Set<string>();
  const started = Date.parse(startedAt ?? "") || Date.parse(messages[0]?.created_at ?? "") || 0;
  for (const message of messages) {
    if (message.type === "tool_result" && message.call_id) results.set(message.call_id, message);
    if (message.type === "tool_use" && message.call_id) calls.add(message.call_id);
  }
  const steps = [];
  for (const [index, message] of messages.entries()) {
    const at = Date.parse(message.created_at ?? "") || started;
    const offsetMs = Math.max(0, at - started);
    const id = `${message.type}:${message.seq ?? index}:${message.call_id ?? ""}`;
    if (message.type === "tool_use") {
      const input = hideTools ? {} : message.input ?? {};
      const result = message.call_id ? results.get(message.call_id) : undefined;
      const end = Date.parse(result?.created_at ?? "");
      const durationMs = Number.isFinite(end) ? Math.max(0, end - at) : null;
      const tool = logText(message.tool) || labels.tool;
      const command = logText(input.command) || logText(input.file_path) || logText(input.pattern);
      const title = logText(input.description) || command.split("\n")[0] || tool;
      const detail = hideTools ? "" : [command, logText(result?.output || result?.content)].filter(Boolean).join("\n\n");
      steps.push({ id, offsetMs, durationMs, kind: "tool", tool, title, detail });
      continue;
    }
    if (message.type === "tool_result" && (hideTools || (message.call_id && calls.has(message.call_id)))) continue;
    const kind = message.type === "thinking" || message.type === "think" ? "think" :
      message.type === "tool_result" ? "tool" : message.type === "error" ? "error" :
      message.type === "text" || message.type === "assistant" ? "text" : null;
    if (!kind) continue;
    const detail = logText(message.content || message.output).trim();
    if (!detail) continue;
    steps.push({ id, offsetMs, durationMs: null, kind, tool: labels[kind], title: detail.split("\n")[0].slice(0, 140), detail });
  }
  return steps.sort((first, second) => first.offsetMs - second.offsetMs);
}

export function formatCost(ticks: number | undefined) {
  return Number.isFinite(ticks) ? `$${(Number(ticks) / 10_000_000_000).toFixed(2)}` : "—";
}
