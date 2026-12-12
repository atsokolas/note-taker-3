# Noeis reading speed · December 12, 2026

Measure from activation to the requested text or working control. A placeholder and an unrelated heading both fail this test, however quickly they appear.

## Browser comparison

Use optimized builds served with compression, a clean browser context for each run, the same fictional reader and the same API fixtures. The reference release is `ccaafcf3`. The updated branch includes the cross-device settings change from #769. Keep the API origin and network profile identical within a comparison.

- Use Chromium at 430 × 900 with 4× CPU slowdown, 80 ms latency, 5 Mbps down and 1.5 Mbps up. Repeat each navigation three times and the sign-in click four times. Report medians. Confirm behavior separately at 1330 and 1440 px and in WebKit.
- Give the fixture API a 300 ms response delay. On a cold Home visit give the shelf 1,000 ms. Provide a real-looking saved position, a Library source with text and a newsstand containing an issue with three saved links. Use only disposable local data.
- Watch the first frame with a visible destination. Record the input on Sign in, the percentage and Resume link on Home, the first row and preview in Library, the lead headline in Editions and the first paragraph in the reader. Compare resource timings, successful requests, layout shifts and page errors alongside the visible result.
- For warm journeys start at Home, then tap Library, Home, Library, Editions and the lead story. For cold journeys enter each URL directly in a fresh context. Do not infer production API latency from these timings.

## Release checks

1. Open the public homepage. The live Wiki example, artwork, registration attribution and ordinary Sign in link must work. Modified clicks retain native new-tab behavior. Direct sign-in and private links must never display the public homepage. Check a saved dark theme and return through authentication to a deep link with its query and fragment intact.
2. Hold the Home shelf request open. Resume and Browse Library must work independently. Reopen Home and verify today’s last result is visible during refresh. Saving more progress, a day change, edits and sign-out invalidate the relevant snapshots.
3. Open Library and inspect the network before selecting a row. No full article request or visit timestamp should occur. Check body search through formatted text, highlight and thought selections, scroll restoration, filters, account changes, edits during refresh and slow highlights. Existing marks must be available before a selection can create a duplicate.
4. Open a current issue and an older issue directly. Delay the stand and check that a deliberate source read starts alongside the issue. Neither previewing a saved link nor hovering over a room should read a body. Verify agent text, close without saving, explicit Keep, failure and retry. Check both newspaper and magazine formats. Confirm another account’s saved article cannot supply text or availability.
5. Revisit Think and Wiki with delayed results, then change accounts during a pending response. Verify that cached rows stay scoped to one account and a local edit wins over a late list. Test a shared page without the private shell. Check that style and background controls still work and that returning from Work preserves its day.

## Commands

Run from the repository root with Node 22 and the locked dependencies.

```sh
npm run test:ui -- --maxWorkers=2
npm run test:server -- editionRoutes.test nightstand.mongo.test readableArticle.test articleReadingStateRoutes.mongo.test readingRoomRoutes.mongo.test
npm run typecheck
(cd note-taker-ui && CI=true npm run build)
```

## Cold Library follow-up

Check a foreground signed-in Chrome tab on `/library`. Time from the reload shortcut until the previous rows have disappeared and the first visible `button.library-source-title` returns. Verify its text and the 40 loaded rows on every pass without opening a source. Run seven hard reloads followed by five ordinary reloads. Both discard the in-memory page. A hard reload also bypasses cached assets, but DNS, connections and the application server may be warm. Record durations only. Compare the collection and shelves server timings for the same window separately.

The controlled comparison uses 40 fictional rows, a valid shelf response and 300 ms fixture latency. Use the same mobile conditions as above and fresh browser contexts. In three trials per optimized build the median visible title moved from 1,955 to 1,527 ms on the phone profile and 969 to 380 ms on unthrottled desktop. Local HTTP connection limits affect request ordering. These results isolate the browser change and exclude any database improvement.

