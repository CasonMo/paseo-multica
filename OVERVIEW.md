# Multica engineering workbench

This plugin turns Paseo into a **Multica engineering workbench**. It surfaces the work
that needs a human first: agent questions and actionable notifications to answer, runs in
flight, failures to investigate and unfinished issues to follow up on. It retains the Multica issue,
project, docs, chat, team, automation, analytics and settings capabilities.

Requires Paseo 0.16.2 or later on desktop, web, iOS or Android. Both English and
Simplified Chinese are available. The baseline is Multica `v0.19.1`. The plugin works with the official
`https://api.multica.ai` service and self-hosted servers, including older servers that
lack newer endpoints. Unsupported operations degrade or explain the limitation.

## Layout and interaction

- **Desktop / wide screens** have a navigation sidebar, a work list and an adjacent issue
  detail pane. The detail pane can expand to full width; navigation can collapse.
  Issue detail keeps discussion in the main pane and a collapsible details panel with
  attributes and execution logs beside it when the pane is wide enough; narrow panes open
  the same panel as a drawer.
  The middle layout keeps work list + detail and collapses navigation to an icon rail
  that expands as a labelled overlay from its toggle; icons carry hover hints.
  Narrow screens use one page at a time and a
  bottom action bar. The sidebar is not forced open when there is no workspace.
- **Workbench** has four counters and a virtualized list with tinted section headings and counts:
  - **Decisions** counts open issues, not notifications. An unanswered agent
    question takes priority, then the latest actionable request (including mentions,
    review requests, sub-issue and blocker completion). Closed status categories,
    settled requests, handoff updates, snoozes and other recipients are excluded.
    Assignment-related notices check the current member assignee; older servers
    without assignee fields fall back to the recipient on an open issue.
  - **In flight** uses real `/api/agent-task-snapshot` rows for queued, dispatched, running,
    starting and waiting for a local directory. Retry information is separate.
  - **Failed** reconciles unresolved action-required failure notices with visible runs
    before applying the personal filter. A missing snapshot is not evidence of recovery.
    A later matching success resolves the failure; cancelled or restricted rows are excluded.
  - **Follow up** reads paginated issue summaries from `GET /api/issues`, not individual
    issue bodies. It lists each open, unarchived issue once, newest update first, excluding
    personal decisions, active runs and unresolved failures. A successful run does not
    close an issue. A recovered issue still open is marked here instead of listed twice.
    **My work** includes issues assigned to you or your agents; **Workspace** includes
    other assignees and unassigned issues, using workspace members for display names.
    If the inbox or run snapshot fails, the count is unavailable rather than guessed.
  - **My work** limits rows to the viewer's assignments/initiated tasks and owned agents;
    **Workspace** widens to what the viewer may see. Ordinary unread messages do not
    become decisions. The home screen caps follow-up loading at two pages (200 open
    summaries) and shows a notice when truncated; the issue page has the rest.
  - After a decision is handled, the detail pane stays on that issue with **Next item /
    Close details** instead of jumping to another issue. Failed rows show the failure
    reason inline. List rows support Tab and ↑↓ / J/K selection; `/` focuses search.
- **State retention** — list search/filter/scroll and unsent drafts survive opening a
  detail, returning or navigating to another page. The last page is stored per connection/scope and only resumed
  after that scope is active. A scope change resets old detail and in-flight UI state.
- **Accessibility and interaction** — page titles share one 20px hierarchy; compact
  controls keep 44pt targets; web/desktop controls show an accent focus ring, 150ms
  hover transitions and honor `prefers-reduced-motion`. Status colors are adjusted to at
  least 4.5:1 contrast on canvas, card and fill before use as text or icons. Selected
  states for scope, filters, rows and answer options are exposed to assistive technology.
  Create/edit forms prefer dropdowns for dates, timezones, times, cron schedules, models,
  owners, status, priority and colors; custom inputs appear only for custom dates, cron
  expressions or colors. Names, descriptions and prompts remain free text.
  The sidebar **New** menu opens task, project, document or agent creation from any screen.
  If realtime updates disconnect, a banner states that polling continues and offers refresh.
