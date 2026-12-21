# Library reader margin

The vertical rail measures the scrollable article body between the fixed header and the bottom controls. It excludes the title, summary, and material after the source. A piece that fits on one screen has no slider. Minutes use the existing 230 words per minute estimate. A position of 100% means the last line is in view. It does not change the reading list.

## Browser replay

Use a long saved article with several highlights, including a quote spanning inline links or emphasis. Check wide, tablet and phone layouts in both light and dark themes.

1. Drag the rail, then use Home and End with the slider focused. Check the first and last lines are clear of the controls. Check Top, Move and the return link where present.
2. Pause halfway for at least 1.2 seconds and reload. Expect the same paragraph. Also leave as a scroll ends. Check that opening an explicit passage still wins over automatic resume.
3. Select text, open the color picker and choose Sky. Check the toolbar clears the selection, the text stays put, and a single new marker appears after the server confirms the save. Click Undo and reload. The new mark should be gone. Existing marks must remain.
4. Press H on a new selection. Check the default ink, reload, then jump to that passage using its marker. Read fresh must hide marks and stops. Show my work must restore them.
5. Simulate a failed create. Check for a visible error and no phantom marker. A failed undo must leave the saved mark intact.

Local Chromium on macOS passed the drag, remembered paragraph after reload, marker jump, keyboard endpoints, Sky, Undo, failed create, H and Read fresh checks at 1440, 1320 and 430 pixels wide with reduced motion and a fixture API. The fixture used a real DOM range for selection. Native touch handles, Safari and live account writes remain unverified.

## Scroll work

From the repository root, run the regression checks with

```sh
npm run test:ui -- --runTestsByPath src/components/reader/useArticleReadingPlace.test.jsx src/components/reader/ReadingRail.test.jsx --maxWorkers=2
```

The test advances 24 active scroll frames by 17 ms each, rewrites a paragraph during the scroll and pauses for a save. It checks zero canonical snapshots during motion, one on settle and one write with the correct final source text. It also covers detachment before the timer fires.

For the size comparison, baseline 90464ec2 and the candidate used the same hook fixture on Node 22.22.3 arm64, Jest and jsdom. Each paragraph had a numeric index and the same 24 words of prose. Each of three consecutive runs visited 24 equally spaced positions ending at the last, penultimate and third-to-last paragraph respectively. Each run flushed once and verified the exact saved paragraph. The first open was measured separately and used one snapshot in both versions.

| Paragraphs | Full snapshots per scroll before → after | Before, ms | After, ms |
| --- | --- | --- | --- |
| 40 | 25 → 1 | 90, 81, 81 | 8, 7, 4 |
| 400 | 25 → 1 | 838, 858, 913 | 33, 32, 33 |

These are elapsed times for the hook with a simulated scroll clock and stubbed storage. The work counts are the regression target. Browser frame rates and device latency were not measured.

## Page margin and Resume

1. In the Omarchy theme with a landscape backdrop, open Library at 1920, 1320 and 430 px wide by 900 px tall. The rail, markers and label must fit between the end of the prose and the edge of the page. On phones the percentage lives with the bottom controls. Resize while reading and check a short piece has no progress label.
2. Use Resume on a long source with a saved paragraph around two thirds through. Delay the article response by 320 ms and reading state by 450 ms. From the click, sample the saved paragraph's bounds on each animation frame where the article text exists. Check that the first frame already shows that paragraph, and that only one reading-state request starts alongside the article.
3. Delay the highlight response to 650 ms and load additional content above the text. Check the paragraph, focus and marker survive. Scroll immediately on a second run and confirm the reader relinquishes control. Check that a direct highlight or passage link takes priority.
4. Leave the reading-state request pending. The article should open at the beginning after the three-second limit without making a second request or writing a new place. Repeat while switching articles and check that no late response moves the new article.

The optimized local builds used a fixture API, seven highlights, reduced motion and Playwright on macOS arm64. Chromium desktop timings below measure click to first frame with the saved paragraph visible. The fixture delays are simulated. Live account and Safari timings remain unmeasured.

| 1920 px, three opens | Time to paragraph (ms) | Frames showing the wrong part | Right edge of label (px) |
| --- | --- | --- | --- |
| 93d81552 | 846, 820, 825 | 31, 31, 30 | 1900 |
| Page margin and parallel Resume | 502, 489, 486 | 0, 0, 0 | 1630 |

The page ended at 1650 px. At 1320 px the label ended 20 px inside the page. At 430 px the text ended at 394 px and the controls occupied the remaining 28 px of the page. The hook tests cover concurrent loading, request failure, cancellation, one source snapshot per successful Resume and no write on arrival.

Across five opens each in Chromium and WebKit (three desktop, one tablet and one phone), the first frame with article text showed the saved paragraph. Its top moved at most one pixel over the next 0.6 seconds, including WebKit with highlights delayed to 650 ms. These checks used the compiled app with local responses.

## Restoring saved highlights

Run the work-count and matching checks from the repository root.

```sh
npm run test:ui -- --runTestsByPath src/utils/highlightMarkup.test.js src/utils/articlePassageAnchor.test.js src/components/reader/readerDelights.test.jsx src/components/ArticleReader.test.jsx --maxWorkers=2
```

