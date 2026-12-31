# Multica Workbench for Paseo

A Paseo-native Multica engineering workbench: start with what needs a human decision,
follow live agent runs, retry failures, find unfinished issues, then drill into projects, knowledge and
team operations. It talks to the Multica HTTP API and WebSocket service through the Paseo
daemon; the official cloud (`https://api.multica.ai`), self-hosted servers and — only
when explicitly enabled on the host — a constrained local CLI control panel are supported.

## Features

- **Workbench** — three-pane desktop layout, a single-column mobile flow and a compact
  middle layout. **Decisions** groups personal requests by open issue, prioritizing
  unanswered agent questions over follow-ups like mentions or sub-issue completions.
  Closed issues, superseded assignments and plain unread messages do not count. **In flight** preserves the actual queue, startup,
  runtime or environment state on retries. **Failed** reconciles unresolved failure
  notifications with visible run snapshots before applying the personal filter.
  **Follow up** lists the remaining open issues, newest update first. The workbench
  renders only nearby rows; search covers the entire loaded queue. The home screen caps
  follow-up loading at 200 open summaries and shows a notice when truncated. List rows
  support ↑↓ / J/K selection and `/` focuses search; handled items stay open with
  **Next item / Close details** instead of jumping to another issue.
- **Inbox** — the inbox, archive and snoozed tabs render only nearby rows. Search
  still covers all returned notifications; the analytics preview shows up to 20.
- **Issue operations** — list, board, table, timeline (Gantt) and swimlane views share
  one filter/group/sort model. Board and swimlane cards show colored labels, comment
  totals and increases since the last visit. Create and edit scoped, saved and shared views. Open an
  issue to manage its status, properties, quick actions,
  parent/child and blocking relations, linked pull requests, labels, assignment, pinned
  comments and comment/issue attachments. Servers without the table API fall back to
  compatible list queries with client-side filtering.
- **Issue execution and discussion** — bottom-docked comments with tool-source badges, inline thread replies,
  quotes, pins, agent `@`mentions, answer cards, stop, retry, reassign, supplement instructions, live task
  steps, run history, costs and token usage. Discussion stays in the main pane; attributes
  and execution logs share a collapsible side panel on wide layouts and a drawer on narrow
  widths. Comments stay clipped before crossing RPC.
  Question, reply and supplement drafts persist locally across reloads; jump controls sit
  above the composer and never cover list actions.
- **Projects** — progress, resources, activity, members, subscriptions, workflows,
  project conversations and inspection runs.
- **Chat** — agent conversations, search, pin/archive, queued messages, scheduled wake-up
  and execution progress. Conversation drafts survive navigation.
- **Knowledge base** — folder/document tree, search, move and reorder, visibility,
  comments, version history and restore, selection-to-issue, draft recovery and
  revision-conflict protection with explicit merge/save. Only changed, unmasked fields
  are submitted. Use **More → Recover older draft** to review a pre-upgrade local draft
  after confirming its origin. **Share and collaborate** checks server support and can
  pull the current collaborative revision. Live character editing uses the Multica app.
- **Team and automation** — agents (copy, access, model, skills, MCP enable/disable,
  labels), squads, runtimes, skills and versions, automation triggers and delivery
  history/replay, workflows, wake-ups and task environments. Environment variable values
  remain daemon-side; the editor shows names only and preserves unedited values after a
  conflict check. Avoid simultaneous edits from other clients: a full-map update
  cannot atomically detect concurrent additions, deletions or changes to the same key.
- **Insights** — agent, squad and project usage, cost, runtime and failure breakdowns,
  plus daily charts; the overview also retains the workspace summary, inbox and
  co-creation banner.
- **Settings** — multiple connections, workspace selection, members/invitations, profile,
  token listing/revocation, notification preferences for this workspace, app
  integrations and approval, capability flags, the API explorer and optional local CLI
  controls. A token is created on the Multica site rather than echoed through this UI.
- **Discussion and document previews** — Markdown renders as formatted content, including
  Multica issue links that open the matching issue inside the plugin (other links open
  externally), and
  `md` and `markdown` fences. On desktop/web, fenced `html` shows a local, sandboxed
  preview with a source toggle. Scripts and external requests are blocked. Large previews
  can expand or scroll; unsupported or oversized source remains readable as code.
- **Responsive accessibility** — light/dark themes, English/Chinese, keyboard avoidance,
  44pt compact touch targets, visible keyboard focus rings, 150ms hover feedback and
  reduced-motion support. Status tones are contrast-adjusted for text and icons in both
  themes. Loading/empty/error/offline/permission states, preserved scroll and
  search/drafts. Cache, subscriptions and drafts are isolated per connection/account/
  workspace; invalidated queries discard stale responses and coalesce refreshes.
  Create/edit forms prefer dropdowns for dates, timezones, times, schedules, models,
  owners and colors, keeping free text for names, descriptions, prompts and custom values.

## Setup

1. In Paseo 0.16.2 or later, install **Multica** from the plugin registry
   or a local checkout with `paseo plugin add /path/to/paseo-multica`.
2. Open **Multica → Settings → Connections**, add the official cloud or a self-hosted
   API root and enter a personal access token created in Multica (Settings → API tokens).
