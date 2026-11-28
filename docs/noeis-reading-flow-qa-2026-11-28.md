# Noeis reading flow QA

## Release and scope

The consent layout and direct Wiki route fixes shipped in [PR 723](https://github.com/atsokolas/note-taker-3/pull/723). Vercel reported merge commit `516596e04c9d902dea43c8458d425213cd19c196` ready and serving `www.noeis.io`. The two Wiki routes returned HTTP 200 without an edge redirect. The deployed screens were checked with isolated account data and a simulated consent request.

The reading flow is a separate implementation on `codex/noeis-reading-flow`. It uses the current reading-state, Notebook, and Wiki APIs. Home shows Resume for a saved continuation returned by the reading-room API. The forming thread previews its first two saved passages and links to the full thread. A saved highlight carries both its article ID and its highlight ID into Notebook and Wiki.

## Browser checks

Run on Chromium at 1440 and 320 pixels and WebKit at 1320 and 430 pixels. Use a fresh account and isolated MongoDB. Seed a readable article with the same sentence in two distant paragraphs, a distinct saved highlight for each occurrence, a saved reading position, and a note that already quotes the first occurrence.

1. At Home, follow Resume and confirm the saved paragraph is visible. Browse Library. On phone, open Rooms and the shelf picker. Verify the other rooms and shelves are reachable.
2. Search for the article. Open it from row metadata. Go back and verify the query and row are restored. Reopen from the title. Confirm article actions can be disclosed.
3. Activate the second highlight and choose Quote in a note. Append to the note that already quotes the first. Reload and verify both saved blocks. Follow the second quote's link and confirm focus and viewport position land on the second occurrence. Reload the article and confirm the same result.
4. From the second highlight, choose Use in a private Wiki draft. Confirm the stored status is draft, the visibility is private, and the source ref contains the article and exact highlight IDs. Reload the Wiki page, verify the quote and its citation, follow it, and reload the article again. Verify the same marked occurrence receives focus.
5. Check that each screen fits the viewport. Check the Search label for overlap and test the Library return and passage links with reduced motion enabled.

If a previously saved highlight cannot be located unambiguously in the current article, show the stored quotation and explain that the exact location could not be confirmed.

## Local gates

Use Node 22.23.4. The production UI build is `npm --prefix note-taker-ui run build`. The scoped UI regression run covers Home, the masthead, the Library collection and shelf, reader and passage controls, Notebook entry and quote rendering, exact highlight placement, and Wiki reference rendering.
