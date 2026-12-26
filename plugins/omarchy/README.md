# Noeis for Omarchy

A reader for [Omarchy](https://github.com/omacom/omarchy) 4 ("Quattro").

![The reading window: Reading now and Up next on the left, one open on the right](preview.png)

[Noeis](https://www.noeis.io) is a place to keep what you read: the essays
you mean to get to, the passages worth keeping, and what you come to think
about them. On Omarchy it reads the way the rest of the desktop works, from
the keyboard and in your theme, so it fits here better than a tab does.

The reading window is drawn by the shell. Your reading list is on the left, the
piece on the right, set in a serif face and your theme's colours, and `j`
and `k` walk it a paragraph at a time. It is an ordinary window, so Hyprland
tiles it beside your work. All nine Noeis rooms open in the native app or a tiled web app, and the Noeis mark in
the bar opens a panel where one field takes either a link to save or a search.

## Install

```bash
omarchy plugin add https://github.com/atsokolas/omarchy-noeis --enable
```

That is the whole plugin: the mark on the bar, the panel and the reading
window. The first time, the panel offers **Connect in your browser** (see
[Connecting](#connecting)).

Keys and launcher entries are a separate, optional step, since they change
your own configuration:

```bash
~/.config/omarchy/plugins/io.noeis/bin/noeis-setup
```

It changes exactly these, checks before each so running it again changes
nothing, and reports only what it changed. `noeis-setup --dry-run` lists what
it would change without changing anything, and `noeis-setup --remove` undoes
every one:

- **`~/.config/hypr/bindings.lua`:** lines under a `-- Noeis` comment.
  Super+Alt+N opens Noeis, Super+Alt+R reads, Super+Ctrl+Alt+N opens the
  panel, Super+Alt+Shift+N saves the clipboard's link, Super+Alt+T saves
  highlighted text, Super+Ctrl+Alt+Print saves text off the screen. A key
  Noeis bound before is moved to its new meaning; check the rest are free
  first with `omarchy menu keybindings --print`. By hand, a binding reads
  `o.bind("SUPER + ALT + N", "Noeis", "noeis-open --web")`.
- **`~/.config/omarchy/extensions/omarchy-menu.jsonc`:** **Share → Noeis**
  (Super+Ctrl+S), which saves the link on your clipboard.
- **Two launcher entries**, through `omarchy-webapp-install`: **Noeis**, all
  of noeis.io as an app in its own window, wearing your Omarchy theme once
  you choose Omarchy in noeis.io's theme settings; and **Noeis reader**, the
  reading window, which also opens EPUB, PDF and Markdown files into your
  Library. The first fetches noeis.io's icon. The Noeis app has its own entry,
  so setup removes only its own two launchers when it finds the app.
- **`~/.local/bin/noeis-open`:** a link to `bin/noeis-open`, which the
  bindings and launcher entries call.

Nothing is loaded into your browser. To save the tab you are reading from
Chromium (Alt+Shift+N), add the Noeis extension from the
[Chrome Web Store](https://chromewebstore.google.com/detail/bekllegjmjbnamphjnkifpijkhoiepaa).
Earlier versions of `noeis-setup` loaded a copy bundled with the plugin; the
copy is gone, and running `noeis-setup` again takes its line out of
`~/.config/chromium-flags.conf`.

`omarchy-noeis` is this folder published on its own by
`.github/workflows/omarchy-plugin.yml`, since this repository's root is the
Chrome extension and `omarchy plugin add` cannot read it. From a checkout,
`cp -r plugins/omarchy ~/.config/omarchy/plugins/io.noeis` does the same.

The mark lands on the right of the bar; `omarchy bar move io.noeis --section
left` moves it.

## The reading window

`omarchy-shell noeis read` (Super+Alt+R, or Noeis reader in the launcher)
opens it. It is titled "Noeis", so it moves between workspaces and takes
window rules like any app. Where the Noeis app (`nightstand`) is installed,
pieces open in it instead; this window keeps what the app does not read, such
as your notes, Wiki pages and views.

| Key | |
|---|---|
| `j` `k` | Next and previous paragraph; the one you are on is marked in the margin |
| `n` `p` | Next and previous piece in the list |
| `o` | Open the piece on noeis.io |
| `1`–`9` | Home, Library, Books, Think, Wiki, Editions, Judgment, Museum, Work |
| `q` `Esc` | Close |
| `?` | These keys |

The window follows a change of theme or language at once.

## The panel

- **Paste a link** and press Enter to save it to Inbox. A duplicate keeps
  its placement. Click the receipt to read it.
- **Type words** and everything you keep answers as you type: up to three titles
  on your reading list at once, then from Noeis the views you hold first, then Wiki pages, then sources, passages and notes. Each kind
  gets two rows before any kind gets more, so a search full of sources still
  shows the view it touches. Up and Down move; Enter reads the one you picked
  in the reading window, with the rest of what was found a keypress away. A
  passage opens at the passage.
- **Open the panel with a link on your clipboard** and it is already in the
  field, selected, so Enter saves it and typing replaces it.
- **With the field empty** the panel shows up to six titles from Reading now
  and Up next in the order you chose in Noeis. The bar counts both lists.
  Inbox and Up next open the full lists. Books and writers open their own
  pages. The desktop reader gets up to 20 titles per list.
- The foot of the panel opens all nine rooms. The native reader needs version
  0.8 or newer for the shared lists. The shell reader syncs your place after
  you move through an article. **Sign out** ends the connection on the server
  and forgets it here.

Escape clears the field, and closes the panel when the field is empty.

## Saving from anywhere

Each answers with a notification; clicking it reads what was saved.

- `omarchy-shell noeis saveClipboard` (Super+Alt+Shift+N) saves the link on
  your clipboard. After Omarchy's Alt+Shift+L (copy this tab's address), that
  is two keys from a page to your Inbox.
- `omarchy-shell noeis saveSelection` (Super+Alt+T) saves the text you have
  highlighted in any app into your Library.
- `omarchy-shell noeis saveScreenText` (Super+Ctrl+Alt+Print) reads text off a
  part of the screen you pick and saves it the same way. It never goes through
  your clipboard.
- `noeis-open <link>` saves a link; `noeis-open <file>` brings an EPUB, PDF
  or Markdown file into your Library.

## What fits tonight

At an hour you choose (8 pm unless you say otherwise, in the widget's
settings), Noeis offers the first short article in reading order using
the remaining time and short reading limit from Noeis. Click to open it.

## A passage you kept

Turn on **A passage you kept** in the widget settings to show private text
in a daily desktop notification. At your chosen hour (9 am by default), Noeis
selects a passage from
your Library with the piece it came from: "“Hire for slope, not intercept, and
the team compounds.” — Who". It uses the first passage in the sample with a source, a highlight ID and at least eight words. If none qualifies, nothing appears. Clicking it opens the passage
in the reading window. Turn it off, or move it, in the widget's settings.

From a terminal, `noeis tonight` prints the same piece set as a card, and
`noeis fortune` draws one passage of your own at random. Add `noeis fortune`
to `~/.bashrc` and every new terminal opens on it.

## Moving around the app

The Noeis window has no address bar and no back button, so the app answers
to keys, the way the rest of Omarchy does. `?` lists them all in the app.

| Key | |
|---|---|
| `g` then a letter | Home `h`, Library `l`, Books `b`, Think `t`, Wiki `w`, Editions `e`, Judgment `j`, Museum `m`, Work `o`, Connections `c`, Settings `s` |
| `[` `]` | Previous and next room, in the masthead's order |
| `j` `k` | Next and previous item in the room's list |
| `Enter` | Open the item you are on |
| `h` or `Alt+←` | Back; `Alt+→` forward |
| `/` | The room's search, or the palette where it has none |
| `Ctrl+K` | The palette |
| `?` | Every key |

Inside a piece, `j` `k` walk its paragraphs instead, and `n` `p` turn to the
next and previous piece.

## Connecting

The first time, the panel offers **Connect in your browser**. It opens
noeis.io, where you approve this desktop the way you approve the Noeis CLI.
The token is kept in `~/.config/noeis/omarchy.json`, which is written `0600`
in a directory made `0700` before anything goes in; the CLI's own
`config.json` beside it is left alone. The token may bring links, files and
text in, search and read what you keep, and see your reading list, and nothing
else. It lasts until you sign out in the panel or revoke it under Connected
agents on noeis.io; then the panel asks to connect again.

API requests use HTTPS with a timeout and a byte limit. curl enforces the
reply limit as data arrives, including when no Content-Length is available.
The token travels on stdin. The shell draws server content as clipped plain
text, removes control characters and never loads remote images from a reply.

`NOEIS_API_URL` and `NOEIS_APP_URL` point it at another Noeis server, as they
do for the CLI, as long as it speaks https.

## What it needs

Omarchy 4, which brings these dependencies:

- `curl` 8.4 or later, for API requests and file uploads;
- `jq`, to read the session in `noeis-open`;
- `wl-paste` (from `wl-clipboard`), for the clipboard and highlighted text;
- `slurp`, `grim`, `hyprpicker` and `tesseract`, for saving text off the screen;
- Chromium or Google Chrome, for the Noeis app window.

Like every Omarchy plugin it runs unsandboxed inside the shell, with your
user's permissions.

## Remove

Sign out in the panel first, which ends the connection on the server, or
revoke it at noeis.io under **Connected agents**. If you ran `noeis-setup`,
undo it while the script is still there, then remove the plugin and its
session:

```bash
~/.config/omarchy/plugins/io.noeis/bin/noeis-setup --remove
omarchy plugin remove io.noeis --yes
rm -f ~/.config/noeis/omarchy.json
```

## Files

| File | What it is |
|---|---|
| `manifest.json` | The plugin's id (`io.noeis`), kinds (`service`, `bar-widget`), entry points and settings |
| `Service.qml` | Noeis for the whole shell: the connection, the API, the reading list, saving, `omarchy-shell noeis …`, the evening note and the day's passage, the hand-off to the app |
| `Daily.qml` | A moment once a day, at an hour on the clock |
| `Reader.qml` | The reading window |
| `BarWidget.qml` | The mark in the bar; hosts the panel and hands the Service its settings |
| `Panel.qml` | The panel: connecting, the field, search results, the reading list, receipts |
| `i18n/` | What it says, in the 49 languages Omarchy speaks besides English; English is in the code |
| `NoeisMark.qml` | The woven N, drawn natively at bar size |
| `Model.js` | The decisions, tested in node by `scripts/omarchy_plugin.test.js` |
| `bin/noeis-open` | The reading window, links into Inbox, files into your Library, and noeis.io itself with `--web` |
| `bin/noeis-setup` | Keys, launcher entries and the Share menu; optional, with `--dry-run` and `--remove` |
| `preview.png` | The reading window, with demo essays |
| `LICENSE` | ISC |

`omarchy plugin validate plugins/omarchy` checks the folder the way the shell
does before it loads it.

## License

ISC. See `LICENSE`.
