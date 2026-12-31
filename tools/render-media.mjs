// 由虚构种子数据（tools/demo-data.mjs）构造 listing 媒体：插件真实色板（Ghostty 深色）的界面渲染图。
// 用法：node tools/render-media.mjs [zh|en]（默认 zh）→ assets/screenshots/<locale>/*.svg + assets/icon.svg
// 再用 rsvg-convert 栅格化为 PNG。不含任何真实数据；作者已确认以此类构造图作为脱敏媒体。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as D from "./demo-data.mjs";
import "./resolve-ts.mjs";

const { buildQueue } = await import("../client/features/workbench/queue.ts");

const LOCALE = process.argv[2] === "en" ? "en" : "zh";
const L = (zh, en) => (LOCALE === "en" ? en : zh);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "assets", "screenshots", LOCALE);
fs.mkdirSync(outDir, { recursive: true });
const logoFull = fs.readFileSync(path.join(root, "client", "ui", "Logo.tsx"), "utf8").match(/`(<svg[\s\S]*?<\/svg>)`/)[1];
const logoInner = logoFull.replace(/<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

const TITLES_EN = [
  "Demo issue: handoff prompt flows to qa_passed first",
  "Demo issue: add recommended / what-if-not-chosen to judging material",
  "Demo issue: digital human entry copy tweak",
  "Demo issue: sync complexity score to ticket attachments",
  "Demo issue: architect model cost tiers",
  "Demo issue: executor namespace boundary check",
  "Demo issue: report callback deduction dedupe",
  "Demo issue: split approval card read-only fields",
  "Demo issue: QA-exempt ticket gate prompt",
  "Demo issue: snapshot zero-diff index sync",
];
const titleOf = (i) => (LOCALE === "en" ? TITLES_EN[i] : D.issueTitles[i]);
const AGENT_NAMES_EN = ["Stardust·Demo Agent", "Bluewhale·Demo Agent", "Amber·Demo Agent", "Celadon·Demo Agent"];
const agentName = (i) => (LOCALE === "en" ? AGENT_NAMES_EN[i] : D.agents[i].name);
const PROJECTS_EN = ["Demo Project·Flow Repo", "Demo Project·Ads Console"];
const projectName = (i) => (LOCALE === "en" ? PROJECTS_EN[i] : D.projects[i].title);
const STATUS_EN = { backlog: "Backlog", todo: "Todo", in_progress: "In progress", in_review: "In review", done: "Done", closed: "Closed" };
const statusName = (cat) => (LOCALE === "en" ? STATUS_EN[cat] : D.statuses.find((s) => s.category === cat)?.name);
const relTime = (isoStr) => {
  const m = Math.round((Date.now() - Date.parse(isoStr)) / 60000);
  if (LOCALE === "en") return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  return D.relTime(isoStr);
};

const C = {
  shell: "#21252d", canvas: "#282c34", card: "#2f333d", fill: "#383c48", fillStrong: "#31353c",
  border: "#3f4454", line: "#454b5b", fg: "#fafafa", muted: "#c8ccd8", faint: "#a0a4b2",
  brand: "#7aa2f7", success: "#3fb950", warning: "#e3b341", danger: "#ff7b72", info: "#58a6ff", high: "#f0883e",
};
const PAIRS = [["#7aa2f7", "#56b6c2"], ["#3fb950", "#56b6c2"], ["#e3b341", "#f0883e"], ["#b48ead", "#7aa2f7"], ["#ff7b72", "#b48ead"], ["#a8b0c2", "#8b93a7"]];
const FONT = "PingFang SC, Hiragino Sans GB, Helvetica Neue, Arial, sans-serif";
const MONO = "SF Mono, Menlo, Consolas, monospace";
const W = 1600, H = 900;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cw = (ch, size) => (ch.charCodeAt(0) > 0x2e80 ? size : /[ A-Z]/.test(ch) ? size * 0.62 : size * 0.55);
const tw = (s, size) => [...String(s)].reduce((w, ch) => w + cw(ch, size), 0);
const fit = (s, maxW, size) => {
  let out = "";
  for (const ch of String(s)) {
    if (tw(out + ch, size) > maxW - size) return out + "…";
    out += ch;
  }
  return out;
};
const rect = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 0}" fill="${o.fill ?? "none"}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ""}${o.opacity != null ? ` opacity="${o.opacity}"` : ""}/>`;
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="${o.mono ? MONO : FONT}" font-size="${o.size ?? 13}" fill="${o.fill ?? C.fg}"${o.weight ? ` font-weight="${o.weight}"` : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.opacity != null ? ` opacity="${o.opacity}"` : ""}>${esc(s)}</text>`;
const line = (x1, y1, x2, y2, stroke = C.line, sw = 1) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"/>`;
const circle = (cx, cy, r, o = {}) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${o.fill ?? "none"}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ""}/>`;
const card = (x, y, w, h) => rect(x, y, w, h, { r: 12, fill: C.card, stroke: C.border });
const chip = (x, y, label, o = {}) => {
  const size = o.size ?? 11;
  const w = tw(label, size) + 14;
  return rect(x, y, w, 20, { r: 6, fill: o.bg ?? C.fill }) + text(x + 7, y + 14, label, { size, fill: o.fg ?? C.muted, weight: 500 });
};
let gradSeq = 0;
const defs = [];
const avatar = (x, y, size, seedChar, pairIdx) => {
  const pair = PAIRS[pairIdx % PAIRS.length];
  const id = `av${gradSeq++}`;
  defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${pair[0]}"/><stop offset="1" stop-color="${pair[1]}"/></linearGradient>`);
  return circle(x + size / 2, y + size / 2, size / 2, { fill: `url(#${id})` }) + text(x + size / 2, y + size / 2 + size * 0.18, seedChar, { size: size * 0.42, fill: "#111111", weight: 700, anchor: "middle" });
};
const dot = (x, y, color) => circle(x, y, 4, { fill: color });
const bell = (x, y, color = C.faint) => `<path d="M${x} ${y + 8} q0 -6 5 -6 q5 0 5 6 l1.5 3 h-13 z" fill="none" stroke="${color}" stroke-width="1.4"/><path d="M${x + 3.5} ${y + 12.5} q1.5 2 3 0" fill="none" stroke="${color}" stroke-width="1.4"/>`;
const spinner = (x, y, color = C.brand) => `<path d="M${x + 7} ${y} a7 7 0 1 1 -7 7" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`;
const chevron = (x, y, color = C.faint) => `<path d="M${x} ${y} l4 4 l-4 4" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`;
const btn = (x, y, label, o = {}) => {
  const size = 12;
  const w = tw(label, size) + 24;
  return { svg: rect(x, y, w, 30, { r: 8, fill: o.primary ? C.fg : C.card, stroke: o.primary ? undefined : C.border }) + text(x + 12, y + 19.5, label, { size, fill: o.primary ? C.canvas : C.muted, weight: 500 }), w };
};

