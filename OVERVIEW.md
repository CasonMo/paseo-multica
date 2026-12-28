# Multica

Multica is a native admin console for Multica inside Paseo. It covers issues and kanban,
the workspace knowledge base, projects, team (agents, squads, runtimes, skills), chat,
automation, workflows, labels, inbox, execution logs and workspace settings. It works with the official Multica cloud
(`https://api.multica.ai`) and with any self-hosted Multica server.

## How it works

The interface runs inside Paseo and recreates the layout of the official Multica console:
an icon rail for sections, a contextual second sidebar, and a main content area. Every
Multica API request is made by the Paseo daemon; the interface talks to the daemon over
Paseo's plugin RPC, so the browser tab never holds credentials or calls Multica directly.
Colors follow the official Multica palette and adapt to Paseo's light and dark themes.
The UI language follows the Paseo app language (English or Simplified Chinese); a
plugin-level override in Settings → Language can pin either language on this device.

## Setup

Requires Paseo 0.17.0-beta.1 or later, on any operating system the Paseo daemon supports
(macOS, Linux, Windows). You need a Multica account or server and a personal access
token; the plugin does not create accounts. Installation commands are in the README.

1. Open **Multica** from the Paseo sidebar or the command center. The first run lands on
   Settings → Connections.
2. Add a server:
   - **Base URL** — `https://api.multica.ai` for the official cloud, or the API root of
     your self-hosted server.
   - **API key** — a personal access token created in Multica under Settings → API
     tokens, shaped like `mul_...`.
   - **Workspace** — optional; after a successful connection test the first workspace is
     selected automatically.
3. The **Test** button makes real requests to `/api/me` and `/api/workspaces` and reports
   the concrete failure reason if the connection does not work.

You can save several servers and switch between them at any time. Each connection keeps
its own key, workspace and internal-route preference.

## What you can do

- **Overview** — issue statistics, recently updated issues, project progress, a
  fixed-height inbox preview with unread count, online runtimes, agent status, and
  seven-day usage and stability (tokens, tasks, failure reasons, average duration).
- **Issues** — a workflow-driven kanban with per-column totals and a compact list view:
  columns follow the steps of the workspace's default workflow grouped by category bucket
  (closed/cancelled statuses last, workspace status order inside each bucket), with the
  statuses' names and colors including custom statuses; built-in statuses are localized,
  falling back to the
  six built-in columns when no workflow is available. Search and project filters.
  The detail view edits status, priority, assignee, project
  and labels through dropdowns, shows parent and child issues together, and carries a
  threaded comment section: replies, `@` agent mentions, resolve toggles, and per-comment
  activity groups. A comment that dispatches an agent shows a live "agent is responding"
  row with step text, a seconds timer, a run-log shortcut and a confirmed stop action;
  when the run finishes it becomes a comment with a link to its run log.
- **Knowledge base** — a folder/doc tree with search, create, rename, move and confirmed
  delete. Docs open as rendered Markdown; **Edit** switches to a Markdown source editor
  with a live preview (side by side on wide screens, tabs when narrow) and explicit save.
  Saves carry the loaded revision, and a 409 keeps the draft with a "load latest" action;
  drafts also survive leaving the page through local browser storage. **History** lists
  saved versions, previews their Markdown and restores one. **Comments** opens anchored
  discussions: on desktop/web, select text in the rendered doc to quote it; replies,
  resolve/reopen, deletion of your own comments and `@` agent mentions are supported.
  Agent runs started by a discussion show their status and a confirmed stop action.
  Mobile can read and reply to existing discussions but cannot create a text anchor
  because native text selection is not exposed to the plugin.
- **HTML previews** — fenced code blocks tagged `html` in issue descriptions, issue
  comments, doc comments, docs and version previews render on desktop/web as a card with
  **Preview** / **Source** tabs. Previews follow the Paseo light/dark theme, collapse over
  480px behind **Expand all** / **Collapse** (collapsed previews ignore pointer input and
  do not scroll; expanded previews use the measured height capped at 4,000px and scroll
  inside the frame beyond that). Content is parsed inertly through a detached template and
  reduced to a static subset (`style`, CSS variables, `input` / `label` CSS toggles, basic
  inline SVG and `data:` images) inside a sandboxed frame with a strict CSP; CSS escapes are
  decoded before scanning, and scripts, event handlers, navigation, forms and external
  requests are blocked. The source tab is plain text, mention links in HTML segments are
  rewritten for display, and oversized, unavailable or unmeasured (about one second)
  previews fall back to plain source. Native clients keep the normal Markdown code block.
