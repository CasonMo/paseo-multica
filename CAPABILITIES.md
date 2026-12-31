# Multica capability matrix

Reference: official Multica **v0.19.1** (checked 2026-12-31) and this plugin's
`shared/routes.ts`. “Native” means a dedicated permission-aware UI flow backed by the
official HTTP API. “Partial” states a real limitation. “Web only” features are not
silently faked in the API explorer: use the official Multica site. Endpoint count does
not imply native UI coverage.

## Core engineering flow

| Capability | Status | Plugin entry / API | Compatibility and limits |
| --- | --- | --- | --- |
| Workbench decisions | Native | Home → Decisions; `GET /api/inbox`, comments and answer/dismiss endpoints | One row per open issue, pending question first; checks status categories, recipient, current assignment and settlement |
| Live, failed and recovered runs | Native | Home → Active / Failed / Recovered; `GET /api/agent-task-snapshot`; cancel/rerun/reassign | Reconciles actionable failure notices and run snapshots before filtering by owner; retry does not replace runtime state |
| Follow up | Native | Home → Follow up; paged `GET /api/issues`, inbox, run snapshot and workspace members | Open, unarchived issues without a personal decision, active run or unresolved failure; unique by issue; virtualized, searchable and sorted by last update |
| Unified create entry | Native | Sidebar → New; issue, project, document and agent forms | Task creation supports manual or agent/squad creation, assignee and attachments |
| My work vs whole workspace | Native | Home and Issues scope switcher | Mine covers assignments, owned agents and initiated work |
| Inbox read/archive/snooze/delete and bulk operations | Native | Sidebar → Inbox; `/api/inbox/*` | Virtualized inbox, archive and snoozed tabs; full-response search; never marks all read on entry; destructive actions confirmed |
| Issue creation, manual or with agent/squad | Native | Issues → New; `POST /api/issues`, `/api/issues/quick-create` | Optional attachments on desktop/web |
| Issue views: list/board/table/timeline/swimlane | Native with fallback | Issues; `POST /api/issues/table/rows`, fallback `GET /api/issues` | Old servers without table rows filter loaded pages client-side |
| Board and swimlane cards | Native | Colored labels, adjustable title lines, comment totals and net increases; `GET /api/issues/{id}/comments` | Local baseline, not exact unread. Desktop status boards allow confirmed status-only drag via `PUT /api/issues/{id}` |
| Issue comment origin | Native | MCP, CLI or API badge next to author in discussions and pins | Requires server-stamped `actor_source`; no forwarding to Paseo agents |
| Filters, grouping, sorting, saved/shared views | Native with fallback | Issues → Filters / Display / Saved views; `/api/issue-views` | Advanced filters may fall back; conflicts preserve the draft |
| Custom statuses, properties, quick actions | Native | Settings → Issue settings; issue detail custom properties; `/api/issue-statuses`, `/api/properties`, `/api/issues/{id}/properties/{propertyId}`, `/api/quick-actions` | Role and active-count limits; typed property values set/cleared on issues; type immutable, archive/restore supported |
| Issue editing, assignment, parent/child, blockers, related issues, PR links | Native | Issue detail → Attributes / Relations | Depends on compatible server fields |
| Threaded comments, quotes, mentions, resolve, pin, attachments, Markdown and HTML preview | Native | Issue detail main pane; `/api/comments/*`, attachments | Bottom-docked composer; thread replies stay inline. Issue links in Markdown navigate inside the plugin; other links open externally. Script-free HTML preview on desktop/web, source on native. Reactions use the official app |
| Agent question cards | Native | Workbench detail or issue discussion; `question-answer`, `question-dismiss` | Single/multiple choices, other answer, notes, draft and 409 refresh |
| Run stop, retry, reassign, supplement, live steps, logs, cost/tokens | Native with bounds | Issue detail details panel → Execution log; `/api/tasks/*`, task-runs, usage | Latest 300 log messages with clipped tool fields; comments bounded |
| Optional local CLI controls | Partial | Settings → Local runtime; `multica.local_runtime` | Fixed commands only, off by default, verified host `daemon.manage` plus matching profile; no arbitrary shell, raw logs or software install/upgrade |

## Projects, docs and chat

| Capability | Status | Plugin entry / API | Compatibility and limits |
| --- | --- | --- | --- |
| Project list/create/edit, issues, progress, resources, activity, members | Native | Projects → detail; `/api/projects/*` | Permission-aware; deletion confirmed |
| Project subscriptions and workflow link | Native | Project header / detail; `/api/projects/{id}/subscription`, workflow display | Depends on server response fields |
| Project chat, check-in/inspection configuration and execution | Native | Projects → chat tab; `/api/projects/{id}/chat/*`, `/checkin*` | Polls when not live |
| Doc tree/folders, search, rename, move/reorder, visibility, delete | Native | Knowledge base; `/api/docs/*`, `/api/doc-folders/*` | Ordering compatibility checked; delete confirmed |
| Markdown editor/preview, revision save, draft recovery, history/restore, conflict merge | Native | Doc detail; `PATCH /api/docs/{id}`, `/versions*` | Changed fields only, masked fields locked; 409 preserves draft; manual legacy draft recovery |
| Doc comments, anchors, replies, resolve, selection-to-issue, agent mentions | Native | Doc detail → Comments | Native mobile cannot create a text anchor (SDK text-selection limit) |
| Collaboration service | Native check and revision pull | Share → Check collaboration service → Pull shared revision | Confirmed daemon-only ticket check, flush and revision merge; offline tests cover enabled, disabled, denied, unavailable and oversized |
| Character-level collaboration | Web hand-off only | Share → Open in Multica when available | No native Yjs/Hocuspocus editor; no collab ticket reaches the client |
| Chat sessions, send, search, pin/archive, queue, scheduled wake-up, quick actions | Native | Chat; `/api/chat/*` | Pagination follows upstream behavior |
| Chat execution steps and stop control | Native with bounds | Chat / Issue execution; task log and cancel | Latest 300 log messages, clipped fields |

