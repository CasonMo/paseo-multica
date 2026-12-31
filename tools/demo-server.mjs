// 脱敏演示服务器：仅含虚构种子数据（tools/demo-data.mjs），用于本地体验与媒体渲染对照。
// 启动：node tools/demo-server.mjs [port]（默认 4173）。用完关闭进程并删除演示连接。
import http from "node:http";
import * as D from "./demo-data.mjs";

const port = Number(process.argv[2] ?? 4173);
const notifications = [D.decision, ...D.inbox];
let answered = false;
const inbox = notifications.map((i) => ({ ...i }));

const routes = [
  [/^\/api\/config$/, () => ({ server_version: "demo", issue_blockers_supported: true })],
  [/^\/api\/agent-task-snapshot$/, () => D.snapshot],
  [/^\/api\/docs$/, () => ({ docs: [D.document], folders: [] })],
  [/^\/api\/docs\/doc-demo$/, () => D.document],
  [/^\/api\/docs\/doc-demo\/versions$/, () => [D.document]],
  [/^\/api\/projects\/([^/]+)$/, match => D.projects.find(project => project.id === match[1])],
  [/^\/api\/chat\/sessions\/([^/]+)\/messages\/page$/, () => ({ messages: D.sessionMessages, has_more: false })],
  [/^\/api\/dashboard\/usage\/by-(agent|squad)$/, () => D.usageDaily.map(row => ({...row,agent_id:D.agents[0].id,squad_id:D.squads[0].id}))],
  [/^\/api\/apps$/, () => ({ team: [], personal: [] })],
  [/^\/api\/app-requests$/, () => ({ requests: [] })],

  [/^\/api\/me$/, () => D.me],
  [/^\/api\/workspaces$/, () => D.workspaces],
  [/^\/api\/issue-statuses$/, () => ({ statuses: D.statuses.map(status => ({...status, is_system: true, parks_agent: false})) })],
  [/^\/api\/properties$/, () => ({ properties: D.properties })],
  [/^\/api\/quick-actions$/, () => ({ quick_actions: [] })],
  [/^\/api\/issues$/, () => ({ issues: D.issues, total: D.issues.length, created_by_user_id: D.me.id })],
  [/^\/api\/issues\/([^/]+)$/, (m) => D.issues.find((i) => i.id === m[1]) ?? D.issues[0]],
  [/^\/api\/issues\/([^/]+)\/children$/, () => ({ issues: [] })],
  [/^\/api\/issues\/([^/]+)\/labels$/, match => ({ labels: D.issues.find(issue => issue.id === match[1])?.labels ?? [] })],
  [/^\/api\/issues\/([^/]+)\/comments$/, match => ({ comments: match[1] === D.issues[0].id ? [...D.comments, { ...D.question, question_dismissed: answered }] : [] })],
  [/^\/api\/issues\/([^/]+)\/timeline$/, () => ({ timeline: D.timeline })],
  [/^\/api\/issues\/([^/]+)\/task-runs$/, () => ({ tasks: D.runs })],
  [/^\/api\/issues\/([^/]+)\/active-task$/, () => ({ tasks: D.runs.filter((r) => r.status === "running") })],
  [/^\/api\/issues\/([^/]+)\/usage$/, () => ({ cost_usd_ticks: 4_200_000, task_count: 3, terminal_task_count: 2, total_input_tokens: 275_000, total_output_tokens: 38_000, total_cache_read_tokens: 90_000, unreported_task_count: 0 })],
  [/^\/api\/agents$/, () => ({ agents: D.agents.map(agent => ({...agent, owner_id: D.me.id})), total: D.agents.length })],
  [/^\/api\/runtimes$/, () => ({ runtimes: D.runtimes })],
  [/^\/api\/projects$/, () => ({ projects: D.projects })],
  [/^\/api\/labels$/, () => ({ labels: D.labels, total: D.labels.length })],
  [/^\/api\/skills$/, () => ({ skills: D.skills })],
  [/^\/api\/squads$/, () => ({ squads: D.squads })],
  [/^\/api\/working-agents$/, () => ({ agents: [{ id: "agent-demo-2", name: D.agents[1].name, avatar_url: D.agents[1].avatar_url, running_task_count: 1, issue_ids: ["issue-demo-1"] }] })],
  [/^\/api\/inbox$/, () => ({ items: inbox.filter(entry => !entry.archived) })],
  [/^\/api\/inbox\/unread-count$/, () => ({ count: inbox.filter((i) => !i.read && !i.archived).length })],
  [/^\/api\/inbox\/archived$/, () => ({ items: [], total: 0 })],
  [/^\/api\/inbox\/snoozed$/, () => ({ items: [], total: 0 })],
  [/^\/api\/dashboard\/usage\/daily$/, () => D.usageDaily],
  [/^\/api\/dashboard\/failures\/daily$/, () => D.failuresDaily],
  [/^\/api\/dashboard\/runtime\/daily$/, () => D.runtimeDaily],
  [/^\/api\/chat\/sessions$/, () => D.sessions],
  [/^\/api\/chat\/sessions\/([^/]+)\/messages$/, () => ({ messages: D.sessionMessages })],
  [/^\/api\/autopilots$/, () => ({ autopilots: D.autopilots })],
  [/^\/api\/autopilots\/usage$/, () => ({ used: 3, limit: 100 })],
  [/^\/api\/autopilots\/([^/]+)\/runs$/, () => ({ runs: [{ id: "run-1", status: "completed", triggered_at: D.iso(18 * D.MIN), source: "schedule", issue_id: "issue-demo-5" }] })],
  [/^\/api\/issue-workflows$/, () => ({ workflows: D.workflows })],
  [/^\/api\/workspaces\/([^/]+)\/members$/, () => ({ members: D.members })],
  [/^\/api\/tokens$/, () => ({ tokens: D.tokens })],
  [/^\/api\/tasks\/([^/]+)\/messages$/, () => ({ messages: D.messages })],
];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const send = (data) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (req.method === "GET") {
    for (const [re, fn] of routes) {
      const m = url.pathname.match(re);
      if (m) return send(fn(m));
    }
    return send({});
  }
  if (req.method === "POST" && url.pathname === "/api/issues/table/rows") {
    req.resume();
    return send({ rows: D.issues.map(issue => ({issue})), total: D.issues.length });
  }
  if (req.method === "PUT" && /^\/api\/issues\/[^/]+$/.test(url.pathname)) {
    const issue = D.issues.find(item => url.pathname === "/api/issues/" + item.id);
    if (!issue) return res.writeHead(404).end();
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return res.writeHead(413).end();
      }
      const patch = JSON.parse(body);
      if (Object.keys(patch).length === 1 && typeof patch.status === "string") {
        const status = D.statuses.find(item => item.key === patch.status);
        if (!status) return res.writeHead(400).end();
        issue.status = status.key;
        issue.status_category = status.category;
        issue.updated_at = D.iso(0);
      }
      return send(issue);
    } catch {
      return res.writeHead(400).end();
    }
  }
  if (req.method === "POST" && /^\/api\/comments\/question-demo\/question-(answer|dismiss)$/.test(url.pathname)) {
    req.resume();
    answered = true;
    inbox[0].archived = true;
    return send({question:{...D.question, question_dismissed:true}});
  }
  if (req.method === "POST" && url.pathname === "/api/docs/doc-demo/collab-ticket") {
    req.resume();
    return send({ enabled: false });
  }
  if (req.method === "POST" && url.pathname === "/api/upload-file") {
    req.resume();
    req.on("end", () =>
      send({
        id: `att-demo-${Date.now()}`,
        filename: "demo-attachment.txt",
        url: "https://example.com/demo-attachment.txt",
        download_url: "https://example.com/demo-attachment.txt",
        markdown_url: "[demo-attachment.txt](https://example.com/demo-attachment.txt)",
      }),
    );
    return;
  }
  if (req.method === "POST" && url.pathname === "/api/issues/quick-create") {
    req.resume();
    req.on("end", () => send({ ok: true, task_id: `task-demo-quick-${Date.now()}` }));
    return;
  }
  if (url.pathname.startsWith("/api/inbox/") && req.method === "POST") {
    const id = url.pathname.split("/")[3];
    const item = inbox.find((i) => i.id === id);
    if (item) {
      if (url.pathname.endsWith("/read")) item.read = true;
      if (url.pathname.endsWith("/unread")) item.read = false;
      if (url.pathname.endsWith("/archive")) item.archived = true;
    }
    if (url.pathname.endsWith("/mark-all-read")) inbox.forEach((i) => (i.read = true));
  }
  send({ ok: true });
});
server.listen(port, "127.0.0.1", () => console.log(`demo server on http://127.0.0.1:${port}`));
