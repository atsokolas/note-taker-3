# Noeis on Omarchy · December 12, 2026

## Local scope

Based on Noeis `fc845e50`. The Omarchy plugin builds on the unpublished panel
changes from #673 and the web app adapts the window behavior from #760.
The native reader lives in the separate Nightstand repository inside Try Omarchy.
No change to server APIs, browser extensions, user keybindings or account permissions.

## Behavior to verify

- Open the Noeis panel. Keys 1 through 9 correspond to Home, Library, Books,
  Think, Wiki, Editions, Judgment, Museum and Work in the reader. A compatible
  launcher opens each destination in the existing app. Older launchers and deep
  links use the web app. Notes, Wiki pages and views retain the shell reader.
- Return to a source with a saved place. A named highlight should take priority.
  The native reader fetches highlights separately, matches surrounding text,
  and ignores late resume responses after a manual move. Opening a piece alone
  should leave its previous place untouched.
- The evening reminder keeps its previous default. The optional morning passage
  is **off by default** because a notification can expose private text. When
  enabled and connected, use the first daily sample with both an article ID
  and a highlight ID and at least eight words. Clip preview text to 280
  characters. Empty, failed, disconnected and ineligible samples stay silent.
- Start a note, then open a second document. The first stays active until
  Enter or Escape. Sign out mid-note and verify a private local recovery file,
  an empty signed-out reader and no replay under a different connection.
- In a native window, a valid Omarchy palette and `window=clear` allow the
  wallpaper through plain margins. The sheet stays opaque. A selected painting
  or sky takes priority. Reload, check the query string, and reopen without the
  clear hint to confirm ordinary browser behavior.

## Evidence

- `node scripts/omarchy_plugin.test.js` passed with GNU sed. The suite checks
  routing, fallback launchers, stale notifications, passage selection, setup
  idempotence and file handling in temporary homes.
- 113 tests passed across 11 UI suites. The optimized web build passed.
  Chromium at 1440 and 430 px and WebKit at 1320 px exercised the local build
  against fixtures. The launch hint survived reload, the address fragment
  cleared, the query remained, and the reader kept an opaque sheet with no
  horizontal overflow. G H, G O, G B, Linux shortcut labels, the hidden
  duplicate navigation and the painting override passed.
- Installed plugin 1.1.0 validated in Try Omarchy. Its tracked files matched
  the local plugin. The panel opened and closed and the shell registered its
  Noeis commands.
- Nightstand 0.7.0-2 for aarch64 at `65d5300` passed all 33 Qt tests in the
  package build. In the running VM, two synthetic Markdown files confirmed
  deferred handoff, Escape, immediate typing in a second note, sign-out,
  recovery of the exact unsent text with mode 0600, and a separate empty
  signed-out cache. The old cache was left intact. Its outbox held zero rows.
- A second isolated run used the installed executable and a loopback endpoint.
  The plugin opened Books and returned to Nightstand in the same process.
  The offline profile logged a fontconfig warning. No private source or
  highlight was sent as part of the tests.

## Release boundary

The desktop launcher and plugin use `~/.local/bin/nightstand`. The system
package and bare terminal command still resolve to 0.6.1. The native web
rooms have their own site sign-in. The new reader cache is per desktop
connection, so reconnecting starts fresh. Sync before disconnecting.

The web build was tested locally. The hosted web app, live account sync and
scheduled delivery were outside the verification run. The [marketplace review](https://github.com/omacom/omarchy-plugin-marketplace/issues/12254)
confirmed publication of the previous snapshot. Merging plugin changes into
main publishes the new version to the plugin repository. Marketplace verification
applies only to the reviewed snapshot.