## Team, automation, knowledge and insights

| Capability | Status | Plugin entry / API | Compatibility and limits |
| --- | --- | --- | --- |
| Agent create/copy/archive/restore, runtime, model, access, skills, labels | Native | Team → Agents; `/api/agents/*`, `/api/runtimes/*` | Server enforces permissions and model support |
| Agent environment variables | Native, key-only by design | Agent detail → Environment; `GET/PUT /api/agents/{id}/env` via daemon | Client sees names and revision, never values; preserves unedited values; rejects stale reads; no atomic cross-client full-map update; audited upstream read |
| Workspace-level MCP servers | API only | API debugging → `/api/workspaces/{id}/mcp-servers*` | No dedicated native write form; secret fields redacted |
| Per-agent MCP enable/disable/remove | Native | Agent detail → MCP; `/api/agents/{id}/mcp-servers/*` | Adding a server entry is not a native form |
| Squads, members, export and briefs | Native | Team → Squads; `/api/squads/*` | Binary ZIP only, limited to 10 MiB and header-checked |
| Runtimes status, visibility, models, activity; task environments | Native | Team → Runtimes; issue environments; `/api/runtimes/*`, `/api/issues/{id}/environments*` | State changes confirmed; server permissions required |
| Skills, search, import, files, versions, restore | Native | Team → Skills; `/api/skills/*` | Multica may query ClawHub or fetch GitHub, skills.sh and ClawHub sources; file edits require base revision and confirmation |
| Automations/triggers (schedule/webhook/API), deliveries and replay | Native, credential-safe | Automation; `/api/autopilots/*` | Webhook token rotation is deliberately excluded from UI and API explorer; manage on official site |
| Workflows, status sets, steps, issue operations | Native | Workflows; `/api/issue-workflows/*` | Replace-steps and deletion confirmed |
| Wake-ups and scheduling | Native | Workflows → Issue operations; `/api/issues/{id}/wakeups*` | Compatible server required |
| Agent/squad/project usage, cost, runtime, failures and daily charts | Native | Analytics → Usage card; `/api/dashboard/*` | Project filter uses accessible projects; failed metrics show errors |
| Labels and workspace-wide label management | Native | Navigation → Labels; `/api/labels/*` | Role checks server-side |

## Platform and settings

| Capability | Status | Plugin entry / API | Compatibility and limits |
| --- | --- | --- | --- |
| Multiple servers, connection test, workspace switch, internal-route toggle | Native | Settings → Connections; `connections.*`, `workbench.*` | Verified workspace; scoped writes and uploads; per-connection internal opt-in; corrupt store preserved |
| Profile, members, invitations, role changes | Native, partial | Settings → Account / Workspace | No ownership-transfer or workspace-creation screen; use official site/API |
| Token listing and revocation | Native read/revoke | Settings → Account; `GET /api/tokens`, `DELETE /api/tokens/{id}` | Creation stays on official site; full token never rendered |
| Notification preferences and auto-archive actions | Native | Settings → Account; `PATCH /api/notification-preferences` | Explicit confirmation, only changed fields sent |
| App integrations, approvals and call activity | Native, partial | Settings → App integrations; `/api/apps`, `/api/app-requests` | Provider onboarding stays on official site |
| API explorer and capability flags | Native, restricted | Settings → API debugging | Whitelisted routes, writes confirmed, secret-producing routes hidden or blocked |
| Realtime invalidation, scoped cache and polling fallback | Native | Daemon `/ws` subscription; resource-level HTTP cache | Polling when WebSocket unavailable; upstream errors surfaced |
| Cloud billing, 2FA/passkeys/recovery, account deletion | Web only | Official Multica site | Risk-sensitive operations remain upstream |
| Channel bindings, GitHub/VCS, Composio management surfaces | Web only | Official Multica site / OAuth callback | OAuth callbacks belong upstream |
| Cloud runtime lifecycle/exec/health | Web only | Official Multica site | Node exec route blocked in explorer |
| Storage usage/cleanup, MCP call logs, team apps, plugin surfaces/config, CLI login codes | Not native | Official site; safe reads may appear in API explorer | Not represented as native feature coverage |
| Co-creation banner | Native, link-only | Overview banner | Opens GitHub only on click |

## Verification status

- Offline Node suites cover cache coalescing, navigation/scope resets, HTTP safety,
  WebSocket protocol, CLI permission checks, RPC isolation/errors/uploads, config store
  preservation, issue views/detail/field models, projects, docs, notifications and
  workbench classification. Required checks: `npm run typecheck`, `npm run lint`,
  `npm test`.
- Browser acceptance used a **synthetic demo server and local harness** in Chinese and
  English, light/dark, desktop/tablet/mobile widths: answering questions, switching five
  issue views, doc draft recovery, settings tabs and navigation. Follow-up checks covered
  invalid project ownership and recovery, pin/role/internal-route confirmation, retaining
  a cancelled supplement, legacy draft confirmation and a simulated collaboration pull.
- **Not verified live:** production Multica/PAT, official realtime collaboration, host
  CLI permission flow on Paseo ≥0.23.2 (tested host 0.22.4 lacks account/origin and is
  intentionally rejected), older self-hosted matrix or physical mobile devices.