- **Create with agent** — the New task dialog defaults to agent mode: pick an agent or
  squad, write a prompt, choose project / priority / due date, attach files on
  desktop/web, switch to manual, and keep creating. The agent creates the issue on the
  Multica server; the inbox reports when the work finishes.
- **Execution logs** — a right-panel summary (cost, tokens, agent work time), a run
  history modal with per-agent bars and a day-grouped table, and a searchable per-run
  step log with offsets, durations, commands and outputs.
- **Inbox** — category and read filters, search, archive, snooze and delete. Entering the
  inbox marks notifications read automatically; the unread count also appears on the
  Paseo sidebar entry. Clicking the badge opens the inbox; clicking the row returns to
  the last opened page.
- **Team** — agents, squads, runtimes and skills. Create agents with a model picked from
  the runtime's live model list, manage squad members and leaders, bind skills, inspect
  runtime activity and per-agent usage, and review agent tasks, environment variables,
  MCP servers and labels.
- **Chat** — start conversations per agent, send messages, and follow execution steps
  and suggested follow-ups inside the thread.
- **Automation, workflows, labels, projects** — full create and edit surfaces with
  dropdown option fields, cron triggers, status handoff rules, colors and progress.
- **Settings** — connections, workspace switching, members and invitations, profile,
  access tokens (shown once), notification preferences, an internal-route toggle, and an
  embedded API explorer with 530 public routes (574 with internal routes enabled) that
  sends real requests and shows status, duration and response JSON.
- **Loading behavior** — paginated lists fetch 20–50 items first and prefetch the next
  page near the bottom, with a load-more button and a loaded/total footer. Endpoints
  without upstream pagination (inbox, chat) load in a single request and say so.
- **Workspace board panel** — the plugin contributes a **Multica** workspace panel
  (`multica-board`) to Paseo. Each Paseo workspace shows the Multica project matched to
  its project name (or a manually chosen project / "All workspace issues"); the choice is
  persisted per workspace panel tab. The panel embeds the board, opens issue details in a
  native popup modal (configurable), and polls issues (4 s), open issue detail (4 s),
  parent/children (8 s), projects (5 s), statuses and default workflow (10 s) and comment
  counts (4 s, daemon cache 5 s, shared in-flight fetches, retry backoff and a global cap
  of four outbound comment-count requests) so changes made through MCP, the CLI or another
  client appear automatically. Board columns follow the default workflow steps ordered by
  category bucket (closed/cancelled last, workspace status order inside a bucket); statuses
  missing from the workflow are appended so no issue disappears. If an explicit project
  choice is missing or ambiguous (or two projects match automatically), the panel blocks
  the board and asks for a choice instead of showing all issues. Every API call from a
  panel is bound to the server/workspace shown on screen at request time; when the
  connection poll picks up a switch, the panel reloads for the new workspace.
- **Display preferences** — daemon-side toggles in Settings → Display: hide unassigned placeholders
  (an assigned issue can still be unassigned from the detail selector), hide project names
  on cards, hide the toolbar **New** button, open issue detail in a popup, show priority as
  colored dots, render MCP-authored comments (`actor_source: "mcp"`) with the author name
  replaced by a red **Agent** label, hide the avatar on MCP comments, UI density
  (`default`, `compact`, `dense`), and the issue card title line limit (`titleLines`,
  default `2`; `0` = unlimited, up to 20). All toggles default to off and density to `default`, so
  the out-of-the-box behavior matches the base plugin. Colors follow the host Paseo theme.
- **Co-creation banner** — the overview page shows a one-line banner inviting GitHub
  issues and pull requests. The links open github.com in the system browser only when
  clicked. Dismissing it persists `coCreateDismissed` in the daemon-side
  `connections.json`, so it stays hidden across restarts.
- **Soft keyboard on touch devices** — the chat, issue detail, doc editor and settings surfaces
  measure the real keyboard height (iOS keyboard events natively, `visualViewport` on
  touch web) and reserve that much space below the panel, so the composer and the row
  beneath it are not covered. Transcripts that were pinned to the bottom stay pinned as
  the viewport shrinks. This is layout only: no new permissions, storage or network
  access, and desktop rendering is unchanged.