- **Inbox** never marks items read on entry; every read, archive, snooze, delete or
  bulk operation is an explicit action with confirmation where destructive. The inbox,
  archived and snoozed lists render a small window of rows, even when a whole mailbox
  arrives at once. Search runs over all returned entries. Analytics previews at most
  20 notifications and links to the full list.
- **Issue views** — list, board, table, timeline/Gantt and swimlane are views over the
  same filtering/sorting model. The table endpoint is preferred; older servers fall back
  to list queries and client-side filtering. Saved views are validated and conflicts
  preserve the user's changes. Open an issue to edit it individually.
- **Board and swimlane cards** show colored labels under the title and a person
  icon beside the name in the Assignee custom field. Set the title
  limit in Group and sort (2 by default; 3, 4, 6, 10, or Unlimited). On a desktop
  status board, editors can drag to another known status and confirm. The plugin
  sends only `{status}` to `PUT /api/issues/{id}`, never the assignee. The details
  status picker remains available without dragging. Normal Multica workflow rules apply.
- **Comment counts** prefer issue totals. For missing counts the daemon reads
  `GET /api/issues/{id}/comments?roots_only=true&summary=true` for loaded cards
  in batches of up to four, including replies. Only numbers return to cards. The
  same scoped lookup handles truncated detail lists. Failed or incomplete results
  are not treated as zero. The last total viewed in detail and title preference
  stay local to the connection, user and workspace (up to 1,000 issue baselines).
  The first visit establishes a baseline; deletions can offset new comments. No
  read receipt is sent for this counter.
- **Comment origin** uses the server's `actor_source` for MCP, CLI or API badges,
  preserving the author. Missing metadata is not evidence of human authorship.
  Chat stays in Multica; no issue or comment is forwarded to Paseo agents.

## Setup and connections

1. Open Settings → Connections. Enter a name, API base URL and personal access token
   created in the Multica site. Tokens are never created or shown in full by this plugin;
   existing token metadata can be listed and revoked.
2. **Test connection** validates `/api/me`, `/api/workspaces` and the current user and
   workspace shapes. A workspace is chosen only after both succeed. A failed test never
   commits a workspace.
3. **Save/activate/remove** connections. A destination URL change without a new token is
   rejected so credentials are never forwarded to a different host. Activating or
   removing a connection invalidates scoped account state and prevents an older request
   from overriding the new selection. Credentials are masked to a short prefix.
4. Internal routes are off by default per connection. An older global opt-in carries
   over only to the previously active connection. Changing the host or credential
   clears this opt-in and the previous workspace. Identity and workspace discovery
   never send the previous workspace header; saved selections are checked for membership.
   The cloud/home site links and self-hosted web hints are clickable only on demand.

Settings → Fields manages workspace statuses, custom properties and quick actions with
role and plan limits and explicit save/delete confirmation. Settings → Workspace manages
members, roles (admin/member changes) and invitations where permitted. Account contains
profile, token listing/revocation, and per-workspace notification preferences (notification
groups and auto-archive actions are saved only after an explicit confirmation). App
integrations lists connected apps, pending approval requests and call activity; decisions
require confirmation.

## Capabilities

### Issues and execution

- Create manually or with an agent/squad prompt, project, priority, dates and labels;
  desktop/web can attach files. Binary/text uploads are validated before sending.
- Edit issue fields, labels, custom properties, parent/child and related issues, blockers,
  linked pull requests, quick actions, pinned comments and comment resolution.
- Threaded comments and quote replies, `@` agent mentions, HTML/Markdown rendering with
  Multica issue links (mention URIs and issue URLs) opening in the plugin while other links stay external,
  attachment previews and explicit delete/destructive confirmations. The main composer
  stays below the scrolling discussion and moves above the keyboard; thread replies stay
  inline. Top/bottom jump controls sit above the composer instead of covering list actions.
  Dismissing a question focuses Cancel, announces the consequence and supports Escape.
