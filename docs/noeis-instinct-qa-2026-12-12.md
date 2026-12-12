# Noeis field report follow-up · December 12, 2026

The December 11 report described a slow first visit, a misleading zero on Think, actions that felt unsaved and missing ways back. The changes below are local. No production records, proposed changes, sharing settings or agent schedules were changed.

## Reproduction and acceptance

| Surface | Test and expected result | Evidence |
| --- | --- | --- |
| Library → Passages | Enter via the shelf, reload, search, then force a failed request. Retry stays in Passages. A failure never looks like an empty shelf. Select across filters, including a passage under two tags. Each chosen id is processed once and failed deletions remain selected. | The live Safari shelf loaded on entry and reload. Its exact intermittent failure remains unconfirmed. The quoted Library error comes from the collection path. Regression tests cover the old `scope=passages` alias, failed pagination, the highlights endpoint and retry. |
| Think → Ideas | Withhold data and check that an unknown count never appears as zero. Return 537 ideas, show 50, load 50 more. Open one, use More → Delete idea, Undo, verify title and body and revisit the shelf. Also restore through Trash. | Browser check covers 537 → 536 → 537 and restored writing. Mongo tests cover ownership, Work isolation, saved links, ordinary reads, stale restores and editing boundaries. |
| Work | Hold the create response and press Enter twice. Confirm one POST, no early success and a receipt with destination after save. Delete from both the row and the open card. Exercise Undo and Deleted. | Browser test plus Work session and route tests for revision conflicts, retry, linked material and project deletion batches. |
| Navigation | Enter through a signed-in route on a cold cache, then move among rooms. Prefetch starts after paint, one code module at a time. Data saver, offline or a slow connection suppresses idle preparation. An accessible static loading state replaces the repeated opening message. | Module scheduling and route tests. Cold production timing remains open. |
| Reading map | Stall the naming provider. Check that map geometry and local names remain available and the request receives an abort signal after 350 ms. Inspect a dense map with eight coincident cluster centres and three gaps, then open the phone list. | Local service test and browser collision checks. The deadline covers naming alone. Real vector query and layout costs still need production timing. |
| Editions and Wiki | Exclude the dated acceptance profile pattern from normal lists, inbox, search and profile picker. Keep the original record and its direct link. Check zero, one and plural source counts. | Safari confirmed the acceptance paper. The reported missing space already appeared correctly as “A 2026 survey” in the inspected reading. No text rewrite. Tests cover exclusion and change wording. |
| Judgment | Choose already-shared views, open the ledger in a new tab and remove sharing from one fixture. Reopen while the full page is cached. | Public-only browser requests, including one unavailable entry. Server test verifies the ledger returns 404 immediately after revocation, even with a warm ordinary page cache. |
| Home | Look for a dated proposal and an unfinished book. On a simulated Sunday, open the weekly handoff link. When nothing qualifies the section disappears. | Route and UI tests plus desktop, tablet and phone browser checks. |

## What appears and why

- **Think** uses the existing compact summary with `desk=1`. Titles stand alone where possible. Only untitled entries need a preview, and only active Working entries need the last line. All rows count, while the first 50 render initially. An unavailable shelf gives a retry.
- **Passages** loads Wiki links once for the current result set, independently of the passage text. The highlights query sheds article bodies before expanding marks. Collection retry resumes the failed offset.
- **Map** retains the existing source count and evidence thresholds. The reader’s own words supply labels when model names fail or arrive too late. With too little material there is no map. Without evidence of a gap no gap is shown.
- **Home** shows at most one dated first-draft or maintenance proposal waiting at least 24 hours, choosing the oldest eligible age among up to 50 open candidates from the current reader. Archived pages are excluded. One unfinished book can return on the seventh day since its last mark. On the reader’s Sunday, completed handoffs in the trailing seven days link to `/away`, excluding cancelled items and Work task or note contexts. No qualifying item means no section. The review does not decide proposals or create a recurring edition.
- **Public ledger** replaces manual assembly of individual links with a single reading list. In Judgment, add a test to a dated view, review the sharing disclosure and explicitly share that page. Under Public judgment ledger, select up to five eligible pages and open the ledger. Selection alone never grants access. Each public read verifies current sharing and returns only the claim, date, test and public verdict labels and dates. Unavailable entries drop out. An all-unavailable list shows no content or copy action. Anyone holding a shared page link can also read its public Wiki page. No private claim was published in this investigation.

## Delete and Undo audit

The first two rows were exercised locally. The other rows are a scoped source audit. They describe the controls found in the named paths, without claiming exhaustive coverage of all clients. UI paths start at `note-taker-ui/src/`.