- Expect one collection request for the current scope, order, visibility and restored page size. No full-article reads or return queue on the default catalogue. Check 70 saved rows, changing accounts, a write while loading, failed preparation and the next ordinary refresh.
- Browse pages request one extra row to decide whether to offer more. Keep exact totals on searches and the existing Nightstand URL for offline readers. Verify timestamp ties, full final pages, foreign folders and places, suppression and no visit updates with `nightstand.mongo.test`.
- Run the focused client suites for LibraryCollection, Library.agent, App, libraryRelevance, useLibraryRoom and authScopedSnapshotCache. Check the mixed view still shows its piles. Test a direct article link without loading a default collection and a return to the same position.

## Library startup and shelf navigation

Compare against `633198fb`. Alternate the two optimized builds in fresh contexts for five trials each at 100 and 300 ms of API delay. A fast response makes time spent waiting for the browser to display a ready page visible. Keep the first 40 titles, viewport, network and CPU settings identical. Record the first collection request, response end and first frame with a usable title separately.

- Check both a direct signed-in visit and a protected link through sign-in. Do not prepare the default list for a reader link, a mixed view or a search. Check the user and the exact filters on the first request after an account change.
- In `libraryRoomProjectionService.test.js`, use real MongoDB with a string account ID. Navigation reads the folder tree, folder totals and the Unfiled count in parallel. A screened folder adds one arrival query. Authentication is counted separately. Verify ownership, suppression, parked sources, missing folder values, ordering and the complete room and shelves responses for existing clients.
- Open Peek, send a source to Nightstand, undo and reload. File an unfiled source into a screened folder, then unfile it. Check the count and the shortcut after each successful change. A failed move keeps the old data. Check the picker and drag gesture.
- Inspect the optimized entry script for guide copy. Open a guide through the app and check author, first publication and modification dates against the publishing registry. Check the static guide separately.

## Editions first page

Use the compressed build from `12c68642` as the baseline. With three fictional papers and ten issues, run three cold navigations per device and destination under the browser conditions above. Stop at the lead headline, the requested issue title or the first source paragraph. Check the actual text on screen as well as request timing.

- A stand load makes one list request. A direct issue starts its own request during startup and can render before the list. Neither path contacts the publisher. Only entering the reader requests the source. Closing it makes no Keep or Later request. Check the agent note in both formats.
- Reopen the stand within a minute while holding its refresh pending. Expect the last successful stand immediately and one refresh. Cross an account change before consuming the prepared request and again before its response arrives. Neither may show the previous reader’s data.
- Mark a finding Seen in Power through and go back. Check that a new stand arrives immediately, including when a reader action overtakes the list. Open a dismissed item after navigating elsewhere and verify it stays dismissed. Reading alone leaves the Library catalogue warm.
- Run `editionRoutes.mongo.test` against real MongoDB. Include a second reader, a receipt outside the returned window, a filtered view and an absent item. Verify one receipt lookup across papers and one matching item on a read. Keep authentication and write checks separate.
- Repeat in signed-in Chrome on production with reloads of the stand and the issue overview only. Keep service duration, time to visible content and local browser measurements separate. Do not include reading history in timing reports.

## First reads in Library and Editions


### What to measure

Use the same signed-in browser, window, selected shelf and stand view on both deployments. Record five hard reloads per screen. Start the clock at reload and stop when the first real title or cover is visible after the old one disappears. Confirm the number of rows and the first result. Time the front page separately from the Newsstand. Keep titles, query strings and account identifiers out of reports.

Compare these observations with API request timings in the same windows. Total is elapsed server time. Database duration sums overlapping waits and includes the browser account check. Auth reports that same check separately. Never add it twice. A hard reload keeps the signed-in session and can reuse a live server and database pool.

### Checks before release