- Agent answer cards support single/multiple choices, an optional free-form answer and
  note, draft retention, conflict refresh and clear closed/dismissed states.
- Execution: start/retry, stop, reassign, supplement instructions and retry failed
  supplements, live task steps, full run log view, history timeline, cost and token usage.
- Server responses for issue insights and task logs are bounded (comments 20,000 chars
  each and 500,000 total; last 300 log messages with output fields clipped). Large
  attachments and exports are bounded or rejected with an explicit error, never silently
  truncated.

### Projects, docs, chat

- Project detail: progress, resources, activity, members, subscriptions, project chat,
  workflow linking and inspection/checkin configuration and execution.
- Docs: tree, folders, search, create, rename, move/reorder, visibility, delete, Markdown
  editor with preview, explicit save/revision check, draft recovery, version history and
  restore, conflict comparison and explicit merge. Comments support anchors, replies,
  resolve/reopen, and conversion of selected content into issues.
- **Local drafts:** More → Recover older draft asks you to confirm the device, account
  and workspace before reading a legacy draft. Preview and claim are local only. The
  original stays intact until a successful save matches it. Only changed, unmasked
  fields are submitted; renaming does not resubmit the body.
- **Share and collaborate:** after confirmation, the daemon checks this document via
  `POST /api/docs/{id}/collab-ticket` without requesting Yjs state. It discards any
  short-lived ticket and returns only the capability status; the API explorer cannot
  invoke this endpoint. On enabled servers, **Pull shared revision** requests a
  best-effort flush (`GET /api/docs/{id}?flush=true`) and reads the latest version.
  This can persist live edits on Multica, but does not upload the local draft. The
  same read is used for conflict comparison. Disabled, unsupported, restricted and
  oversized documents keep solo editing. Character-level Yjs/Hocuspocus co-editing
  requires the Multica app, opened only from an explicit, validated web link.
- Chat: sessions, search, pins/archive, queued messages, scheduled wake-ups, follow-ups,
  execution steps and stop controls where the server allows.

### Team, automation, insights, CLI

- Agents: create, copy, archive/restore, models and runtime binding, permissions and
  invocation audience, skills, labels, per-agent MCP server enable/disable/removal, and
  workspace MCP entries through the whitelisted API where exposed. Environment variable
  editing uses the dedicated audited endpoint: this plugin returns key names and a
  conflict revision, never values. Unchanged keys use the upstream keep-existing marker
  rather than replaying earlier values. This daemon serializes saves and rejects stale
  revisions. The upstream full-map PUT cannot atomically prevent simultaneous changes
  to the same key or additions/deletions by another client; avoid overlapping edits.
- Squads, runtimes (including activity/status and environment actions), skills with
  sources, files and version restore, project/agent/squad usage and failure analysis.
- Automations, triggers, delivery records and replay (when upstream supports them),
  workflows with status steps, wake-ups and task environments.
- **Optional local CLI:** disabled until the user selects it. It runs only on the Paseo
  daemon host using fixed commands: version, default profile/server/account verification,
  daemon status, disk usage, log line/warning/error counts, start, stop, restart and
  autostart enable/disable. It requires a verified `daemon.manage` host permission and
  a matching default profile and workspace; otherwise it refuses rather than guessing.
  It never exposes raw logs, arbitrary command execution, other profiles or supervised
  processes, and never installs, upgrades or auto-updates software.
- **Insights:** per-agent, per-squad and project usage/cost/runtime/failure breakdowns,
  daily tokens/tasks/failure reasons, and explicit project filtering.
- **API explorer:** shows whitelisted public routes and, only after a local opt-in,
  internal daemon routes. Sensitive/credential endpoints (including token creation,
  environment values, webhook handling/rotation, auth and cloud-runtime exec) are hidden
  or blocked. GETs run directly; writes require confirmation. Responses are sanitized and
  old-server unsupported routes report useful errors.

