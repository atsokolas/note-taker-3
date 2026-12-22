# Reading, This evening and My questions

Use an isolated test account. This change reads article placements, reading positions, writer ribbons, and question references. It saves manual order and declined writer invitations on the account. A closed article remains in Library.

## Selection

- Reading now and Up next each keep a separate order. New arrivals follow the ranked items, most recently visited first in Reading now and oldest choice first in Up next. Only visible items count. When the first article leaves, the next one takes its place.
- Home leads with the first item in Reading now, falling back to Up next. With a saved order, My order pairs it with the first remaining Up next item regardless of length. Choosing a time limit filters that second slot by the remaining minutes without changing either list. With no saved order, the initial time limit is 20 minutes. An empty queue leaves the second slot empty.
- Reading omits hidden, archived, debug and finished sources. A writer has one ribbon. Choosing a different essay changes the ribbon, preserving earlier paragraph positions. A second deliberate save from the same site can offer a collection. Sites already collected or declined stay quiet.
- An explicit choice takes precedence over previous reading progress. The next saved paragraph brings the article back to Reading now. Moving to Inbox starts a new 30-day window, including for older articles.
- Inbox holds recent undecided material. Archive moves an item to Underneath. The 30-day window only applies to undecided arrivals. The clock never advances a writer.
- Questions show sources linked through saved passages, blocks or highlights. Questions without a match still open in the same editor.

## Browser checks

1. With no saved items, paste an essay. Confirm it appears in Inbox. Paste a writer’s homepage and verify the library reuses existing copies and places. Check an unavailable archive gives a recoverable message.
2. Open a long article, scroll beyond the first screen, and note the first visible paragraph. Leave and sign in again in a new browser context at a different width. Resume from Reading or Home. Repeat leaving immediately after scrolling. A direct highlight link should take precedence.
3. Switch the time menu between 10 and 20 minutes with seven minutes remaining and a 12-minute piece chosen. Use Up next on Home and the two links under Reading in the Library sidebar. Check both from Kept and from an open article. On narrow screens open the shelf menu first. Reload each section and confirm the selected link is still highlighted. Swap the second suggestion and verify the order in Library is unchanged.
4. Reorder Up next by dragging and by keyboard. Expand Contents and open the full essay list. Finish the current essay and verify the ribbon moves once. Reload after each action.
5. Choose Add to Up next and Archive on different Inbox rows. Check the first in Up next, the second in Underneath and both in All sources. Check the fading treatment at four weeks and the archive after day 30.
6. In Think, open Add a thought, write, leave and reopen. Confirm the note survived and each source opens the correct article. Check a second account cannot read those links or order another person’s articles.
7. Check 1440, 1320 and 430 pixel widths for clipped paste text, covers, order controls, and horizontal overflow. Repeat on a physical iPad with touch and Safari when available.

8. From the reader header or bottom bar, move a partly read article to Up next just after scrolling. Follow the sidebar link immediately, then reload. Check the article appears once and resumes at the saved paragraph. Move it to Inbox, then choose Reading now without scrolling.
9. Choose Move on a search result and its preview. Verify the horizontal choices stay in view near each screen edge. Check arrow keys, Escape, an outside tap and scrolling. Keep the reader closed. Reload and verify the chosen list appears on the row. Check the same choice from Home and My questions. A move on a writer applies to the current essay and preserves its place in the sequence.

10. Drag a title or its grip from Up next and Inbox to Reading now, including when the destination is empty. Check the blue rule, reload and confirm the article is first. Drag onto the Up next heading to put a piece first, or onto a queued title to reorder. Escape and dropping outside a list must leave the order alone. Try the sidebar Reading target from All sources, and check that books can still be filed into folders.

11. Move a book and a partly read essay up and down in Reading now, then reorder a writer in Up next. Reload and verify the first items on Home. Read further in a lower article and verify it keeps its position. Check a failed save restores the server order. Try My order with a long essay, set a time limit, and return to My order.

12. From Home, drag an Also reading title onto the featured Reading now title. Escape should cancel without saving. Select Reorder to see both complete lists together without featured titles. Drag a writer to the top of Up next, then choose Done. Confirm both first titles after reloading Home and opening Library. Check the grip’s Up and Down buttons, a failed save and touch dragging at phone width. Opening Reorder alone should make no request.

13. On Home with Reorder closed, drag a partly read Up next title onto the featured Reading now title. Reverse the move and verify the same percentage survives reload. Test both directions with one article total. A temporary target should appear during a drag even when the destination is empty or offscreen. If the featured Up next title is lower in the queue, a drop on it still goes first. Escape should leave both lists unchanged. Check that the floating title stays on screen at phone width.

14. On Home, select Show another and change the reading time. Every queued article should appear exactly once, either featured or in the rows below Also reading. With Reading now empty, verify neither featured title repeats. Move a lower row onto Reading now and check the new lead after reload. Scroll to the last row and drag it onto the pinned Move to Reading now target. Test at phone width and confirm the destination stays under the pointer.

## Reorder request check

Use a local production UI build in Chromium with a disposable account. Compare the same workflow against commit 0715eb07. Supply deterministic lists of 4 and 200 articles in Up next. Count Reading API requests between moving the second article up one place and the new first row settling. Capture the first move after load and three more on each list. Verify the saved ID order and rendered titles after every move. On failure or a move between lists, refresh from the server.

