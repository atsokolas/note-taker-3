# First reads in Library and Editions

December 12, 2026

## What to measure

Use the same signed-in browser, window, selected shelf and stand view on both deployments. Record five hard reloads per screen. Start the clock at reload and stop when the first real title or cover is visible after the old one disappears. Confirm the number of rows and the first result. Time the front page separately from the Newsstand. Keep titles, query strings and account identifiers out of reports.

Compare these observations with API request timings in the same windows. Total is elapsed server time. Database duration sums overlapping waits and includes the browser account check. Auth reports that same check separately. Never add it twice. A hard reload keeps the signed-in session and can reuse a live server and database pool.

## Checks before release

- Fresh Library starts with 12 sources. Scroll toward the end for 40 more, then use More sources. Verify stable ordering, no duplicates and late marks on earlier rows. While a save is refreshing the first page, request the next page. Confirm the new first row is present and a failed retry remains on the same collection.
- Return from a deep position. Verify focus, preview, and scroll. Search for a title beyond the initial rows. Check the Nightstand time budget and offline response key. Test filing, Undo and opening a reader on a disposable account.
- Open the Newsstand. Verify each paper has its latest artwork and figure, including a paper with older dates. The 30 visible back issues get labels. Ties on the final date can carry extra labels. Only the selected magazine needs its findings. Switch display while an unsaved brief is open and check its title. Exercise the single-paper run, follow-ups, power filters and a direct issue link.
- Compare the new responses to the full stand for the same user, paper order, issue IDs, unread counts and current findings. Up to 500 issue dates remain available for navigation, recency and resume. The full run and power filters retain filing history. The new compact responses do not trim stored history. Mongo still reads enough item fields to check whether each arrival is eligible.
- Check account switching and a write during a delayed read. No previous account's rows should appear. Test a saved link, an external source, agent notes and optional Keep on fixtures. Confirm no source is opened by just seeing its cover.
- Inspect Home, Books, Think and its indexes, Wiki, Judgment, Museum, Work, Connections and Settings. Check Wiki changes across two users with quiet pages, compressed revisions and private attribution. The same 12 most recent eligible pages and 20 revisions per page are inspected. The revision model decodes the qualifying snapshots.
- Compare production web and API revisions. Confirm anonymous data requests are rejected before reporting a release as live.
