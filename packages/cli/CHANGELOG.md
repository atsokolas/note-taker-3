# Changelog

Releases of `@noeis/noeis-cli` on npm.

## 0.1.16 (2026-12-22)

- Read the shared Home and Library queue with `noeis up-next`. Use
  `noeis up-next arrange` with the current version to prioritize unpinned
  items. Use `noeis up-next undo` to reverse your connection’s latest edit.
- Include the new Up next tools in `noeis mcp` through `@noeis/wiki-mcp` 0.5.4.
- Support Muse and additional agent connections.

## 0.1.15 (2026-12-18)

### Added

- `noeis work actions [--all] [--json]`: your open Work to-dos as a
  checkbox list. `noeis work actions add '<title>'`, `complete <id>` and
  `reopen <id>` manage them. (Note: `noeis work` alone is still the
  handoff worker; `noeis work actions` is your Work notebook list.)
- `noeis connect --work` is now documented in help and skill.md, with the
  to-do recipe for agents.

### Fixed

- A missing Work grant now surfaces the server's actionable
  "reconnect with --work" message instead of a generic auth error.
- Trashed tasks no longer appear as active actions.

## 0.1.14 (2026-12-03)

### Added

- `noeis tonight`: what fits tonight from your nightstand, set as a card in
  the terminal. `noeis fortune`: one passage of your own, drawn at random,
  the way `fortune` draws one.
- `noeis sync [folder] [--watch]`: your Noeis as Markdown, both ways. Think
  notes go back when edited, new files become notes or Library saves, and a
  note changed in both places keeps both.
- `noeis brief [topic]`: where you stand on a topic, or in general.
- `noeis connect claude-code --scope read-write` adds a hook that saves every
  page Claude Code fetches to the "Read by agents" shelf (`noeis save --hook`).
- `noeis hand "…" [--to noeis|any]` and `noeis handoffs`: hand work to Noeis's
  own agent or to the next agent, and see what came of it.
- `noeis work [claude-code|codex] [--watch]`: works what you hand off with that
  agent on this machine, headless, and finishes each handoff with its note.

## 0.1.13 (2026-11-15)

### Added

- `noeis search`, `noeis read`, `noeis save` and `noeis note`: recall, open,
  save a link or text to the Library (or the nightstand with `--later`), and
  write a note in Think, from any shell or agent that runs commands.
  `search` marks a hit an agent wrote, and the reader hasn't inked, as in pencil.
- `noeis connect claude-desktop`, `cursor` and `vscode`, written with absolute
  paths because desktop apps don't see the shell's PATH.

## 0.1.12 (2026-11-15)

### Added

- `noeis connect muse` (Muse Code) and `noeis connect grok` (Grok Build).

### Fixed

- `noeis connect claude-code` registers the server with `claude mcp add-json
  --scope user`; it used to write a file Claude Code never reads.

### Changed

- `noeis mcp --toolsets=wiki,library` passes the toolsets through to the MCP
  server, which lists only its core tools by default.
- Depends on `@noeis/wiki-mcp` `^0.5.0`, so `noeis mcp` serves `recall`, `read`
  and the Work tools. Under `^0.4.3` npm would never install 0.5.0, because a
  caret on a 0.x version stays within that minor.

## 0.1.11

Last version published before this file was started.