const railIcon = (key, x, y, color) => {
  const s = { fill: "none", stroke: color, sw: 1.5 };
  switch (key) {
    case "overview": return rect(x, y, 7, 7, { r: 1.5, ...s }) + rect(x + 9, y, 7, 7, { r: 1.5, ...s }) + rect(x, y + 9, 7, 7, { r: 1.5, ...s }) + rect(x + 9, y + 9, 7, 7, { r: 1.5, ...s });
    case "issues": return line(x, y + 2, x + 16, y + 2, color, 1.5) + line(x, y + 8, x + 16, y + 8, color, 1.5) + line(x, y + 14, x + 10, y + 14, color, 1.5);
    case "docs": return `<path d="M${x + 1} ${y + 2} h5 q2 0 2 2 v10 h-5 q-2 0 -2 -2 z M${x + 9} ${y + 4} q0 -2 2 -2 h4 v10 h-4 q-2 0 -2 2 z" fill="none" stroke="${color}" stroke-width="1.5"/>`;
    case "projects": return `<path d="M${x} ${y + 3} h6 l2 2 h8 v9 h-16 z" fill="none" stroke="${color}" stroke-width="1.5"/>`;
    case "team": return circle(x + 5, y + 5, 3, { stroke: color, sw: 1.5 }) + circle(x + 12, y + 6, 2.5, { stroke: color, sw: 1.5 }) + `<path d="M${x} ${y + 14} q5 -5 10 0 M${x + 9} ${y + 14} q3.5 -4 7 0" fill="none" stroke="${color}" stroke-width="1.5"/>`;
    case "chat": return `<path d="M${x} ${y} h16 v10 h-9 l-4 4 v-4 h-3 z" fill="none" stroke="${color}" stroke-width="1.5"/>`;
    case "autopilot": return rect(x + 2, y + 4, 12, 9, { r: 2, stroke: color, sw: 1.5 }) + line(x + 8, y, x + 8, y + 4, color, 1.5) + circle(x + 5.5, y + 8.5, 1.2, { fill: color }) + circle(x + 10.5, y + 8.5, 1.2, { fill: color });
    case "workflows": return circle(x + 3, y + 3, 2.5, { stroke: color, sw: 1.5 }) + circle(x + 13, y + 13, 2.5, { stroke: color, sw: 1.5 }) + `<path d="M${x + 5.5} ${y + 3} h5 q2 0 2 2 v5" fill="none" stroke="${color}" stroke-width="1.5"/>`;
    default: return `<path d="M${x} ${y + 2} h8 l6 6 l-8 8 l-6 -6 z" fill="none" stroke="${color}" stroke-width="1.5"/>` + circle(x + 4, y + 6, 1.2, { fill: color });
  }
};
const sidebar = (active) => {
  let panel = rect(0, 0, 244, H, { fill: C.shell }) + line(244, 0, 244, H, C.border);
  panel += `<g transform="translate(20,17) scale(${28 / 512})">${logoInner}</g>` + text(60, 37, "Multica", { size: 17, weight: 700 });
  panel += rect(12, 62, 220, 40, { fill: C.fill, r: 9 }) + avatar(22, 70, 24, L("示", "D"), 3);
  panel += text(56, 87, L(D.workspaces[0].name, "Demo Workspace"), { weight: 600 }) + chevron(210, 78);
  panel += rect(12, 110, 220, 34, { fill: C.card, stroke: C.border, r: 8 });
  panel += text(26, 132, "+", { size: 17, fill: C.brand, weight: 600 }) + text(48, 132, L("新建", "New"), { size: 13, weight: 600 });
  const entries = [
    ["home", "工作台", "Workbench", "overview"], ["inbox", "收件箱", "Inbox"], ["mine", "我的工作", "My work", "team"],
    ["", "工作区", "Workspace"], ["issues", "任务", "Issues"], ["projects", "项目", "Projects"],
    ["docs", "知识库", "Knowledge base"], ["chat", "聊天", "Chat"],
    ["", "团队", "Team"], ["agents", "智能体", "Agents", "autopilot"], ["team", "小队", "Squads"],
    ["runtimes", "运行时", "Runtimes", "projects"], ["skills", "技能", "Skills", "overview"],
    ["", "管理", "Manage"], ["automation", "自动化", "Automation", "autopilot"], ["workflows", "工作流", "Workflows"],
    ["labels", "标签", "Labels"], ["overview", "统计分析", "Analytics"], ["settings", "设置", "Settings", "workflows"],
  ];
  entries.forEach(([key, zh, en, icon], index) => {
    const top = 152 + index * 36;
    const tint = key === active ? C.brand : C.muted;
    if (!key) {
      panel += text(24, top + 25, L(zh, en.toUpperCase()), { size: 11, weight: 600, fill: C.faint });
      return;
    }
    if (key === active) panel += rect(12, top, 220, 34, { r: 8, fill: C.fill });
    panel += key === "inbox" ? bell(27, top + 10, tint) : railIcon(icon ?? key, 25, top + 10, tint);
    panel += text(55, top + 23, L(zh, en), { fill: tint, size: 14, weight: key === active ? 700 : 500 });
    if (key === "inbox") panel += chip(196, top + 8, [D.decision, ...D.inbox].filter(item => !item.read).length, { fg: C.brand });
  });
  return panel;
};
const statusColor = (cat) => D.statuses.find((s) => s.category === cat)?.color ?? C.faint;
const prioMark = (x, y, prio) => {
  const color = { urgent: C.danger, high: C.high, medium: C.warning, low: C.info, none: C.faint }[prio] ?? C.faint;
  const bars = { urgent: 4, high: 3, medium: 2, low: 1, none: 0 }[prio] ?? 0;
  let s = "";
  for (let i = 0; i < 4; i++) s += rect(x + i * 3.4, y + 8 - (i + 1) * 2, 2.4, (i + 1) * 2, { r: 0.8, fill: i < bars ? color : C.fill });
  return s;
};
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs.join("")}</defs>${rect(0, 0, W, H, { fill: C.canvas })}${body}</svg>`;

const workbench = () => {
  defs.length = 0; gradSeq = 0;
  let body = sidebar("home");
  const question = D.question.question.questions[0];
  const headings = [L("待我决策", "Decisions"), L("执行中", "In flight"), L("运行异常", "Failed"), L("待跟进", "Follow up")];
  const colors = [C.brand, C.success, C.danger, C.warning];
  const queue = buildQueue([D.decision, ...D.inbox], D.snapshot, D.agents.map(agent => ({ ...agent, owner_id: D.me.id })),
    D.me.id, true, { statuses: D.statuses, issues: D.issues });
  const items = [queue.decisions, queue.active, queue.failed, queue.followUp];
  body += text(269, 38, L("工作台", "Workbench"), { size: 20, weight: 700 }) + chip(391, 22, L("实时同步", "Live"), { fg: C.success });
  body += btn(1465, 17, L("＋ 新建任务", "+ New issue"), { primary: true }).svg;
  body += line(245, 64, W, 64) + line(655, 64, 655, H);
  body += btn(265, 84, L("我的工作", "My work"), { primary: true }).svg + btn(358, 84, L("工作区", "Workspace")).svg;
  body += rect(265, 233, 370, 40, { r: 9, stroke: C.line }) + text(282, 258, L("按编号、标题或负责人搜索", "Search by ID, title or assignee"), { fill: C.faint });
  let top = 305;
  items.forEach((group, section) => {
    const left = 265 + section % 2 * 189;
    const row = 129 + Math.floor(section / 2) * 50;
    const tint = colors[section];
    body += card(left, row, 181, 44) + dot(left + 16, row + 22, tint);
    body += text(left + 31, row + 27, headings[section], { fill: C.muted });
    body += text(left + 166, row + 29, group.length, { size: 19, weight: 700, anchor: "end" });
    body += rect(261, top - 19, 378, 28, { r: 6, fill: tint, opacity: 0.2 });
    body += text(271, top, headings[section] + " · " + group.length, { size: 13, fill: C.fg, weight: 600 });
    top += 14;
    group.forEach(item => {
      if (top + 74 > H) return;
      const index = D.issues.findIndex(issue => issue.id === item.issueId);
      const actor = D.agents.findIndex(agent => agent.name === item.info);
      const state = [L("智能体提问", "Agent question"), item.status === "queued" ? L("排队中", "Queued") : L("执行中", "Running"),
        L("执行失败", "Failed"), statusName(D.catByIndex[index])][section];
      const info = section === 0 ? L(question.title, "How should we handle this handoff?") : actor < 0 ? L(D.me.name, "Demo User") : agentName(actor);
      if (section === 0) body += rect(261, top, 378, 81, { fill: C.fill, stroke: C.border, r: 10 });
      body += text(277, top + 20, state, { size: 12, fill: tint, weight: 600 });
      body += text(405, top + 20, item.identifier, { size: 11, mono: true, fill: C.faint });
      body += text(620, top + 20, relTime(item.time), { size: 11, fill: C.faint, anchor: "end" });
      body += text(277, top + 44, fit(titleOf(index), 345, 14), { weight: 600, size: 14 });
      body += text(277, top + 66, info, { fill: C.faint, size: 12 });
      top += 87;
    });
    top += 23;
  });
  body += text(686, 102, D.issues[0].identifier, { size: 13, mono: true, fill: C.faint });
  body += text(1566, 104, "⤢     ×", { anchor: "end", size: 18, fill: C.muted });
  body += text(686, 145, titleOf(0), { size: 22, weight: 700 });
  body += chip(686, 164, statusName(D.catByIndex[0]), { fg: C.info, size: 12 }) + chip(800, 164, agentName(0), { size: 12 }) + chip(980, 164, projectName(0), { size: 12 });
  body += card(685, 215, 885, 264) + avatar(710, 236, 28, agentName(0)[0], 0);
  body += text(750, 255, agentName(0), { size: 14, weight: 600 }) + chip(1394, 238, L("等待你的回复", "Awaiting your reply"), { fg: C.warning });
  body += text(710, 301, L(question.title, "How should we handle this handoff?"), { size: 17, weight: 700 });
  question.options.forEach((option, index) => {
    const row = 320 + index * 47;
    body += rect(710, row, 835, 39, { r: 8, stroke: C.line }) + circle(732, row + 20, 6, { stroke: C.faint });
    body += text(752, row + 25, L(option.label, index ? "Hold this handoff" : "Complete the checks, then hand off"), { size: 14 });
    if (option.recommended) body += chip(1435, row + 10, L("推荐", "Recommended"), { fg: C.success });
  });
  body += btn(710, 427, L("补充说明", "Add context")).svg + btn(1435, 427, L("提交回答", "Send reply"), { primary: true }).svg;
  body += avatar(690, 532, 30, L("演", "D"), 5) + text(734, 552, L(D.me.name, "Demo User"), { weight: 700 });
  body += text(734, 582, L(D.comments[1].content, "What is next? Please continue the demo workflow."), { size: 15 });
  body += rect(734, 604, 829, 53, { fill: C.card, r: 10 }) + spinner(753, 623, C.success);
  body += text(782, 635, agentName(1), { weight: 600 }) + text(949, 635, L(D.messages[1].input.description, "Check demo workspace status"), { fill: C.muted });
  body += text(1538, 635, relTime(D.runs[2].started_at), { fill: C.faint, anchor: "end" });
  body += card(685, 750, 885, 123) + text(710, 785, L("回复…", "Reply…"), { size: 15, fill: C.faint });
  body += text(710, 847, L("@ 提及      附件      快捷操作", "@ Mention       Attach       Quick actions"), { fill: C.muted }) + btn(1470, 827, L("发送", "Send"), { primary: true }).svg;
  return wrap(body);
};

const kanban = () => {
  defs.length = 0; gradSeq = 0;
  let s = sidebar("issues");
  const x = 264, mw = W - x - 16;
  s += text(x, 34, L("全部任务", "All issues"), { size: 15, weight: 600 });
  s += rect(x + 90, 16, 320, 30, { r: 8, fill: C.card, stroke: C.border }) + text(x + 102, 35, L("搜索需求标题或编号…", "Search issue title or number…"), { size: 12, fill: C.faint });
  const modes = [L("列表", "List"), L("看板", "Board"), L("表格", "Table"), L("甘特图", "Gantt"), L("泳道图", "Swimlanes")];
  modes.forEach((label, index) => {
    s += btn(732 + index * 82, 16, label, { primary: index === 1 }).svg;
  });
  s += btn(1238, 16, L("筛选", "Filters")).svg + btn(1318, 16, L("分组", "Group")).svg;
  s += btn(1400, 16, L("保存视图", "Save view")).svg + btn(1510, 16, L("新建", "New"), { primary: true }).svg;
  const cols = ["backlog", "todo", "in_progress", "in_review", "done", "closed"];
  const cw = (mw - 5 * 12) / 6;
  cols.forEach((cat, ci) => {
    const cx = x + ci * (cw + 12);
    const items = D.issues.map((issue, i) => ({ issue, i })).filter(({ issue }) => issue.status_category === cat);
    s += rect(cx, 60, cw, H - 112, { r: 12, fill: C.fill, opacity: 0.4 });
    s += dot(cx + 16, 80, statusColor(cat)) + text(cx + 28, 84, statusName(cat), { size: 13, weight: 500 }) + text(cx + 28 + tw(statusName(cat), 13) + 8, 84, String(items.length), { size: 11.5, fill: C.faint });
    s += text(cx + cw - 16, 84, "+", { size: 15, fill: C.faint, anchor: "end" });
    items.forEach(({ issue, i }, k) => {
      const cy = 96 + k * 146;
      s += rect(cx + 8, cy, cw - 16, 138, { r: 10, fill: C.card, stroke: C.border });
      s += text(cx + 18, cy + 20, issue.identifier, { size: 10.5, fill: C.faint, mono: true });
      s += prioMark(cx + cw - 40, cy + 10, issue.priority);
      const t = titleOf(i).replace(/^(示例需求：|Demo issue: )/, "");
      let first = fit(t, cw - 36, 12.5).replace(/…$/, "");
      if (LOCALE === "en" && first.length < t.length && t[first.length] !== " " && first.includes(" ")) {
        first = first.slice(0, first.lastIndexOf(" "));
      }
      s += text(cx + 18, cy + 40, first, { size: 12.5, weight: 500 });
      s += text(cx + 18, cy + 56, fit(t.slice(first.length).trim(), cw - 36, 12.5), { size: 12.5, weight: 500 });
      const label = issue.labels[0];
      const gate = label.id === D.labels[0].id;
      s += chip(cx + 18, cy + 63, L(label.name.split("·")[1], gate ? "Gate" : "Cost"), {
        size: 11, bg: label.color, fg: gate ? C.fg : C.shell,
      });
      const total = [...D.comments, D.question].filter(item => item.issue_id === issue.id).length;
      s += text(cx + 18, cy + 99, L(`${total} 条评论`, `${total} comments`), { size: 11, fill: C.muted });
      if (total > D.seenComments) {
        const added = total - D.seenComments;
        s += chip(cx + cw - 73, cy + 85, L(`新增 ${added}`, `${added} new`), { size: 11, bg: C.brand, fg: C.shell });
      }
      const ai = issue.assignee_type === "agent" ? D.agents.findIndex((a) => a.id === issue.assignee_id) : -1;
      s += avatar(cx + 18, cy + 110, 18, ai >= 0 ? agentName(ai)[0] : L("演", "D"), ai >= 0 ? ai : 5);
      s += chip(cx + 42, cy + 110, fit(projectName(D.projects.findIndex((p) => p.id === issue.project_id)).replace(/^(示例项目·|Demo Project·)/, ""), 70, 10), { size: 10 });
    });
  });
  s += line(245, H - 42, W, H - 42) +
    text(x, H - 16, L(`共 ${D.issues.length} 条 · 已全部加载`, `${D.issues.length} items · all loaded`), { size: 12, fill: C.muted });
  return wrap(s);
};

const issueDetail = () => {
  defs.length = 0; gradSeq = 0;
  let s = sidebar("issues");
  const x = 264, pw = 296, px = W - 16 - pw, cw = px - x - 14;
  s += text(x, 30, L("任务 / DEMO-1", "Issues / DEMO-1"), { size: 12, fill: C.faint });
  s += text(x, 62, titleOf(0), { size: 19, weight: 700 });
  s += chip(x, 76, L("进行中", "In progress"), { bg: "rgba(0,112,227,0.15)", fg: C.info, size: 11 });
  s += chip(x + 102, 76, L("优先级 紧急", "Priority Urgent"), { bg: "rgba(240,136,62,0.15)", fg: C.high, size: 11 });
  let y = 116;
  s += card(x, y, cw, 190);
  s += avatar(x + 16, y + 16, 22, agentName(0)[0], 0);
  s += text(x + 46, y + 31, agentName(0), { size: 13.5, weight: 600 });
  s += chip(x + 46 + tw(agentName(0), 13.5) + 8, y + 17, L("智能体", "Agent"), { bg: "rgba(122,162,247,0.15)", fg: C.brand, size: 10 });
  s += text(x + cw - 16, y + 31, L("49 分钟前", "49 min ago"), { size: 11.5, fill: C.faint, anchor: "end" });
  s += text(x + 46, y + 62, L("【示例分析】通过", "[Demo analysis] passed"), { size: 13.5, weight: 700 });
  s += text(x + 46, y + 86, L("已按虚构门禁确认 4 项清单：DEMO_ARCH 与 DEMO_SENIOR 的步骤正文与", "Fictional gate check confirmed 4 items: DEMO_ARCH and DEMO_SENIOR step bodies and"), { size: 12.5, fill: C.muted });
  s += text(x + 46, y + 104, L("检查项回读一致，无人工项。", "check items read back consistently, no manual items."), { size: 12.5, fill: C.muted });
  s += rect(x + 46, y + 116, 150, 20, { r: 5, fill: C.fill }) + text(x + 54, y + 130, "demo.py --check", { size: 11, fill: C.muted, mono: true });
  s += text(x + 204, y + 130, L("通过，86 个文件零差异。", "passed, 86 files zero diff."), { size: 12.5, fill: C.muted });
  s += text(x + 46, y + 166, L("运行日志 · 3m", "Run log · 3m"), { size: 11.5, fill: C.faint }) + chevron(x + 46 + tw(L("运行日志 · 3m", "Run log · 3m"), 11.5) + 6, y + 158);
  y += 204;
  s += card(x, y, cw, 252);
  s += avatar(x + 16, y + 16, 22, L("演", "D"), 5);
  s += text(x + 46, y + 31, L("演示用户", "Demo User"), { size: 13.5, weight: 600 });
  if (D.comments[1].actor_source === "mcp") {
    s += chip(x + 46 + tw(L("演示用户", "Demo User"), 13.5) + 8, y + 17, L("MCP 代发", "Via MCP"), { bg: C.brand, fg: C.shell, size: 10 });
  }
  s += text(x + 190, y + 31, L("回复 星尘·示例智能体", "Reply to Stardust·Demo Agent"), { size: 11.5, fill: C.faint });
  s += text(x + cw - 16, y + 31, L("3 分钟前", "3 min ago"), { size: 11.5, fill: C.faint, anchor: "end" });
  s += text(x + 46, y + 60, L("下一步要做什么？请继续示例流程。", "What next? Continue the demo flow."), { size: 13 });
  s += rect(x + 16, y + 76, cw - 32, 34, { r: 8, fill: C.canvas });
  s += avatar(x + 24, y + 83, 20, agentName(1)[0], 1);
  s += text(x + 52, y + 97, agentName(1), { size: 12.5, weight: 500 });
  s += spinner(x + 52 + tw(agentName(1), 12.5) + 10, y + 86);
  s += text(x + 52 + tw(agentName(1), 12.5) + 32, y + 97, L("查看示例工作区状态", "Check demo workspace status"), { size: 12.5, fill: C.muted });
  s += text(x + cw - 70, y + 97, "1m 10s", { size: 11, fill: C.faint, anchor: "end" });
  s += chevron(x + cw - 56, y + 89);
  s += rect(x + cw - 40, y + 86, 12, 12, { r: 2.5, stroke: C.faint, sw: 1.5 });
  s += line(x + 16, y + 122, x + cw - 16, y + 122, C.line);
  s += avatar(x + 16, y + 134, 22, agentName(2)[0], 2);
  s += text(x + 46, y + 149, agentName(2), { size: 13.5, weight: 600 });
  s += text(x + cw - 16, y + 149, L("33 分钟前", "33 min ago"), { size: 11.5, fill: C.faint, anchor: "end" });
  s += text(x + 46, y + 176, L("【示例评审】通过：净差异只有本单内容，冲突保留双方。", "[Demo review] passed: net diff only this issue, conflicts keep both sides."), { size: 13 });
  s += line(x + 16, y + 196, x + cw - 16, y + 196, C.line);
  s += rect(x + 16, y + 208, cw - 32, 30, { r: 8, fill: C.canvas, stroke: C.border });
  s += text(x + 28, y + 227, L("回复…", "Reply…"), { size: 12.5, fill: C.faint });
  s += text(x + cw - 60, y + 227, "@", { size: 13, fill: C.faint }) + `<path d="M${x + cw - 40} ${y + 220} l14 6 l-14 6 l3 -6 z" fill="${C.faint}"/>`;
  y += 266;
  s += chevron(x + 4, y + 4) + text(x + 18, y + 14, L("2 条动态", "2 activities"), { size: 12, fill: C.muted });
  s += line(245, H - 114, px - 7, H - 114, C.line);
  s += card(x, H - 103, cw, 87) + text(x + 14, H - 74, L("留下评论…", "Leave a comment…"), { size: 13, fill: C.faint });
  s += text(x + 14, H - 36, L("@ 提及     附件", "@ Mention     Attach"), { size: 12, fill: C.muted });
  s += btn(x + cw - 74, H - 58, L("发送", "Send")).svg;
  s += card(px, 116, pw, 300);
  s += text(px + 14, 142, L("属性", "Attributes"), { size: 13, weight: 600 });
  const attrs = [
    [L("状态", "Status"), L("进行中", "In progress")],
    [L("优先级", "Priority"), L("紧急", "Urgent")],
    [L("负责人", "Assignee"), agentName(1)],
    [L("项目", "Project"), projectName(0)],
    [L("标签", "Labels"), L("示例标签·门禁", "Demo Label·Gate")],
    [L("风险", "Risk"), L("低", "Low")],
  ];
  attrs.forEach(([k, v], i) => {
    const ay = 162 + i * 34;
    s += text(px + 14, ay + 12, k, { size: 12, fill: C.faint });
    s += text(px + 76, ay + 12, fit(v, pw - 92, 12.5), { size: 12.5 });
    if (i < attrs.length - 1) s += line(px + 14, ay + 22, px + pw - 14, ay + 22, C.line);
  });
  s += card(px, 430, pw, 220);
  s += text(px + 14, 456, L("执行日志 · 3", "Execution log · 3"), { size: 13, weight: 600 });
  const ex = [["$0.42", L("已花费", "Spent")], ["403K", "Token"], ["5m", L("智能体工作", "Agent work")]];
  ex.forEach(([v, k], i) => {
    const exx = px + 14 + i * 92;
    s += text(exx, 486, v, { size: 15, weight: 700 }) + text(exx, 502, k, { size: 10.5, fill: C.faint });
  });
  s += text(px + 14, 528, L("详情 · 3 次运行", "Details · 3 runs"), { size: 11.5, fill: C.brand });
  D.runs.slice(0, 2).forEach((r, i) => {
    const ry = 542 + i * 44;
    s += line(px + 14, ry, px + pw - 14, ry, C.line);
    const ai = D.agents.findIndex((g) => g.id === r.agent_id);
    s += avatar(px + 14, ry + 10, 18, agentName(ai)[0], ai);
    s += text(px + 40, ry + 22, fit(agentName(ai), pw - 110, 12), { size: 12 });
    s += text(px + pw - 14, ry + 22, r.status === "completed" ? "3m" : L("运行中", "Running"), { size: 11, fill: r.status === "completed" ? C.faint : C.success, anchor: "end" });
  });
  return wrap(s);
};

fs.writeFileSync(path.join(outDir, "overview.svg"), workbench());
fs.writeFileSync(path.join(outDir, "kanban.svg"), kanban());
fs.writeFileSync(path.join(outDir, "issue-detail.svg"), issueDetail());
fs.writeFileSync(path.join(root, "assets", "icon.svg"), logoFull.replace('width="24" height="24"', 'width="256" height="256"'));
console.log("wrote", LOCALE, fs.readdirSync(outDir).join(", "), "+ icon.svg");
