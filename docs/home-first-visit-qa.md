# First visit on Home

## Product contract

A successful signup opens Home unless a safe internal destination is waiting. A previously shared wiki opens directly. Old /welcome links redirect to Home or the specified wiki page. No account is enrolled in a tour. The previous tour API remains available to older clients.

FirstReading replaces the Welcome wizard. An empty visible library gets six short-read headings from the existing cited starter catalog in the Home response. Each needs paragraphs and sources. Only the selection is saved. The list disappears if there are no matching pieces, leaving the paste field, Import and Browse Library. Reading now, Up next and Inbox take priority over a stale empty Home response. Existing libraries get no starter payload. No ranking or personalization is implied.

Import opens a dedicated page. A successful upload links to the first returned article and/or notebook entry. File recognition, deduplication and partial-success summaries belong to the existing import service. Think uses its normal idea form and article reference block during a tour started with a source. Starting a new idea is optional and opens the note for editing, ending the tour.

## Repeatable checks

Use a disposable MongoDB replica set for Work transactions and one new browser context per scenario. Test at 430, 1320 and 1440 CSS pixels. Use reduced motion and inspect for overflow.

1. Register without a return path. Confirm Home, a visible Import button linking to /library/import, no dialog and no automatic tour. Repeat with a shared link and with a blocked external return path.
2. Choose More reads, then one title. Confirm a single article opens with sources, a Library receipt and optional Show me around. Reload and verify the article persists and the receipt disappears.
3. On separate new accounts paste a URL, then prose containing a URL. Confirm the web page and the complete passage respectively. Simulate losing the response and retry the same draft. The original copy must remain intact.
4. Import server/fixtures/imports/kindle-my-clippings.txt and readwise-export.csv. Open the returned source, reload and inspect its quotes. Check the Kindle receipt mentions the unattached note. Repeat the import to verify no duplicate highlights. Try empty CSV and excessive upload size. Neither should claim new reading.
5. Import a plain text and a Markdown file. Follow Open note and reload in Think. Check the body. Validate Readwise with a rejected token, then a permitted test account. A failed sync after connection should let the user retry without pasting the token again.
6. Check the first paint and the account both use Omarchy with Winding road, painted. Choose Take a tour, switch to Nord, open Change wall and cancel. Escape closes the picker first. Reload and check that Nord and the road persist with the tour closed. A saved light theme or plain wall should stay as chosen.
7. Try the complete route through Appearance, Library, Think, Agents, Editions, Books, Wiki, Judgment, Work, Museum and Home. Use the map to jump, Back to revisit, and End tour or Escape to exit without any required writes. Finishing from the reader returns to that article. On a second visit, keep an idea in Think. Reload the note and follow its reference to the saved source.
8. In Agents, try By address and By instructions. Switch questions, check the clipboard payload, then open Connect an agent and inspect the initial Read permission. Stop before any authorization.
9. After adding a link in Library, check Inbox. Return to Home and confirm Import and Take a tour are still available alongside the reading list. Repeat with an established account. Check reading progress and the Library route while Home is loading. The starter shelf must stay out of the way.

## Local evidence

Chromium with isolated accounts, a local API and disposable MongoDB covered desktop, 1320px and phone-width rendering. Kindle, Readwise CSV, TXT, Markdown, a live web page, mixed prose and a linked notebook entry survived reloads. The optional 11-stop tour ran at all three widths. Switching theme, canceling the wall preview, jumping to Think, opening the agent setup and returning to a source from a new idea all worked. The browser clipboard was intercepted for the question copy test. No agent access was granted. Physical devices and production were not tested.

### Readwise account sample

With permission, the connected Readwise app returned six real highlights from one book. A browser test used separate fresh local accounts and a temporary MongoDB replica set for each import path. The CSV path used a Readwise-format file constructed in memory. The sync path grouped the same rows by book and supplied them through a local adapter at the Readwise HTTP boundary. Authentication at that boundary was simulated. The Noeis UI, routes, sync logic, database and subsequent reload were real.

| Path | First import | Verified in MongoDB | Second import |
| --- | --- | --- | --- |
| CSV | 1 book, 6 highlights | 6 texts and titles matched | 0 new, 6 duplicates |
| Sync with connector data | 1 book, 6 highlights | 6 texts, titles and external IDs matched | 0 new, 6 duplicates |

Each book opened after a reload and displayed a matching passage. The temporary database was stopped and removed. No personal text, account IDs or credentials are included here. The test covers the selected sample. Direct Readwise token login, live export pagination and a full archive remain unverified.

Three registrations per revision and two subsequent Home reloads per account in the development build, with identical browser settings, compared to 0ce575e4. Count API requests after registration through the first page plus 900 ms and for 1600 ms after Home on each reload. On the old flow choose Skip and visit Home before starting repeat measurements.

| Observation | Baseline | New |
| --- | --- | --- |
| First page | Welcome | Home |
| Starter pack requests per registration | 2 | 0 |
| Total API calls through initial page including auth and analytics | 8 | 11 |
| API calls per subsequent empty Home reload | 8 | 6 |

The first pages do different work. Home loads immediately and the separate Welcome step is gone. These counts do not establish a latency improvement.

Focused checks use the repository test receipt wrappers. The UI selection covers App, Register, appRoutes, Home, FirstReading, ImportReading, welcomeModel, TourManager, ThinkNotes.firstPaint, Settings, AccountSection, ArticleReader, LibraryHighlights, LibraryPasteLink, HighlightCard, readerState, ExtensionCaptureCard, ForkableWikis, SharedWikiPage, SharedWikiCollectionPage, themeCatalog, uiPreferences, semanticTheme, ThemePicker, WallWalk, uiSettings.work, ConnectionsAgents and Integrations. Run the production build in note-taker-ui. The server selection is below.

    npm run test:server -- authDiscoveryRoutes.marketingAttribution homeRoutes.test importRoutes.pasteLink.mongo importRoutes.exportFiles.mongo importRoutes.readwiseSync importRoutes.captureDoors services/uiState.test

Keep the cached Mongo binary available for the database tests. The oversized chunked upload check must return HTTP 413 with a smaller-batch suggestion, even while the client is still sending bytes.
