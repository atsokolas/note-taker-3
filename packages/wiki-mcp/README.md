# @noeis/wiki-mcp

MCP server for driving a Noeis wiki from external agents.

## Requirements

- Node 18.17+
- A Noeis connected-agent token from browser approval or `Settings -> Connected agents`
- Optional: `NOEIS_API_URL` if you are not using the hosted API

## Editions

An edition is a paper you keep for your reader — *This Week in AI*, *Weekend
Readings*. Noeis does not write it; it holds it to a shape and files it under a
window, and the reader reads it at `/editions` and saves sources from it into
their library.

The shape is the whole contribution. Every item carries a **finding** (what the
source says) and a **boundary** (what would limit it). An item without a
boundary is refused by name, so you can fix it and file again — that rule is
the difference between an edition and a newsletter. A section nobody filled is
printed rather than dropped.

An item can also carry what a reader weighs it by: a `plain` line, a `why`
(a sentence or two on why you picked it for this reader, naming something they
already hold and what this adds to it; refile the same link to improve your
own), the `passage` it quotes
(checked word for word when the reader saves the source, and never shown as a
quotation until it holds), its `sourceKind`, a
`confidence`, and up to three `figures`, each of which must appear in the
finding, passage or note. An issue can carry a plain `headline` and
`followUps` saying what became of the last issue's watch list.

```
create_edition   file or replace an edition for a window
list_editions    what is already on the stand — check before filing, so you
                 continue a run rather than starting a second one
get_edition      one edition in full, including which sources the reader took
```

Filing twice for the same window replaces your own edition rather than printing
a second copy of Tuesday, and sources the reader has already saved survive the
rewrite — those are theirs, not yours.

## Running it from a checkout

For testing against unreleased tools, point the runtime at this directory
instead of the published package. The server is a plain stdio process:

```json
{
  "servers": {
    "noeis-wiki-dev": {
      "transport": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/note-taker-3/packages/wiki-mcp/bin/noeis-wiki-mcp"],
      "env": { "NOEIS_CONFIG_DIR": "/Users/you/.config/noeis" }
    }
  }
}
```

`NOEIS_API_URL` is optional and defaults to the hosted API, so a checkout talks
to the same Noeis the published package does.

## One-command setup

Install the CLI and connect the runtime you use:

```bash
npm i -g @noeis/noeis-cli
noeis connect hermes --scope read
# or
noeis connect openclaw --scope read
# or
noeis connect codex --scope read
```

The CLI opens Noeis for human approval, verifies grant/workspace metadata, and
writes runtime MCP config. The generated config calls `noeis mcp`; it reads the
credential from the Noeis CLI config instead of copying it into every runtime.
Reload the runtime and call `connection_info` there before claiming its tools are
loaded. Use `--scope read-write` only after the human explicitly chooses the
broader grant.

Public package status: `@noeis/noeis-cli` and `@noeis/wiki-mcp` are published on npm.

## Agent launch links

Noeis also supports task links:

```text
https://www.noeis.io/a/run/at_...
```

These links package a specific task, target, runtime, and permission set. Opening the link lets the user dispatch the task into the normal Noeis handoff queue. If the requested runtime is not connected, Noeis shows the matching `noeis connect <runtime>` command before dispatch.

## Run

```bash
noeis mcp
```

Both `noeis mcp` and `noeis-wiki-mcp` read the token and API URL from `NOEIS_TOKEN`/`NOEIS_API_URL` when set, and otherwise from `config.json` in `NOEIS_CONFIG_DIR` (default `~/.config/noeis`) — the file `noeis login` writes. `NOEIS_API_URL` defaults to `https://note-taker-3-unrg.onrender.com`.

The MCP surface includes wiki tools plus Library/Think tools for saved articles, highlights, concepts, and questions. Agents can search highlights, fetch articles, create article highlights, file articles into folders and keep them on the Shelf, create or update Think questions, update concepts, pin highlights to concepts, and create or edit wiki pages.

## Hosted MCP

Noeis also offers a hosted Streamable HTTP endpoint for clients that cannot
launch a local stdio process:

```text
https://note-taker-3-unrg.onrender.com/mcp
```

Use a dedicated connected-agent token as a Bearer credential. Create it in
Noeis under `Settings -> Connected agents`, begin with the `read` scope, and
give it a short expiry and daily quota. A token with `agent-write` can perform
only the write operations already permitted by the Noeis API; human-only
actions remain unavailable. MCP connection checks do not consume quota, while
each tool action is counted by the underlying API exactly once.

The endpoint accepts standard JSON-RPC `POST` requests over Streamable HTTP.
It has no cookie session and does not support OAuth yet. Check deployment
readiness without a token at:

