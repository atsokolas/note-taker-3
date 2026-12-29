# Inline Up next in the web reader

Read next opens a single item from the account’s existing order after the reflection and source tools. View queue opens the standard Library section. Read next carries the article IDs visited on that path in navigation state so a short essay still in the queue cannot send the reader back in a loop. A new visit from Library starts a fresh path. The preview skips both the open article and a writer row pointing at it.

An unexpired Reading snapshot can supply the rows. Otherwise the reader uses `GET /api/library/reading/next` and the existing read-only queue view. Only a deliberate open goes through the article, book or writer destination. Returning focus refreshes the order. Scrolling never fetches the queue.

Mark as read explicitly files a queued or Reading now article. Put it back restores the lane and saved reason using the normal placement API, which gives a deliberate requeue a fresh timestamp. The ordinary debounced reading-position save still runs. That position can affect the next Reading list as before. The preview never persists inferred writer progress.

## Measured locally against ae99cf69

Both optimized builds used the same synthetic responses in Chromium 148 on macOS arm64. Three paired runs per length alternated builds. Each sweep covered 15–65% of the article in 44 animation-frame intervals. The table gives medians. Separate instrumented sweeps counted React commits and paragraph geometry reads.

| Measurement | Original | Inline |
| --- | ---: | ---: |
| JavaScript, 24 paragraphs | 11.18 ms | 4.86 ms |
| JavaScript, 200 paragraphs | 13.81 ms | 5.18 ms |
| 95th percentile frame interval, 200 paragraphs | 17.5 ms | 17.2 ms |
| Layouts, 200 paragraphs | 90 | 45 |
| React commits while scrolling, 200 paragraphs | 45 | 0 |
| Paragraph bounds checks, 200 paragraphs | 3,598 | 216 |
| Paragraph bounds checks, 1,000 paragraphs | 18,523 | 737 |
| Requests during each sweep | 0 | 0 |
| Cold queue requests per direct open | 0 | 1 |
| Warm queue requests in eight returns from Library | 0 | 0 |
| Placement writes / shelf refreshes on End | 1 / 1 | 0 / 0 |
| Position saves after End | 1 | 1 |
| Listeners with reader open / closed, all eight cycles | 403 / 357 | 407 / 357 |
| Closed heap after collection, first → eighth cycle | 5.60 → 7.12 MiB | 5.60 → 7.15 MiB |
| Entry JS and CSS, gzip | 196,734 B | 196,741 B |
| Article route JS and CSS, gzip, 29 files | 501,358 B | 502,821 B |
| All JS and CSS, gzip, 137 files | 1,434,729 B | 1,436,254 B |

The rail updates its text alongside the range input. The position lookup starts at the last visible paragraph, walks in either direction and resets when the article DOM changes. The sweeps resumed at the same paragraphs on both builds. At End the changed footer height shifted the tablet’s top visible paragraph by one. The phone and desktop saved the same final anchors. These measurements show less scripting with similar frame intervals. Heap grew during warm-up on both builds. Eight cycles give no evidence of a heap saving or expanding listener count.

The cold request adds work compared with opening the old reader. To compare endpoint choices, five paired requests per size ran against temporary MongoDB 8.2.6. The full Reading list made six reads and one writer update for a 98%-read fixture. The queue made five reads and zero writes. Both needed one additional cursor batch at 251 items. Median JSON sizes for 11 and 251 queued items were 5,657 and 124,627 bytes for Reading versus 1,537 and 32,167 bytes for the preview. Ordered IDs and routing fields matched.

## Verification

- Run `node --test server/routes/__tests__/{readingNext,readingRoomRoutes}.mongo.test.js` with a local MongoDB test binary. The preview fixture checks owner isolation, authorization, ordering, pins, reasons, timestamps and the stored writer ribbon.
- In `note-taker-ui`, run `CI=true TZ=UTC npm test -- --watchAll=false --maxWorkers=2` and `npx playwright test e2e/reader-up-next.spec.js`. The browser fixture intercepts API calls. It caught the original automatic filing and passed at 1440 × 930, 834 × 1194 and 390 × 844 on the candidate.
- Additional local production-build checks covered touch, keyboard, reduced motion, missing duration, loading, offline retry, empty and reordered queues, failed filing, read articles, writer redirects and saved paragraphs. All three new actions measured 44 CSS pixels high. Scoped axe checks found no violations. Sampled contrast across Light, Dark and Tokyo Midnight was at least 5.77 to 1.
- Activate the visible Read next link after End. Artificially forcing focus and Enter on an offscreen link while Chromium was still scrolling could carry that motion into the destination. Visible-link trials opened at the title or the saved paragraph on all three viewports.
- This covers responsive web. WebKit, physical devices and the separate native SwiftUI reader remain unverified. The native reader lacks the web queue and writer destinations.