## Realtime and caching

- The Paseo daemon opens `/ws?workspace_id=<id>&task_messages=subscribed` (HTTPS→WSS,
  HTTP→WS) for the selected server. It authenticates with the stored key daemon-side;
  the key never enters the client. A connection is reused within a workspace/user scope.
- Task subscriptions are added only while a task log/watch surface is mounted and
  removed when released. Validation rejects malformed frames or events from another
  workspace/user. Heartbeats detect dead sockets; reconnect uses exponential backoff
  (up to 30 seconds with jitter), re-subscribes and signals invalidation so HTTP cache
  re-fetches missed data.
- HTTP remains the source of truth. Event-driven invalidation is resource-scoped.
  Polling continues as a fallback when WebSocket is unavailable or the server lacks it.
  Coalesced refresh queues prevent a continuous stream of invalidations from starving a
  query or dropping loaded pages. Stale responses are ignored by request identity.
- Cache and draft keys include the connection, user, workspace and, where relevant,
  connection version. Switching account, workspace or server clears/ignores old scope
  state and re-validates the server-issued identity before forwarding scope-specific RPC.
- Query pagination handles offset lists, cursor lists, single-page endpoints, and
  table compatibility fallback; a resource is never reloaded merely because a sibling
  section mounted.

## Where your data goes

- **Multica server:** the configured API base URL is the only destination for issue,
  doc, chat, project, team and analytics content, over HTTPS/HTTP from the daemon.
  WebSocket frames go to the same server's `/ws` endpoint. Multica dispatches work
  to its runtimes, which may send prompts and tool results to their configured
  model providers. The plugin does not contact those providers directly.
- **Skill sources (indirect):** on Search the daemon sends the query to Multica
  (`/api/skills/search`), which may forward it to ClawHub. Confirming Import sends
  the source URL, conflict policy and visibility to Multica (`/api/skills/import`).
  Confirming Re-sync sends the skill ID (`/api/skills/{id}/refresh`). Multica can
  resolve and fetch the selected or stored source from GitHub, skills.sh or ClawHub.
  The plugin does not contact those services directly or send them the Multica token.
- **Daemon store:** `~/.paseo/multica/connections.json` (or under `$PASEO_HOME`) stores
  server URLs, workspace choice, tokens and local preferences with mode `0600`. Writes
  use a unique temporary file and atomic rename inside a serialized queue. Malformed or
  unreadable files are not overwritten: the operation fails with a clear store error and
  leaves the original file intact. Removing all connections is respected.
  On first run with no store file, the daemon seeds one connection from
  `MULTICA_API_TOKEN` and optional `MULTICA_BASE_URL`, `MULTICA_WORKSPACE_ID` and
  `MULTICA_WORKSPACE_SLUG`; once state is saved, the token is stored in that `0600` file.
  An invalid `MULTICA_BASE_URL` fails closed instead of sending the token to the official cloud.
- **Local browser/device:** drafts (issue reply, answer, supplement, doc Markdown, issue
  creation actor and UI navigation/language preferences) are stored locally under
  scope-qualified keys. Drafts above 100,000 characters or when storage is unavailable
  are not persisted. They are not included in RPC unless the user submits them. Native
  clients without local storage retain drafts only for the current process.
- **Uploads:** files chosen in desktop/web create/comment/doc surfaces are read locally,
  passed as base64 to the daemon, and sent only to the configured server's
  `/api/upload-file`. Attachments above 10 MB or malformed payloads are rejected before
  the network call.
- **HTML previews:** sanitized HTML is rendered inside a script-disabled sandbox on
  the user's device; content is not uploaded. The host measures its layout, and a
  scrollable preview remains available if measurement is unavailable. External
  requests, navigation and form submission are blocked. Fenced Markdown
  (`md`/`markdown`) uses the same host formatting as surrounding prose.