3. Pick a workspace. The connection is tested against `/api/me` and `/api/workspaces`
   before a workspace is selected. Multiple connections keep separate keys and
   internal-route settings. Changing the destination or account discards the old
   workspace selection; test again to choose a new one. The store is `~/.paseo/multica/connections.json`, mode `0600`; source
   files are never auto-overwritten when malformed. On first run without a store file,
   the daemon can seed a connection from `MULTICA_API_TOKEN`, `MULTICA_BASE_URL`,
   `MULTICA_WORKSPACE_ID` and `MULTICA_WORKSPACE_SLUG`; see `OVERVIEW.md` for details.

## Usage examples

- Open **Workbench**, select an agent question, choose an option, add context and submit
  the answer. Select a running or failed task to open its issue detail with execution logs
  in the details panel.
- Select **Follow up** for issues assigned to you or your agents. Switch to **Workspace**
  to include other assignees and unassigned issues. Select an issue to open its discussion.
- Use **Issues** to switch between list, board, table, timeline and swimlane views.
  Filter, group, save or share a view. Open an issue to edit it.
- In **Board → Group and sort**, group by **Status**. On desktop, drag a card to
  another status and confirm. Only the status is submitted; use issue details on touch
  devices. **Card title lines** defaults to two; choose 3, 4, 6, 10 or Unlimited.
- Open a card to establish its local comment baseline. The new count is a net increase,
  not server unread state. **Via MCP**, **Via CLI** and **Via API** preserve the original
  author; no badge means the source is unconfirmed, not proof of manual authorship.
- Use **Chat** to talk to your Multica agent, such as your project lead. The plugin
  does not dispatch issues or relay comments to Paseo agents.
- Use the sidebar **New** menu from any screen to start a task, project, document
  or agent. List search, filters, saved view and scroll position survive page navigation
  within the same connection and workspace.
- Use **New task** with an agent or squad for an agent-created issue with optional
  attachments on desktop/web.
- In **Knowledge base**, edit Markdown with preview, recover drafts, compare a version
  conflict and explicitly merge. Use **Share and collaborate** for the official app when
  needed.
- In **Settings → App integrations** review app requests; **API debugging** exposes
  whitelisted routes with read requests direct and writes requiring confirmation.
- In **Settings → Local runtime**, opt in before checking or changing the host CLI
  daemon. Nothing is installed or auto-updated by the plugin.

## Internationalization

The UI follows Paseo's language by default and can be pinned in Settings (Follow Paseo /
English / 中文). All UI strings live in `tools/i18n-zh.json` and
`tools/i18n-en.json`, compiled to `client/i18n/i18n-resources.ts` by
`node tools/i18n-build.mjs`; call sites use `t()` from `client/i18n/i18n.ts`.
The build checks key parity and matching placeholders. The registry uses `OVERVIEW.md`
and the English `media` by default. Simplified Chinese uses `OVERVIEW.zh-CN.md` and
`translations.zh-CN.media` in `paseo-plugin.json`.

## Media & provenance

Listing screenshots and the icon are **synthetic renderings built from fictional seed
data** in `tools/demo-data.mjs`, not captures of a real workspace:

```bash
node tools/render-media.mjs en
node tools/render-media.mjs zh
for locale in en zh; do
  for image in assets/screenshots/$locale/*.svg; do
    rsvg-convert -w 1600 -h 900 "$image" -o "${image%.svg}.png"
  done
done
```

`node tools/demo-server.mjs` serves the same fictional data as a local API for demos.
Any connection used for that demo is disposable and should be removed afterwards.

## Security & data flow

- Reads are the default. Mutations require an explicit gesture; destructive actions and
  API-explorer writes require visible confirmation.
- HTTP is issued only by the Paseo daemon to the configured base URL. Redirects are
  rejected, paths are validated against a route allowlist, and credentials, secret fields,
  webhook paths and sensitive headers are redacted from responses. The client receives
  only a masked key prefix. Changing a connection destination requires a new key.
  An explicitly confirmed collaboration check discards the short-lived ticket at the
  daemon. The client receives only an availability status.
- Searching for skills passes the search text through Multica to ClawHub. On confirmed
  import or re-sync, Multica may fetch content from GitHub, skills.sh or ClawHub. The
  plugin does not send its credentials directly to those services.
- The daemon also opens the server's `/ws` connection for realtime events. Authentication
  happens daemon-side; events are validated and checked against the selected workspace
  and user before they invalidate a query. If WebSocket is unavailable the UI polls.
- Optional local CLI controls are off by default, act on the daemon host only, use fixed
  command/argument lists, require explicit opt-in, matching server/account/workspace and
  `daemon.manage` permission, and confirm state changes. They never run arbitrary shell
  commands or install/upgrade software.
- No telemetry, hidden network calls or dynamic code execution. External links open in
  the system browser only on click.
- See `OVERVIEW.md` for data flows, permissions, settings and limitations, and
  `CAPABILITIES.md` for the official-version feature matrix.

## Development

Requires Node.js 24 (or the version supported by the pinned Paseo toolchain).

```bash
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm test
```

The test command runs all `tools/test-*.mjs` suites: cache/refresh, navigation,
transport safety, WebSocket subscription, CLI permissions, RPC integration, storage,
issue views/detail/fields, projects, docs and workbench queue logic. They use synthetic
fixtures only. No real server or account is required.

## License

MIT — see `LICENSE`.
