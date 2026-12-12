# Noeis design review · December 11, 2026

The working design opens on a reader’s own place in a book or article. A red bookmark carries that position into the navigation. The illustrations make indexes recognizable, then give the page back to the text when the reader opens a document.

## What changed

- **Appearance.** The initial paint, browser defaults, and account schema agree on light paper with no landscape. The new dark palette uses deep blue paper. Explicit themes, system mode, and saved paintings remain selectable. Paintings sit outside the page. No migration rewrites saved preferences.
- **Illustration.** The original `public/public-site/archipelago.svg` uses one engraving of a book and shoreline with a daytime sky and a lighthouse at night. The original `src/assets/plates.svg` gives section headings ten small prints. Both are local assets. The iPhone sign-in view draws its own sailboat.
- **Navigation.** Wider layouts show the primary rooms. Smaller ones use a single labeled disclosure with all nine destinations. Secondary links move under More. Keyboard help scrolls within its dialog and returns focus on dismissal.
- **Reading.** Home shows progress from a saved position and a link to resume. A new reader can save a source. Library puts search and preview together. Books pairs an illustrated cover with the reader’s last mark. The article reader keeps saved highlights legible at night.
- **Writing and decisions.** Think places the mobile shelf next to its control and closes it on selection. The notebook, ideas, questions, Wiki, Judgment, Editions, Museum, and Work share typography and section markers. Documents retain their own editing, citation, and sharing controls.
- **Supporting screens.** Updated settings, connections, reports, public pages, onboarding, authentication, and capture. Public Examples now shares one renderer between the app and static HTML. This replaces two legacy stylesheets. Analytics uses theme colors and proportional bars, including empty days.

## Books and Editions

A cover should help someone recognize a book. A passage should help them remember why they put a mark there. The shelf uses twelve original illustrations with seven combinations of cloth and foil per design. The same cover appears in the book. A ribbon follows the selection, and the preview opens at the last marked page when available. BookCover replaces the spine-only artwork on the shelf and repeats the design above the book notes.

Editions follows a question over time. The front page leads with a finding from the existing selection logic. Newsstand lays out the different papers. Follow-ups links the question in one issue to the answer in the next and leaves unresolved questions visible. A reader can inspect the passage behind a claim, keep a thought private and return to the issue. EditionPrint supplies the cover art for the new layouts. Six original scenes vary in light and detail from issue to issue.

EditionPress replaces the introductory empty page with a working paper form and a fictional issue that opens to its evidence. The existing edition profile API stores the title, frequency and sections. A saved brief can be reopened after the first issue arrives. The reader gives that brief to an agent and schedules recurring work there. Creating a paper sends nothing to an agent. No external scheduled job or research was run during review.

### Source reading and cover production

Noeis draws the artwork locally with SVG. The book title selects a motif and palette. The paper title gives each publication a consistent landscape, with details indexed to the issue number. Whole-word matching and a deterministic fallback keep the artwork independent of model choice. A shared coverArt function replaces two independent title lookups. Each normalized title shapes the composition and places a series of flecks in the illustration. Titles can share a subject and inks while changing the drawing. The same normalized title and issue reproduce the same print. Long book subtitles may appear only in the book heading. The standalone Print-room.html preview runs these same two components. Test it with new titles, then change the issue and return. The preview made no network requests under Chromium or WebKit at the four widths checked.

The newspaper and magazine use the same short agent line after a source. Prefer the agent’s reason, then a distinct sentence from the finding, editorial note or limitation. The filing contract requires a finding. No new text is invented for an older link. The saved brief asks for a reason with every link.

Open the headline or the source in either layout to read in Noeis. GET /api/editions/:id/items/:itemId/read checks the owner and works from the filed URL. It prefers existing Library text. Otherwise it uses the same guarded extractor as an explicit save. The reader can mark a finding opened, but the read endpoint does not write a Library record. Keep in Library uses the existing save operation. It reuses saved text, fetches missing text afresh and can fill a bare link without overwriting an existing article or its notes. Later still explicitly saves and places a source on the nightstand. Public shares remain frozen and do not acquire a private Library action.

