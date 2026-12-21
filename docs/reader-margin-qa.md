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
