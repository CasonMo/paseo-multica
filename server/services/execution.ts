import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { ApiRequestOutput, capabilitiesRpc, issueCommentCountsRpc, issueInsightsRpc, taskLogRpc } from "../../shared/contracts/rpc";
import type { ResolvedServer } from "../connections/store";
import { asList } from "../../shared/list";
import { requestMultica } from "../transport/http";

const COMMENT_CONTENT_LIMIT = 20_000;
const COMMENTS_CONTENT_BUDGET = 500_000;

export function limitComments(raw: unknown) {
  let remaining = COMMENTS_CONTENT_BUDGET;
  return asList(raw, "comments").filter(comment => comment && typeof comment === "object").map(comment => {
    if (typeof comment.content !== "string") return comment;
    const content = comment.content.slice(0, Math.min(COMMENT_CONTENT_LIMIT, remaining));
    remaining -= content.length;
    return content.length === comment.content.length ? comment : { ...comment, content, body_truncated: true };
  });
}

function commentTotal(result: ApiRequestOutput, issueId: string, roots: boolean): number | null {
  if (!result.ok || !result.data || typeof result.data !== "object") return null;
  const data = result.data as Record<string, unknown>;
  const rows = asList(data, "comments");
  if (rows.some(row => !row || typeof row.id !== "string" || (row.issue_id != null && row.issue_id !== issueId))) return null;
  if (typeof data.total === "number" && Number.isSafeInteger(data.total) && data.total >= rows.length) return data.total;
  if (result.commentsTruncated || data.has_more || data.next_cursor) return null;
  if (!Array.isArray(data) && !["comments", "items", "list", "results", "data"].some(key => Array.isArray(data[key]))) return null;
  let total = rows.length;
  if (roots) {
    for (const row of rows) {
      const replies = row.reply_count ?? 0;
      if (typeof replies !== "number" || replies < 0 || !Number.isSafeInteger(replies)) return null;
      total += replies;
    }
  }
  return Number.isSafeInteger(total) ? total : null;
}

async function readCommentTotal(server: ResolvedServer, issueId: string) {
  const result = await requestMultica({
    server, method: "GET", path: `/api/issues/${issueId}/comments`,
    query: { roots_only: true, summary: true }, timeoutMs: 8000,
  });
  return commentTotal(result, issueId, true);
}

export function createExecutionService(resolveScope: (input: RpcInput<typeof capabilitiesRpc>) => Promise<ResolvedServer>) {
  const issueCommentCounts = async (input: RpcInput<typeof issueCommentCountsRpc>) => {
    const server = await resolveScope(input);
    const counts: Record<string, number> = Object.create(null);
    await Promise.all([...new Set(input.issueIds)].map(async issueId => {
      const total = await readCommentTotal(server, issueId);
      if (total !== null) counts[issueId] = total;
    }));
    return counts;
  };
  const logInflight = new Map<string, Promise<RpcOutput<typeof taskLogRpc>>>();
  const issueInsights = async (
    input: RpcInput<typeof issueInsightsRpc>,
  ): Promise<RpcOutput<typeof issueInsightsRpc>> => {
    const server = await resolveScope(input);
    const call = async (path: string) => {
      const result = await requestMultica({ server, method: "GET", path, workspaceId: server.workspaceId, timeoutMs: 12000 });
      return result.ok ? result.data : null;
    };
    const [runsRaw, usageRaw, timelineRaw, commentsResult] = await Promise.all([
      call(`/api/issues/${input.issueId}/task-runs?limit=200`),
      call(`/api/issues/${input.issueId}/usage`),
      call(`/api/issues/${input.issueId}/timeline?limit=200`),
      requestMultica({ server, method: "GET", path: `/api/issues/${input.issueId}/comments?limit=200`, timeoutMs: 12000 }),
    ]);
    const commentsRaw = commentsResult.ok ? commentsResult.data : null;
    const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : v);
    const runs = asList(runsRaw, "tasks", "runs").map((r) => ({ ...r, result: r.result && typeof r.result === "object" ? { ...r.result, output: clip((r.result as Record<string, unknown>).output, 300) } : r.result }));
    const timeline = asList(timelineRaw, "timeline", "entries").map((e) => ({ ...e, details: e.details && typeof e.details === "object" ? { ...e.details, handoff_note: clip((e.details as Record<string, unknown>).handoff_note, 400) } : e.details }));
    const comments = limitComments(commentsRaw);
    return {
      runs,
      usage: usageRaw && typeof usageRaw === "object" && !Array.isArray(usageRaw) ? (usageRaw as Record<string, unknown>) : {},
      timeline,
      comments,
      commentTotal: commentsResult.commentsTruncated ? await readCommentTotal(server, input.issueId)
        : commentTotal(commentsResult, input.issueId, false),
      error: [runsRaw, usageRaw, timelineRaw, commentsRaw].some(value => value == null) ? "err.steps_read" : null,
    };
  };

  const taskLog = async (
    input: RpcInput<typeof taskLogRpc>,
  ): Promise<RpcOutput<typeof taskLogRpc>> => {
    // 运行中 messages 可能长轮询：同 task 的并发请求合并为一次上游 fetch，避免占满连接池
    const server = await resolveScope(input);
    const key = JSON.stringify([server.id, server.updatedAt, server.workspaceId, input.userId, input.taskId]);
    const existing = logInflight.get(key);
    if (existing) return existing;
    const promise = (async (): Promise<RpcOutput<typeof taskLogRpc>> => {
      const result = await requestMultica({ server, method: "GET", path: `/api/tasks/${input.taskId}/messages`, workspaceId: server.workspaceId });
      const data = result.ok ? result.data : null;
      const raw = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as Record<string, unknown>).messages) ? (data as Record<string, unknown>).messages : [];
      const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);
      const messages = (raw as Record<string, unknown>[]).slice(-300).map((m) => {
        const input = (m.input ?? {}) as Record<string, unknown>;
        return {
          call_id: m.call_id,
          seq: m.seq,
          type: m.type,
          tool: m.tool,
          created_at: m.created_at,
          input: {
            command: clip(input.command, 1500),
            description: clip(input.description, 300),
            file_path: clip(input.file_path, 300),
            pattern: clip(input.pattern, 300),
          },
          output: clip(m.output, 1500),
          content: clip(m.content, 1500),
        };
      });
      return { messages: messages as Record<string, unknown>[], error: result.ok ? null : result.error ?? "err.steps_read" };
    })();
    logInflight.set(key, promise);
    const clear = () => logInflight.delete(key);
    promise.then(clear, clear);
    return promise;
  };

  return { issueCommentCounts, issueInsights, taskLog };
}
