# Multica Workbench for Paseo

A native Paseo plugin that recreates the Multica admin console inside Paseo: issues,
knowledge-base docs, kanban, projects, team, chat, automation, workflows, labels, inbox and workspace
settings — all talking directly to the Multica backend API. Works with the official
cloud (`https://api.multica.ai`) and any self-hosted Multica server.

## Features

- **Overview** — workspace stats, usage & stability (7-day tokens / tasks / failure
  reasons / average duration), recently updated issues, project progress, inbox preview
  and agent roster in an equal-height two-column grid. A dismissible co-creation banner
  links to GitHub issues / PRs; once dismissed it stays hidden across restarts.
- **Issues** — workflow-driven kanban: columns follow the workspace default workflow
  steps (custom statuses included and statuses outside the workflow appended; closed
  statuses last; built-in fallback before statuses load) with per-column pagination and
  loaded-item totals, plus a 36px list view; search, project filter and saved views
  (all / mine / active / done / closed).
- **Create with agent** — the New task dialog defaults to agent mode: pick an agent or
  squad, describe the work, set project / priority / due date, attach files on
  desktop/web, switch to manual, and keep the dialog open for another task.
- **Issue detail** — breadcrumb + centered thread + collapsible attribute panel; status,
  priority, assignee, project and label edits; parent/children blocks; threaded comments
  with per-comment reply bands, `@` agent mentions and resolve toggles; per-comment
  activity groups; a live "agent is responding" row under the triggering comment with
  step text, elapsed time, run-log shortcut and a confirmed cancel action.
- **Knowledge base** — workspace folder/doc tree with search, create, rename, move and
  delete; Markdown read/edit mode with live preview and revision-conflict recovery;
  version history with restore; anchored comment discussions with `@` agent mentions and
  run status/cancel. Desktop/web starts a discussion from selected text; mobile replies,
  resolves and reopens existing discussions. Editing is single-writer (official solo
  mode), not realtime co-editing.
- **HTML previews** — fenced code blocks tagged `html` in issue descriptions, issue
  comments, doc comments, docs and version previews render as a card with **Preview** /
  **Source** tabs on desktop/web. Previews follow the Paseo light/dark theme, collapse at
  480px with **Expand all** / **Collapse** (collapsed previews do not scroll; expanded
  previews use the measured height up to 4,000px and scroll inside the frame beyond that).
  HTML is parsed inertly and reduced to a static subset (`style`, CSS variables, `input` /
  `label` CSS toggles, basic inline SVG and `data:` images) inside a sandboxed frame with a
  strict CSP, blocking scripts, event handlers, navigation, forms and external requests;
  CSS escapes are decoded before filtering, and mention links in HTML segments are rewritten
  for display. Previews over 200,000 characters, environments without a DOM or secure random
  source, or frames that do not report a height within about one second fall back to plain
  source; native clients keep the normal Markdown code block. Markdown segments around an
  HTML card render independently, so reference-style link definitions and ordered-list
  numbering do not continue across a card.
- **Execution visibility** — right-panel execution log (cost / tokens / agent work),
  run-history modal with per-agent bars and day-grouped table, and a searchable
  per-run step log (offsets, durations, commands, outputs).
- **Inbox** — fixed-height scrolling list, archive / snooze / delete, unread badge on the
  Paseo sidebar entry; entering the inbox marks everything read automatically.
- **Team / chat / automation / workflows / labels / projects** — full CRUD surfaces with
  paginated, waterfall-loaded lists.
- **Settings** — multiple server connections (keys stay daemon-side), workspace switching,
  a dedicated **Display** tab (density, card/comment/MCP toggles, popup detail), members &
  invitations, profile, access tokens, notification preferences, internal-route toggle,
  and the embedded API explorer (the single entry point for interface debugging).
- **Touch & soft keyboard** — on iPad / iPhone (native app and touch web) the chat, issue
  reply, doc editor and settings surfaces lift their input area above the soft keyboard by the
  measured keyboard height, so the composer and the row beneath it stay visible; a
  bottom-pinned transcript stays pinned while the viewport shrinks. Desktop is unchanged.
- **Workspace board panel** — open **Multica** as a Paseo workspace panel to see the
  Multica board matched to that workspace's project (by project name, with a manual
  project picker and "All workspace issues" option), without leaving the chat. Kanban
  columns follow the workspace default workflow (statuses outside it are appended, closed
  statuses stay last). If the chosen project is missing or ambiguous the panel asks for a
  choice instead of silently showing all issues.
- **Live updates & display** — issue columns/lists and the open issue refresh automatically
  (4 s polling, keeping already loaded pages), statuses/workflows refresh every 10 s,
  preferences every 3 s; cards show comment counts with new-comment deltas (shown next to
  the full server count, so opening a long thread clears the delta) and optional priority
  dots, MCP-authored comments can be signed as **Agent** with optional avatar hiding, and
  UI density can be set to default / compact / dense and the issue card title line limit
  is configurable (2 / 3 / 4 / 6 / 10 lines or unlimited; default 2). Every new display/routing option
  defaults to off / default density (existing `connections.json` files get those
  defaults). Intentional behavior changes without a switch: workflow-driven columns,
  Paseo theme colors, live polling, drag-and-drop, comment counters, MCP badge and the
  single-row comment composer.