On all eight trials the original UI sent one order write and fetched the entire Reading list. The changed UI sent one write and reused the displayed rows after success. The generated list responses were 429 and 17,967 bytes respectively. This measures network work only. It establishes no latency improvement on a physical device.

## Direct Home moves

With the local API, The Long Read on Chips kept its 55% progress after dragging it from the remaining queue into Reading now and back. Verified reload and Library readback in Chromium at 1440, 1320 and 430 pixels with simulated touch on the narrow layout. Escape cancelled without saving.

For a repeatable comparison, use Chromium at 1280 × 720 with production bundles, service workers disabled and a simulated Reading API. Start with a single Reading now title and a saved order of 4 or 200 twelve-minute articles. Move the second article into first place in Reading now. At a249659a open Reorder first. On the new Home scroll to the second title and drag directly to the pinned destination. Count article links with checkVisibility({ contentVisibilityAuto: true }) before dragging and count row getBoundingClientRect calls during the gesture.

Across three loads per size and build, all five titles were eligible for rendering in the small case. With 200 queued titles the browser deferred content for 166 of 201 rows, leaving 35 eligible compared with 201 in the previous Reorder view. All rows remain mounted. Row geometry reads were unchanged at 15 and 407 respectively. Each move wrote placement and order, then refreshed once. A separate 430-pixel check moved the final item in the 200-item queue. These counts do not establish a latency gain.

## Local evidence

With a disposable local account, Chromium saved both lists directly from Home at 1440, 1320 and 430 pixels. Each within-list drag produced one order write and no Reading refetch. Escape cancelled desktop drags without writing. Both first titles matched after reload and in Library. Phone checks used simulated touch. In the production bundle with a mocked Reading API and service workers disabled, four Home moves each at 4 and 200 queued titles made one order write per move.

Chromium rendered the three screens at all three widths. Separate browser sessions restored the same paragraph after moving from desktop to phone width and back. Real imports, dragging, declining the invitation, both Inbox decisions, Underneath retrieval, marking an essay read and a saved thought were exercised against a disposable Mongo replica set. The optimized UI build compiled successfully. Physical devices, production data, and outbound email were outside this run.

## Shared Up next

Home and Library use the same order. A pin reserves an item's current position during agent rearrangements. The reader can still move it, unpin it, or move it out of Up next. Undo reverses the latest pin or order edit, including one made by an agent. It survives reload. It does not reverse changing shelves, opening an article, or reading progress.

1. With four queued articles A, B, C and D, open Home → Edit. Pin B and choose Done.
2. On a regular Noeis MCP connection call `list_up_next`. Confirm B is pinned. Pass the returned version and only D's ID to `arrange_up_next`. The result should be D, B, A, C. Remaining titles retain their relative order. The equivalent CLI commands are `noeis up-next --json` and `noeis up-next arrange <id> --version <n>`.
3. Return to Home, then reload. Check the agent name, pinned title and Undo. Undo restores A, B, C, D and B stays pinned. If the first manual order is undone, Home returns to the time budget when Reading now has no saved order either.
4. On Library → Up next, move C up with the reorder menu. Check the agent sees A, C, B, D. Send the preceding version again. The API must return 409 and leave the queue intact. Undo the latest change, then check a second undo cannot replay it.
5. Read access permits inspecting Up next. Writing requires agent-write. Agents cannot change pins, undo a different connection's edit or use the full reader endpoint. The restricted ChatGPT review profile keeps its existing tool list. The two new tools are available in the regular MCP server. Local CLI and stdio installs need updated packages.
6. Test readiness with the API and UI together. Up next writes now use POST /api/library/reading/up-next with the observed version. Reading now keeps PUT /api/library/reading/order. Refresh older open tabs after deployment.

Local replay used an optimized frontend, a disposable MongoDB database, fixture authentication and a real in-memory MCP connection to the local queue routes. Unrelated pages and account data were simulated. Chromium and WebKit passed at 1440, 1320 and 430 px, including the initial order, pin, agent change, return to Home, reload, Undo and Library reorder. Native Safari, installed agent connections and production accounts remain unverified.

## Reading list performance

Against d18c7de0, compare `readingList` with the same local MongoDB, account and clock in Node 22 on macOS arm64. Use 40 and 2,000 recent articles, each containing 600 repetitions of “word ”. Place every fifth article in Up next and the rest in the stream. Assign every fourth article to one feed. Stagger creation by one second. Alternate baseline and candidate order. Separate the first call from 25 warm pairs. Deep-compare every original response field, excluding only the new upNext metadata.

| Articles | First baseline / new (ms) | Warm median baseline / new (ms) | Warm p95 baseline / new (ms) |
| --- | ---: | ---: | ---: |
| 40 | 17.35 / 4.92 | 2.70 / 2.18 | 7.19 / 6.21 |
| 2,000 | 73.86 / 17.50 | 77.16 / 17.45 | 114.97 / 24.97 |

First calls share a running database, so they are not independent cold starts. The old aggregate joined folders for every article. The current reader fetches the owner's feed names once alongside the account and positions. This adds a small query on full lists without feeds. The agent queue skips folders, Inbox and unrelated articles. The Mongo route test checks feed query count, ownership and labels. These measurements cover the server function only. Network and browser rendering were outside the timer.