| Area | Recovery or risk | Relevant source |
| --- | --- | --- |
| Think | Move to Trash, Undo or restore later. Closing an idea retains its previous meaning. | `pages/ThinkNotes.jsx`, `server/routes/notebookRoutes.js` |
| Work | Individual tasks and questions can move to Deleted and return. Grouped project erasure has a separate lifecycle. | `work/WorkNotes.jsx`, `work/workSession.js`, `server/routes/workProjectDeletion.js` |
| Books | **High priority.** “Still reading it” clears the closing line and interview. BookDesk can report a successful reversal after an API failure. Preserve writing or warn before clearing it and confirm reversals against the saved result. | `pages/Books.jsx`, `components/reader/BookDesk.jsx`, `server/routes/import/bookRoutes.js` |
| Museum | Take it down removes the piece and can retire its public number immediately. Explain the consequence before removal. | `components/museum/PieceSheet.jsx`, `server/routes/museumRoutes.js` |
| Passages | Confirmed single and bulk deletes remove marks. No later restore found. The improved retry path retains failed selections only. | `components/library/LibraryHighlights.jsx`, `server/routes/highlightMutationRoutes.js` |
| Library sources | Reversing Keep changes placement. The separate whole-article delete endpoint removes the record and reading state. No general restore verified. | `pages/Library.jsx`, `server/routes/legacyContentRoutes.js` |
| Wiki | Confirmed Archive retains the page and creates a revision. Direct recovery of the page and its links remains unverified. | `components/wiki/WikiPageReadView.jsx`, `server/routes/wiki/pageEditRoutes.js` |
| Judgment | Set aside has short Undo and later Pick it back up. | `components/judgment/JudgmentView.jsx` |
| Editions | A set-aside finding supports Undo. The separate edition deletion route removes the issue and its share. | `components/editions/EditionFinding.jsx`, `server/routes/editionRoutes.js` |

## Local evidence

Validated the product code at `c0ea7d03` on top of `61c8c641`, including the new Editions startup changes.

- **API comparison** used a disposable local MongoDB and localhost HTTP. 537 titled ideas had 60 paragraph blocks each. After one warm-up per path, nine alternating reads returned all 537 rows each time. Compact took 321,017 uncompressed bytes and a 22.2 ms median. Desk took 84,200 bytes and 7.5 ms. The synthetic mix favours desk because all ideas have titles. The figures exclude production networking, authentication and browser rendering.
- **Tests** passed 705 tests in 48 selected UI suites and 33 selected server files, comprising 27 Node files and six Jest suites with 113 tests. No server receipt warnings. UI output retained ten React act messages and three Tippy warnings. Typecheck held its existing baseline, and the optimized build compiled successfully.
- **Browser** ran 18 checks against a local build with synthetic requests in Chromium at 1728 × 1050, 1366 × 900 and 430 × 932. The isolated configuration blocks external traffic and replaces manual reproduction with repeatable fixtures. It uses no production credentials.

Run the browser checks from the repository root.

```sh
cd note-taker-ui
GENERATE_SOURCEMAP=false npm run build
node_modules/.bin/playwright test -c e2e/instinct.config.js
```

Screenshots are local under `tmp/instinct-playwright/{desktop,tablet,phone}/`. The exact selected test commands are recorded in the local test receipts. For a new checkout, start with these focused checks and preview selectors with `--list`.

```sh
npm run test:server -- notebookRoutes.board.mongo.test workNoteRoutes.test.js homeRoutes.test readingMapService.test feedbackHighlightRoutes.singleHighlight editionRoutes.test editionRoutes.mongo.test wikiRoutes.casebookLeakage.test
npm run test:ui -- --runTestsByPath src/pages/ThinkNotes.firstPaint.test.jsx src/work/WorkNotes.test.jsx src/components/library/LibraryHighlights.test.jsx src/components/library/LibraryCollection.test.jsx src/pages/ReadingMap.test.jsx src/pages/Home.test.jsx src/pages/SharedJudgments.test.jsx --maxWorkers=2
npm run typecheck
```

## Release follow-up

After a separately authorized release, compare cold and returning signed-in Safari reads on the same account. Measure route entry to usable text and response duration separately. Record redacted paths and statuses for any failed shelf loads. Exercise delete and recovery only with disposable data. Verify the default Editions stand and proposed changes. Keep real evidence filing, proposal decisions and publication under the author’s control. A cross-product digest or scheduled Sunday mailing is outside this local change.