A render with 200 highlights should walk the article text once, including when some saved positions are missing or stale. Verify repeated quotes against the surrounding words. A focused link to a genuinely ambiguous quote should leave it unmarked. Overlap keeps the first highlight's ink, including when a later selection extends on either side of it. Check that splitting a quote across emphasis or a link preserves the original text and the highlight ID on each fragment.

The browser comparison used optimized builds against `12687317` on macOS arm64. Playwright ran the two compiled renderers with identical local inputs in alternating order. Generate HTML paragraphs of about 195 characters with an inline emphasis and a unique numbered quote. Space the quotes evenly, saving each quote with its text offset and 30 characters of context on each side. For the stale case shift every fifth offset back three characters. For overlap replace the last quote with the first under a different ID. Require identical output HTML on every render.

| Chromium fixture | Text walks before → after | Locate and wrap, ms before → after | Full HTML render, ms before → after |
| --- | --- | --- | --- |
| 60 paragraphs, 12 highlights | 24 → 1 | 0.579 → 0.032 | 0.96 → 0.41 |
| 400 paragraphs, 100 highlights | 200 → 1 | 31.20 → 0.262 | 33.65 → 2.62 |
| 400 paragraphs, 100 with overlap | 200 → 1 | 31.31 → 0.275 | 33.63 → 2.50 |
| 1,200 paragraphs, 200 highlights | 400 → 1 | 177.57 → 0.617 | 184.37 → 7.25 |
| 1,200 paragraphs, 200 with 20% stale | 400 → 1 | 177.03 → 2.15 | 183.73 → 8.62 |

Times are medians of four paired batch averages after one warm-up pair. Use 40, 8 and 3 renders per batch for 60, 400 and 1,200 paragraphs respectively. The full HTML render includes sanitization and serialization. Both timings exclude loading the source, React updates, reading-position restoration and browser paint. Use the text walk count as the regression check. Wall times depend on the device.

For the Library Resume check, use the same long fixture with local responses and measure from the click to the first animation frame containing highlight markup. After one warm-up pair, the median of five paired opens with 200 highlights fell from 379 to 199 ms in Chromium and from 465 to 158 ms in WebKit. The saved paragraph can appear earlier than the highlights. On the seven-highlight fixture with the original simulated network delays, this measure stayed essentially flat at 486 to 485 ms in Chromium and 471 ms in both WebKit runs. These results cover the local build with fixture data.

## Resume and selection after #812

Compare optimized builds against `47e7789e` at 1920 × 900. Use the numbered paragraphs above with the saved sentence at 65% through the article. Open it from Library six times per case, returning to the shelf between opens. Keep the first open for layout checks. Report the median of the next five, timed from click to the first sampled animation frame with the saved paragraph in view. The short article uses seven highlights and simulated delays of 320 ms for the article and 450 ms for the place. The longer articles use local responses without added delay.

| Fixture | Chromium before → after (ms) | WebKit before → after (ms) |
| --- | ---: | ---: |
| Short, immediate click | 489 → 465 | 473 → 465 |
| Short, 120 ms between pointer down and release | 473 → 344 | 474 → 341 |
| 400 paragraphs, 100 highlights | 67 → 49 | 70 → 51 |
| 1,200 paragraphs, 200 highlights | 142 → 76 | 166 → 100 |

The 120 ms press is excluded from both click timings. Starting the position lookup on press let it overlap the gesture. The server delays were unchanged. Check for exactly one reading-state GET and one article GET per open. Cancel a press and check that the article GET never starts. Pressing another source, changing session, saving progress or waiting three seconds must prevent reuse of the earlier lookup. Verify that books, writer lists and modified clicks keep their original destinations.

For the first medium open, let the italic font load on demand. In WebKit the original build sampled one frame with the saved paragraph above the viewport. Across all 24 opens per browser in the new build, the target stayed in view on every sampled article frame. Scroll before fonts settle and check that the reader yields immediately. Replay highlight, Undo, failed save, keyboard actions, dragging, reload and passage jumps at 1440, 1320 and 430 px. These checks passed in Chromium and WebKit with fixture responses. Native Safari, live account sync and real network latency remain unverified.

### Work inside the reader

The long fixture produced 6,796 text runs for 218,400 UTF-16 units. Compare the old and new functions in the same rendered document at 5%, 33%, 65%, 83% and 97%. Alternate their order, discarding a warm-up pair. Use one fresh snapshot and paragraph anchor per position and ten quote preparations per position. Median times exclude scroll debounce, network, layout and showing the menu.

| Work | Chromium before → after (ms) | WebKit before → after (ms) |
| --- | ---: | ---: |
| Prepare a saved position | 65.4 → 2.6 | 57 → 3 |
| Prepare a selection and its context | 0.94 → 0.16 | 1.4 → 0.1 |

Compare approximate matches at every whole percentage from 0 through 100. Check canonical text, character ownership and paragraph anchors across combinations of whitespace, emphasis, split highlights, comments, import syntax, emoji and reader controls. All 101 positions and 256 combinations matched in both engines. Imported text that needs cleanup and exact citation markup retain detailed character mapping. Selections in articles containing controls still use filtered copies to exclude private writing.