```text
https://note-taker-3-unrg.onrender.com/mcp/health
```

## Need a normal CLI instead?

For cron jobs, shell scripts, or custom runtimes that do not speak MCP, install the sibling CLI:

```bash
npm i -g @noeis/noeis-cli
noeis connect hermes --scope read
noeis ingest https://example.com/research
noeis pages list
```

The CLI uses the same Connected agents token and API routes as this MCP server.

## Claude Code

Register the server once with `claude mcp add`. `--scope user` makes it
available in every project; leave it off to add it to the current project only.

Through the CLI, which reads the token `noeis login` or `noeis connect` saved:

```bash
claude mcp add --scope user noeis -- noeis mcp
```

Or through the hosted endpoint, with no local install (use a `read` token):

```bash
claude mcp add --scope user --transport http noeis \
  https://note-taker-3-unrg.onrender.com/mcp \
  --header "Authorization: Bearer ntk_at_..."
```

Run `claude mcp list` to see it connected, then ask Claude something like
"what have I read about sparse models?". It will call `recall` and can open
any hit with `read`.

## Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.noeis-wiki]
command = "noeis"
args = ["mcp"]
```

Restart Codex and confirm the `noeis-wiki` MCP server is connected.

## OpenCode

Add this server to your OpenCode MCP config:

```json
{
  "mcp": {
    "noeis-wiki": {
      "command": "noeis",
      "args": ["mcp"]
    }
  }
}
```

## Hermes

Add a stdio MCP server named `noeis-wiki`:

```json
{
  "servers": {
    "noeis-wiki": {
      "transport": "stdio",
      "command": "noeis",
      "args": ["mcp"]
    }
  }
}
```

## Optional local API

For local development:

```json
{
  "NOEIS_API_URL": "http://localhost:5500"
}
```

## Tools

Both lists below are the complete tool surface, checked against `toolDefinitions`
by `test/server.test.js` — a tool added without a line here fails the suite.

An agent is shown the **core** tools unless its runtime asks for more, because
every listed tool costs context on each turn. Core includes
`connection_info`, `brief`, `recall`, `read`, `changes`, `added`, `take_handoff`,
`finish_handoff`, `hand_off`, `cite`, `list_pages`, `get_page_markdown`,
`create_page`, `list_up_next`, `arrange_up_next`, `create_article`, `create_highlight`, `create_notebook_entry`,
`update_notebook_entry`, `list_edition_profiles` and `file_edition_items`.
Every other tool below stays callable and is listed when you ask for its
toolset: `library`, `think`, `wiki`, `editions`, `work`, `museum` or `all`.

```bash
noeis mcp --toolsets=wiki,library     # local, or NOEIS_TOOLSETS=wiki,library
https://<api>/mcp?toolsets=wiki        # hosted
```

To arrange Home and Library, read `list_up_next` and give `arrange_up_next`
the returned version and the IDs you want first, in order. Leave out pinned
items. They keep their positions and everything else keeps its relative order.
Only the reader controls pins. Use the latest version and `undo: true` to undo
your own latest edit when `canUndo` is true. On conflict, read again before
deciding whether the change still makes sense. Writes require `agent-write`.

Work tools are listed by themselves for a connection approved with `--work`.

Start a session with `brief`: one call, on a topic or none, returns the views
the reader holds, their notes and marks, the questions they are still asking,
and what agents left in pencil, kept apart. Then `recall`. It asks everything
the reader keeps (saved articles and their highlights with margin notes, Think
notes, open questions, concepts, held views, wiki pages and Editions) with the
same retrieval the in-app partner uses, so a plain question like "what have I
written about hiring" finds the reader's own notes, and the reading that bears
on them. `changes` says what changed since an agent last looked: each line a
record, the change and whose hand made it; pass the last line's `id` back as
`after`. `added` takes one source and says how it fits what the reader
already holds: the passages it echoes or argues with, the questions it answers and the wiki
pages it belongs on, as Noeis connected them, inked or still in pencil.
When the reader steps away they can hand work to an agent from any page in
Noeis. It appears first in `brief`, under `handedToYou`, with the line they
wrote and where they were. `take_handoff` claims it (only one agent can) and
returns the brief on it; work in pencil as usual, then `finish_handoff` with
what you did, what is open and what you would do next, which is what the
reader reads when they come back. `hand_off` passes work on to the next agent
the same way.

Each hit carries a passage, an id, a link and the tool that opens it, usually
`read`. Read tools return normalized JSON:

- `connection_info`
- `funnel`
- `brief`
- `recall`
- `read`
- `changes`
- `added`
- `get_profile`
- `list_edition_profiles`
- `list_editions`
- `get_edition`
- `list_pages`
- `list_judgment_pages`
- `get_page`
- `get_page_markdown`
- `search_pages`
- `get_schema`
- `get_briefing`
- `list_sources`
- `list_backlinks`
- `list_activity`
- `list_revisions`
- `list_source_events`
- `get_ingest_run`
- `list_proposals`
- `list_autolinks`
- `get_lint_run`
- `list_folders`
- `list_up_next`
- `search_articles`
- `get_article`
- `list_article_highlights`
- `search_highlights`
- `get_highlight`
- `get_source_thought_context`
- `get_research_candidate`
- `list_questions`
- `get_question`
- `list_concepts`
- `get_concept`
- `list_concept_notes`
- `list_notebook_entries`
- `get_notebook_entry`
- `list_notebook_folders`

Write tools require a token with the `agent-write` scope. Read-only tokens receive `403` from the Noeis API on these calls:

- `take_handoff`
- `finish_handoff`
- `hand_off`
- `cite`
- `create_page`
- `update_page`
- `create_judgment_page`
- `update_judgment_page`
- `archive_page`
- `create_edition`
- `configure_edition`
- `file_edition_items`
- `ingest_source`
- `draft_page`
- `ask_page`
- `promote_answer`
- `lint_wiki`
- `apply_autolink`
- `add_source`
- `remove_source`
- `update_schema`
- `accept_proposal`
- `dismiss_proposal`
- `merge_proposal`
- `create_article`
- `create_folder`
- `file_article`
- `keep_article`
- `arrange_up_next`
- `place_article`
- `delete_article`
- `delete_folder`
- `nest_folder`
- `set_folder_feed`
- `create_highlight`
- `update_highlight`
- `save_source_thought`
- `delete_highlight`
- `write_concept_note`
- `update_concept_note`
- `delete_concept_note`
- `create_notebook_entry`
- `update_notebook_entry`
- `delete_notebook_entry`
- `add_highlight_to_notebook_entry`
- `create_notebook_folder`
- `delete_notebook_folder`
- `create_question`
- `update_question`
- `update_concept`
- `pin_highlight_to_concept`

### Work

Work is the reader's private work notebook, and it stays shut to every
connection that was not approved with `noeis connect … --work`. With it, the
connection's own read or read-write access applies to Work too, so the last
four need read-write:

`list_work` returns notes, lines and folders. For open tasks, use
`list_work_actions`. Filter by `list` (`new` for To sort, `next`, `waiting`
or `someday`), set `includeDone` to include completed tasks or set a `limit`.

- `list_work`
- `list_work_actions`
- `get_work_note`
- `create_work_note`
- `update_work_note`
- `create_work_folder`
- `update_work_folder`

Every Work change names the revision it read, so an agent never saves over
what the reader typed since. ChatGPT connections never see these tools.

### Museum

The Museum is the reader's wall of the few pieces that shaped how they think.
An agent hangs, relabels and takes down pieces as the reader does, in pencil:
a pencilled piece is marked as the agent's and stays off the public wall until
the reader inks it. It may place pencil anywhere in the hang order. The wall
itself (its name, address and whether it is open), the order of inked pieces
and every inked piece stay in the reader's hand.

- `get_museum`
- `get_museum_source`
- `hang_museum_piece`
- `update_museum_piece`
- `rehang_museum`
- `take_down_museum_piece`

`delete_article`, `delete_highlight`, `delete_notebook_entry` and
`delete_concept_note` are the tools with no undo. Each says so in its description and each expects the reader to have
been asked first. `delete_folder` and `delete_notebook_folder` are not among them:
a Library folder must be empty before it will go, and a Notebook folder unfiles
its notes rather than taking them with it.

## Releasing

Two packages, published in order, because the CLI depends on this one:

```bash
cd packages/wiki-mcp && npm publish --access public
cd ../cli            && npm publish --access public
```

Bump both versions first, and bump the CLI's `@noeis/wiki-mcp` range to match
the version being published. That range is the thing to watch: it sat at
`^0.1.2` while this package moved to 0.3.0, and a caret on a `0.x` version pins
the minor — so the CLI could never install what had been written, and every
agent connected through it kept the tools as they stood at 0.1.2.

Verify the artifact rather than the working tree, since `files` decides what
actually ships:

```bash
npm pack --pack-destination /tmp
cd $(mktemp -d) && npm init -y && npm install /tmp/noeis-wiki-mcp-<version>.tgz
node -e "import('@noeis/wiki-mcp').then(m => console.log(m.toolDefinitions.length, 'tools'))"
```

## Prompt

- `wiki_schema`: fetches the current Noeis wiki schema markdown and returns it as prompt context.