- Open both layouts, read the agent text and inspect the article, close without saving, then reload. The isolated demo recorded zero saves. Explicitly keeping one fictional article issued one save, and the article and its Library link remained available after reload. Chromium at 1440, 430 and 390 px, plus WebKit at 1320 px, passed the final readback. A simulated 422 at 1440, 430 and 1320 px exposed the original and retry controls. Retry restored a verified passage without saving.
- The local demo substitutes 24 fictional source documents for publisher fetches. The guarded extractor also returned readable text from two live public Noeis guides. Third-party availability varies by publisher. Paywalls, inaccessible pages and script-rendered text can limit the preview. The server route, extraction and public URL checks passed 111 tests in three suites under `tmp/test-receipts/1797040874181-1af23d/`. Fourteen light and dark browser checks returned no failures under the selected accessibility rules.
- New tests in BookCover.test.jsx and EditionPrint.test.jsx cover the title and issue choices. They check repeatability, subject matching and 100 variations on a single topic, including a separate pair of titles that previously produced identical artwork.

### Checks for this pass

- In the isolated demo, create a paper, refresh and open its brief. A local profile creation returned 201 and persisted. The demo has ten fictional issues across three papers. The gallery also uses simulated responses so it can show first use alongside a populated account.
- Switch books, open the saved page and return to the shelf. Check the selected title, passage, ribbon and cover. The seven sample books rendered in light, dark, and Omarchy with a landscape. No cover title overflow was measured. Chromium at 430 and 1440 px and WebKit at 1320 px passed the selection and return checks.
- Open the saved brief again, browse a cover and open the whole issue, then follow an answer to its destination. Those paths worked through the optimized app and local API at 430 and 1440 px. The sample public snapshot omitted the private thought and saved passage control.
- Review the 19 issue and paper states at 430, 1320 and 1440 px. Check the contrast of the issue scale, status labels, keyboard hints and source credits. The first contrast run flagged these. The updated styles passed the selected axe rules on the affected screens. The book checks covered four views at four width and theme combinations.
- The focused gallery, `Books-and-Editions.html`, offers 24 screens and states in 104 captures including previous versions. Open a capture to switch layouts. The full gallery and PDF include all 24. Local browser verification covered both gallery layouts in Chromium and WebKit.
- The focused reading suites passed 201 tests across 13 files. The full web receipt is `tmp/test-receipts/1797040897948-a56edf/receipt.json`. Test diagnostics include a DOM simulator limitation for scrolling and asynchronous React updates.

## Verification and repeatable checks

Use an isolated development account with saved articles, an intermediate reading position, books with marks, a notebook entry, and Work tasks. Work needs a transaction-capable MongoDB replica set. Use synthetic content for sharing tests. Never use a real account for the local sample gallery.

| Area | Exercise | Evidence |
| --- | --- | --- |
| Page widths | Visit the main indexes, articles, books, notebook, public reading pages, settings and sign-in. Check for clipped text, dead controls, or sideways document scrolling. | Chromium at 1440 and 430 px, WebKit at 1320 px, additional 320 px checks. No document overflow recorded on the sampled routes. |
| Navigation | Test the room switcher, outside click, Escape, search, account and More menus. Open help with the question mark, scroll to its final row, tab to Close and press Escape. | Browser checks covered 12 widths from 320 to 1440 px. Help focus and scrolling passed at 430, 1320 and 1440 px. |
| Reading | Verify the saved percentage, search for a title, open the result, select a second book and open its preview. | The sample position displayed 32%. Search opened the selected article. Choosing another cover updated the passage and linked to the book. |
| Writing and Work | Select an idea through the phone shelf. Change a sample title, reload, restore the original and reload. Open Today with a previously saved task. | Two title saves survived reload. Work loaded notes and actions from a local single-node replica set. |
| Color and appearance | Switch to Dark, reload, then switch back to Light and reload. Try a saved Omarchy landscape. | Both preference writes returned HTTP 200. Chromium and WebKit rendered the two skies. The landscape stayed outside the content. |
| Accessibility | Check contrast, names, labels, hidden focus, nested controls, scrollable regions, image alternatives and ARIA values. | Selected axe rules ran on 30 distinct light views and 14 dark views. The Wiki sidebar and citations failed light-mode contrast initially and passed after the fix. The checks cover sampled states only. |
| Capture and mobile | Save a sample from Chrome. Build the iOS app and extensions. Inspect native sign-in in both appearances. | Chrome smoke passed with 23 simulated API calls. The simulator build succeeded. Native sign-in rendered in a temporary iPhone 17 Pro simulator. Safari popup layouts rendered in WebKit with extension scripts disabled. |