- **Theme** — colors follow the hosting Paseo theme (light/dark), with the built-in
  palette as fallback.

## Setup

1. Install the plugin from the Paseo registry, or locally for development:
   `paseo plugin add /path/to/paseo-multica`.
2. Open **Multica → Settings → Connections**, add a server (default
   `https://api.multica.ai`) and paste a personal access token created in Multica
   (Settings → API tokens). The token is stored only in the daemon-side store
   `~/.paseo/multica/connections.json` with mode `0600`; the UI shows a masked prefix.
3. Pick a workspace. Everything else loads on demand.

## Usage examples

- Browse the kanban, open an issue, reply with `@<agent-name>` to dispatch work, and watch
  the live response row and run log update.
- Use **New task → Create with agent** to hand a prompt to an agent or squad. The plugin
  uploads desktop/web attachments to the configured Multica server before creating the
  issue, and reports the work in the inbox when the agent finishes.
- Debug any backend endpoint in **Settings → API debugging**: pick a route, edit path /
  query / body JSON (for example `{"limit": 1}`), send, and inspect status, duration and
  the response JSON.
- Open **Knowledge base → New doc**, write Markdown with the live preview, then select a
  sentence in read mode and start a comment with `@<agent-name>` to have an agent answer
  or update the doc.
- Write a fenced code block tagged `html` in an issue description, comment or doc; switch
  between **Preview** and **Source** on the card, and use **Expand all** / **Collapse** when
  the rendered snippet is taller than 480px. Keep reference-style link definitions and
  ordered-list numbering inside the same Markdown segment before or after the card.
- Switch between several Multica servers (official cloud + self-hosted) from the workspace
  picker; each connection keeps its own key, workspace and internal-route preference.

## Internationalization

The UI follows the Paseo app language (English / 中文) by default. A plugin-level override
in **Settings → Language** (Follow Paseo / English / 中文, persisted locally) lets you pin
either language regardless of the host setting. All strings live in a bilingual
catalog (`tools/i18n-zh.json` + `tools/i18n-en.json`, 900+ keys) compiled into
`client/workbench/i18n-resources.ts` by `node tools/i18n-build.mjs`; call sites use `t()`
from `client/workbench/i18n.ts`, and persistent registrations (command center, settings
screen titles) use SDK `PluginMessage`s so the host resolves them in the presenting
language. The current locale is shown in Settings. Regenerate media per locale with
`node tools/render-media.mjs en|zh`.

## Media & provenance

Listing screenshots and the icon are **synthetic renderings built from fictional seed
data** (`tools/demo-data.mjs`), not captures of any real workspace:

```bash
node tools/render-media.mjs en              # writes assets/screenshots/en/*.svg + assets/icon.svg
node tools/render-media.mjs zh              # writes assets/screenshots/zh/*.svg
rsvg-convert -w 1600 -h 900 assets/screenshots/en/overview.svg -o assets/screenshots/en/overview.png
rsvg-convert -w 256 -h 256 assets/icon.svg -o assets/icon.png
```

`node tools/demo-server.mjs` serves the same seed data as a local Multica-compatible API
for hands-on demos; point a throwaway connection at `http://127.0.0.1:4173`, then delete
that connection and stop the server when done. No real names, IDs, tokens or hostnames
appear in any committed asset.

## Security & data flow

- Reads by default; every mutation hangs off an explicit user gesture, destructive ones
  behind a confirmation dialog.
- All HTTP requests are issued by the daemon to the configured Multica base URL only.
  No telemetry, no hidden network calls, no dynamic code evaluation.
- HTML previews render in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin)
  with a strict CSP at the top of the document. Raw HTML is parsed inertly through a
  detached `<template>` and reduced to a static allowlist; CSS escapes are decoded before
  scanning so `\75 rl()`-style bypasses are stripped, scripts, event handlers, links, forms
  and external resources are dropped, and the only script is a nonce-bound height reporter
  whose message source and clamped height are verified by the parent. The strict CSP stays
  as the fallback boundary if a CSS path is ever missed.
- Issue-insight polling clips each comment to 20,000 characters and all comments together
  to about 500,000 characters before crossing RPC, so 11k–13k-character confirmation cards
  stay complete while the worst-case 200-comment response stays bounded. The 20,000-character
  per-comment cap is tighter than the 200,000-character HTML preview limit
  (`HTML_PREVIEW_MAX_SOURCE`): HTML blocks inside comments must fit within the comment clip,
  while issue descriptions and docs rely on the preview limit.
- Credentials never reach the client bundle, logs, or documentation.
- See `OVERVIEW.md` for the full capability / permission / data-access description and
  `AGENTS.md` for contributor and release rules.

## Development

```bash
npm install
npm run typecheck
npm run lint
```

## License

MIT — see `LICENSE`.