## Where your data goes

- The only Multica API destination is the Multica base URL you configure. There is no
  telemetry, no hidden network call, no dynamic code execution, and nothing is downloaded
  or installed while the plugin runs. The co-creation banner's issue / PR buttons open
  GitHub in the system browser on click; the plugin itself sends no data there. Member and
  agent avatars returned by Multica may be remote URLs; the client renders them as images
  when the server supplies an avatar URL (the same behavior as the base plugin).
- The API key is stored only on the daemon host, in `~/.paseo/multica/connections.json`
  with file mode `0600`. It is never sent to the interface; settings show a masked form
  such as `mul_…abcd`. The daemon attaches it as an `Authorization: Bearer` header on
  requests to the selected server only. Changing a connection's server URL requires
  entering the new server's API key: both the connection test and the save handler
  reject a destination change without a new key, so a previous key is never sent to or
  retained for a different destination.
- Issue content, doc Markdown, doc comments, chat messages and agent instructions you write are sent to the
  configured Multica server, which dispatches them to its own agent runtimes. This plugin
  sends nothing to any other third party.
- HTML previews render locally in a sandboxed `srcdoc` iframe with a strict CSP; the
  plugin sends no preview content anywhere. Only a built-in nonce-authorized height script
  runs inside the frame, and the parent accepts its clamped height message only when the
  message source is the preview frame.
- Issue-insight polling clips each comment's content to 20,000 characters and all comments
  together to about 500,000 characters before crossing RPC (previously up to 20,000,000
  characters per poll). 20,000 characters keeps 11k–13k-character confirmation cards
  complete. This per-comment cap is tighter than the client's `HTML_PREVIEW_MAX_SOURCE`
  (200,000): HTML blocks inside comments must fit within the 20,000-character comment clip,
  while issue descriptions and docs rely on the 200,000-character preview limit.
- Comment-count polling requests each issue's comments with `limit=2000&summary=true` and
  accepts an array, `{ total }` or `{ comments }`; it caches counts in daemon memory for
  5 s keyed by server + workspace + issue, deduplicates in-flight fetches, backs off 15 s
  after failures and caps global outbound count requests at four. Transient failures are
  never cached as zero. Opening an issue marks seen using the same server count as the
  card so long threads clear the new-comment delta.
- The issue insight poll distinguishes a failed sub-request from an empty result: failed
  parts keep the previously loaded data instead of overwriting it with empty arrays.
- Files selected in the create dialog are read only by the desktop/web client, sent to
  the Paseo daemon as base64, and uploaded to the configured Multica server's
  `/api/upload-file`; the plugin sends them nowhere else and does not log their contents.
- `/api/internal` and `/api/daemon` routes stay hidden until you explicitly enable them
  in settings. Requests sent from the API explorer are real and carry your token's
  permissions.
- Listing screenshots are rendered from synthetic seed data and contain no real
  workspace content.

## Limitations

- A Multica server and a personal access token are required; without them the plugin
  shows the connection setup and nothing else.
- Inbox and chat lists cannot paginate because the upstream endpoints ignore pagination
  parameters; they load in one request.
- The plugin manages one workspace per connection at a time; switching workspaces or
  servers is done in settings.
- Attachments in the create dialog are available on desktop/web only; the native
  iOS/Android client hides the picker because the plugin SDK has no native document
  picker.
- Knowledge-base editing is single-writer: the plugin uses the official solo mode and
  revision-conflict detection instead of Multica's realtime collaboration service, so it
  never exposes a collaboration ticket to the interface. Drag-and-drop reordering and the
  sort-settings panel are not included; docs are ordered by the server and organized with
  **Move to…**.
- HTML previews are desktop/web only (native clients show the Markdown code fence) and
  cover a static subset: scripts, event handlers, links, form submission, navigation and
  external resources are removed; CSS escapes are decoded before filtering and the strict
  CSP remains as a fallback. Previews over 200,000 characters, environments without a DOM
  or secure random source, and frames that do not report a height within about one second
  show plain source instead. Collapsed previews are fixed at 480px and not scrollable;
  expanded previews cap at 4,000px and scroll inside the frame. Markdown segments around
  an HTML card render independently, so reference-style link definitions and ordered-list
  numbering do not continue across a card.
- The knowledge base needs a Multica server whose API includes the docs routes; an older
  self-hosted build shows a load error in that section while the rest of the plugin keeps
  working.