- **External links:** buttons to the Multica website/GitHub/self-hosted app open in the
  system browser only after a click. Issue links inside task Markdown navigate inside the
  plugin instead; identifier links use a read-only issue lookup on the configured server.
  The plugin sends no telemetry. The GitHub banner only opens links on click.
- **Optional host CLI:** on explicit opt-in, invokes the locally installed `multica`
  binary on the daemon host with fixed arguments. It receives no browser content and
  returns only validated summaries (version, status, sizes, log counts). The plugin does
  not install or update the CLI.

## Permissions and security

- Paseo installs plugins as trusted, unsandboxed code. This plugin does not change that
  model; use normal plugin review and pinning controls before installing.
- Client code has no access to daemon stores or filesystem/child processes. It uses only
  RPC subscriptions and public Paseo SDK/client APIs; Zod validates RPC and event payloads.
- Every RPC request is bound to the server/user/workspace/connection-version where
  relevant. API writes and uploads require all four. Bootstrap, connection management,
  the inbox badge and legacy reads do not require an existing session. After restart,
  the daemon revalidates identity and membership before forwarding a scoped request;
  it never replays a failed write.
- HTTP rejects non-HTTP(S) URLs, credentials in URLs, redirects, invalid paths, traversal
  encodings and routes outside the allowlist. Fetch timeouts abort requests and rate
  limits/permission errors surface without leaking request bodies or tokens.
- Sensitive responses are filtered recursively (tokens, cookies, authorization, API keys,
  password/secret fields, custom env maps, webhook paths/URLs, headers, credentials).
  Environment reads go through a dedicated key-only path, and pagination cursors and
  upstream codes are checked before being returned to the UI. The daemon masks inline
  credentials in execution output before both the log RPC and API explorer. Masked
  document fields are marked read-only. Regular and pinned discussion bodies share the
  same limits per response (20,000 characters each, 500,000 total). Squad export only
  accepts a ZIP signature and up to 10 MiB, not JSON-wrapped downloads. The generic API explorer
  blocks credential-producing routes; webhook rotation is intentionally managed on the
  official site because displaying a new signing secret to the browser is not permitted.
  Issue reactions have no dedicated native control; use the official app if needed.
- Only write actions clicked by a user (and confirmed for destructive/API-write/CLI state
  actions) call mutating endpoints. The plugin does not introduce hidden writes.

## Limitations and compatibility

- A server and personal access token are required for workspace data. Without them the
  workbench shows connection setup. Connection/store errors are reported without
  overwriting configuration.
- Official `v0.19.1` is the verified API reference. Self-hosted servers may lag and
  return 404/405/501; affected sections show unsupported or fallback states. Routes and
  capability flags are not proof that every upstream feature has a native screen — see
  `CAPABILITIES.md` for exact coverage and where the API explorer/website is the entry.
- The CLI control panel requires a Paseo host that supplies a verifiable account/origin
  and `daemon.manage` permission (newer than the baseline 0.22.4 host tested here).
  On older hosts those actions intentionally return a permission error; no bypass exists.
- Native iOS/Android cannot show a document/file picker because the SDK does not expose
  one; uploads are desktop/web only. HTML needs the web DOM and falls back to source
  on native clients or for content exceeding the preview limits. Markdown renders on
  both web and native clients.
- Docs collaboration is single-writer with explicit conflict protection, not live
  character collaboration. Inbox and chat endpoints may not support upstream pagination;
  they load in one request where the server ignores pagination parameters.
- Official cloud billing, two-factor/passkey management, account deletion, channel
  bindings, cloud runtime node exec, storage cleanup, MCP call logs, team apps and
  credential setup/rotation are not given native write screens for security/risk reasons;
  use the official Multica site. The API explorer can inspect safe reads where routed.
- Previews in demonstration builds are synthetic data in a local harness, not a real
  production Multica account or device verification. Real host CLI permissions, self-hosted
  version differences and live WebSocket reconnect behavior still require integration
  testing on target deployments.