- Fresh Library starts with 12 sources. Scroll toward the end for 40 more, then use More sources. Verify stable ordering, no duplicates and late marks on earlier rows. While a save is refreshing the first page, request the next page. Confirm the new first row is present and a failed retry remains on the same collection.
- Return from a deep position. Verify focus, preview, and scroll. Search for a title beyond the initial rows. Check the Nightstand time budget and offline response key. Test filing, Undo and opening a reader on a disposable account.
- Open the Newsstand. Verify each paper has its latest artwork and figure, including a paper with older dates. The 30 visible back issues get labels. Ties on the final date can carry extra labels. Only the selected magazine needs its findings. Switch display while an unsaved brief is open and check its title. Exercise the single-paper run, follow-ups, power filters and a direct issue link.
- Compare the new responses to the full stand for the same user, paper order, issue IDs, unread counts and current findings. Up to 500 issue dates remain available for navigation, recency and resume. The full run and power filters retain filing history. The new compact responses do not trim stored history. Mongo still reads enough item fields to check whether each arrival is eligible.
- Check account switching and a write during a delayed read. No previous account's rows should appear. Test a saved link, an external source, agent notes and optional Keep on fixtures. Confirm no source is opened by just seeing its cover.
- Inspect Home, Books, Think and its indexes, Wiki, Judgment, Museum, Work, Connections and Settings. Check Wiki changes across two users with quiet pages, compressed revisions and private attribution. The same 12 most recent eligible pages and 20 revisions per page are inspected. The revision model decodes the qualifying snapshots.
- Compare production web and API revisions. Confirm anonymous data requests are rejected before reporting a release as live.

## First visible content

For the follow-up, compare the optimized UI to `190b4a66` with the same fictional returning account, a saved local appearance and completed onboarding. Start each route in a fresh context. Count application requests through network idle plus three seconds so delayed work is included. Record the primary response and the start of the background reads separately.

- On a normal Library, Editions, Think or Museum visit, look for the collection, covers, notebook or private wall before the storage and loop checks. Repeat with a stalled page and confirm those checks begin within three seconds of shell mount. Check a fresh account still gets onboarding and its appearance immediately.
- Give Museum the same 300 ms API delay and 55 ms asset delay on both builds. Alternate the order for six pairs. Confirm one private wall read per visit. On a public wall, check only the public wall is requested. Switch accounts mid-read and verify the new wall prevails.
- Open the same article with and without an explicit highlight or pull request. Use Enter on Article actions and Continue with this source. Check drafts survive closing and reopening. A subsequent plain article should start closed.
- Visit Sources, Agents, Activity and the queue link. Verify the agent count, no developer reads until opened, and exactly one initial read each for personal agents, entitlements, policy, approvals and handoffs. Reopen with a draft.
- Verify the command palette refreshes connector status when opened. Verify the closed guide makes no read. Resume at the server step and check another account cannot inherit the open guide. Change theme while settings are delayed and confirm a newer remote backdrop survives.
- Exercise Library paging, filing, Undo, search, Editions covers, issue notes and optional saving on disposable fixtures in Chromium and WebKit at 1440, 1330 and 430 pixels. Use the signed-in production account only for read-only navigations. Measure actual titles, covers, Wiki content and wall visibility on hard reload. Report live variation separately from controlled tests.

## Editions covers and history

- Compare against `02620643` with the same six fictional papers. Seed 6, 100 and 500 dated issues of twelve stories each, with four already opened per issue. Request covers with 30 back issues and a directory with a 500 issue limit. Compare parsed HTTP responses, then count the BSON bytes of the editions batches separately from the HTTP response. Time seven alternating reads per version without the size probe. The query still examines the items to calculate eligibility. Check story text never leaves Mongo in either index.
- In a clean tab, open a multi-paper Newsstand, then reload within one minute with the live response held. The printed rack should match, with one live covers request and no individual issue request. Inspect the tab copy for only the current cover details, visible back issue labels, dates, identifiers and counts. It must contain no credentials, story links, notes or findings. Release a changed or empty response and confirm it replaces the rack. A failed refresh should say so.
- Check expired, blocked and damaged storage. Open a selected magazine and a single-paper run. They need a fresh response. Open or save a story and confirm an older preview cannot reappear. Switch accounts in a second tab during the refresh and again during reader preference synchronization. Check the old account cannot paint a cover, replace a draft or clear the new account’s pending save.
- Compare the first visible cover in signed-in Chrome with the previous release, checking that all six appear. Record new-tab loads separately from same-tab reloads. Pair each group with server timings and report any difference between index latency and visible cover latency.