## Appearance and gallery follow-up

- Open Settings → Appearance or use the half-moon control in the web navigation. Theme and Background come first. Follow the device or pick one of 14 palettes. Background offers a plain page, 13 paintings, or 8 skies in 5 styles each. Reading size, list spacing and motion remain separate. The native iPhone app continues to use system light and dark.
- At 320 × 568, 430 × 900, 667 × 375, 1320 × 950 (WebKit) and 1440 × 960, preview a painting and cancel, select Nord, choose Coast in Woodblock, save and reload, then select The Great Wave. Check the saved values through the isolated settings API, restore defaults and reload. These checks passed. The picker and preview remained accessible at the narrow sizes. The sample account was restored.
- To reproduce the preview race, delay the theme PUT, preview a sky and then release the response. The prior implementation cleared the artwork. Both the development and optimized builds now retain the selected sky until cancellation or confirmation. The final optimized build passed the full persistence sequence at 430, 1320 and 1440 px.
- The gallery opens with an overview. Search, section filters, arrow keys, zoom, original images and alternate renditions are available. The filter lists 138 phone captures. The PDF pairs desktop and mobile when available and includes every numbered entry across 39 pages. At 320–1440 px the gallery had no document overflow in Chromium and WebKit.
- Additional screens use synthetic responses, including authorization, reporting, sharing and private detail views. Nine native room and detail previews used an offline copy in a temporary iPhone simulator with a fixture selected at launch. No external consent was granted. The native Wiki source count was corrected for the singular case and the app and extensions built for the simulator.

## Boundaries

The gallery is a local record of the design review. The gallery contains 154 screens and interface states across 429 distinct captures, including sample data, before views, and alternate appearances. Some screens inherit the common design without a page-specific rewrite. Analytics used a simulated response. The public share checks used local fixtures. The review does not establish behavior for every permission, error, data volume, or third-party account. Real native authentication, VoiceOver, physical devices, and installed Safari extension behavior still need hands-on review.

For the next review, use one real question to judge whether a later issue makes it easy to understand what changed, locate its source and see what remains open.

## Final checks

- The full web suite passed 3,548 tests in 397 files on Node 22.23.4. A run across midnight UTC exposed three date assumptions in WorkActions. The fixture now uses the planner’s local day. All 22 tests in that file passed separately in America/Chicago and UTC. Production calendar logic was unchanged.
- The full suite still logged duplicate React keys, asynchronous test updates and simulated request errors. A passing run does not clear those diagnostics.
- The targeted server settings file passed. The optimized web build compiled, and the built app displayed the correct sample position, seven illustrated covers and a saved Work action. The iOS simulator build, extension smoke and whitespace check also passed.
- All 429 local gallery images decoded in the browser. The gallery supports size and appearance changes, arrow-key navigation and opening each full-resolution capture.

## Release checks · December 12

- Reopen an item whose Library record contains only a link. When the publisher returns text, close without saving and confirm the link is unchanged. Reopen and choose Keep. Verify that the existing Library entry gains the body and keeps its notes. Repeat from Power through. The reader and route tests cover the empty link, concurrent saves, and a previously readable article.
- Chrome 1.5.3 passed simulated capture checks in both appearances. The unsigned iPhone archive contains the Share and Safari extensions. The Safari editor now holds the note and tags through a failed save and marks the passage after a successful retry. Six WebKit checks at 320, 350 and 430 px exercised the packaged resources with a simulated extension bridge. Store distribution and physical devices require separate verification.
