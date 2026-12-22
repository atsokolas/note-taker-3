# Changelog

Releases of `@noeis/wiki-mcp` on npm. The hosted endpoint at `<api>/mcp` runs
the source in this folder and updates when the API redeploys; this file tracks
what reaches `noeis mcp` and `noeis-wiki-mcp` through npm.

## 0.5.4 (2026-12-22)

### Added

- `list_up_next` and `arrange_up_next` share the reading queue with Home and
  Library. The reader controls pinned positions. Write-enabled agents can
  prioritize the remaining items and undo their own latest edit. Stale
  versions require a fresh read. Requires the Up next API.

- `changes` (core): what changed in the reader's Noeis after a journal line,
  oldest first, each line a `kind:id` record, the change and whose hand made
  it. Needs an API with `/api/changes`.

### Changed

- `read` opens a `kind:id` ref from `changes` directly, asking only that
  kind's collection; a bare id still works.
- `file_edition_items`: refiling your own link with a new `why` replaces the
  old one, and the answer lists `withoutWhy`. The `why` guidance asks for one
  thing the reader holds, by title, and what this adds to it.

## 0.5.3 (2026-12-18)

### Added

- `list_work_actions`: open Work to-dos by default (non-trashed tasks,
  checkbox-ready, folder/project names resolved), with `includeDone`,
  `list` and `limit` options. `list_work` remains the full dump and its
  description now points here for to-dos.
- Optional `limit` on `list_questions` and `list_concepts`.
- Caller-supplied `operationId` on `create_work_note` for safe retries.

### Fixed

- Trashed tasks excluded from actions; `trashedAt` carried in `list_work`
  lines. Work grant discovery retries after a timeout instead of caching
  "no grant" for the session. Actionable `--work` 403 preserved.

## 0.5.2 (2026-12-03)

### Added

- A `museum` toolset: `get_museum`, `get_museum_source`, `hang_museum_piece`,
  `update_museum_piece`, `rehang_museum` and `take_down_museum_piece`. An agent
  hangs, relabels and places pieces on the reader's Museum wall in pencil; they
  stay off the public wall until the reader inks them.

- `added`, in core: what one source added to what the reader holds, the
  passages it echoes or argues with, the questions it answers and the wiki pages it belongs
  on, each with its link, inked or still Noeis's pencil.
- `brief`, listed with the core tools: where the reader stands, in one call at
  the start of a session, on a topic or none, pencil kept apart. It opens with
  `handedToYou`: what the reader handed off before stepping away.
- `take_handoff`, `finish_handoff` and `hand_off`, in core: take what the reader
  handed you with the brief on it, finish with what you did, what is open and
  what you would do next, and hand work on to the next agent.
- `cite`, in core: say where you put the reader's note or reading to work; they
  see it on the note.
- `recall` finds the reader's open questions, and the reading that bears on
  their own notes and views (`bearsOn`).
- Instructions tell an agent to start with `brief` and to save every page it
  reads with `create_article`.

## 0.5.1 (2026-11-15)

### Added

- The server sends `instructions` on connecting: recall before answering,
  quote and link what you use, and never present pencil as the reader's view.
- `recall` and `read` hits carry `pencil` (the agent that wrote them) for
  notes, saved articles and highlights the reader has not inked.
- `create_article` takes `placement: "later"` for the nightstand, and says
  that what an agent saves waits on the reader's "Read by agents" shelf.

## 0.5.0 (2026-11-15)

First publish since 0.4.4 (0.4.5 was numbered in the repo but never published).
Tools: 91, up from 83. Twelve are listed by default.

### Added

- `recall`: one read-only question to everything the reader keeps (saved
  articles, highlights with margin notes, Think notes, concepts, held views,
  wiki pages and Editions), answered by the retrieval the in-app partner uses
  instead of a whole-phrase text match. "What have I written about hiring"
  now finds the reader's own notes.
- `read`: open any `recall` hit in full by its id.
- Toolsets. Only the twelve core tools are listed unless the runtime asks for
  more with `--toolsets=` / `NOEIS_TOOLSETS` (local) or `?toolsets=` (hosted):
  `library`, `think`, `wiki`, `editions`, `work`, `all`. Unlisted tools stay
  callable. The tool list an agent pays for on every turn falls from about
  85,600 characters to about 16,800. Work tools list themselves for a
  connection approved for Work.
- Work for approved agents: `list_work`, `get_work_note`, `create_work_note`,
  `update_work_note`, `create_work_folder`, `update_work_folder`, for a
  connection approved with `--work`.
- `file_edition_items` takes the fuller Edition shape: per item `plain`, `why`,
  `passage` (checked word for word), `sourceKind`, `confidence` and up to three
  `figures`; per edition `headline`, `checked` (sections looked at where nothing
  met the bar) and `followUps` on the last issue's watch list.

### Changed

- `file_edition_items` is no longer annotated as non-destructive: filing again
  for the same window can overwrite a headline or follow-up answer.
- Tool input validation is bounded (at most 10,000 elements per call) before
  untrusted arrays and records are expanded.
- The server reports the package version in its MCP handshake (it said 0.3.0
  in every release since 0.3.0).
- `@modelcontextprotocol/sdk` raised to `^1.32.1`.

## 0.4.4 (2026-10-09)

Last version published before this file was started.
