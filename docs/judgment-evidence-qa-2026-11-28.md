# Judgment evidence and decision states QA

The Judgment reader uses the same source link for filed passages, suggested reading, Library candidates, and evidence behind revisions. A return from Library restores focus to the original link, including candidates loaded after the claim. Quote-only links carry an unknown position. When the words recur, the reader displays the article and reports that the exact location could not be confirmed.

The heading shows visibility and any verdict on the current wording. Older verdicts stay in the Record. Sharing has its own section with the link audience, public page link, and stop-sharing action.

## Browser checks

- Open evidence under **For**, **Against**, **What would change my mind**, **Already in your library**, and **Record**. Follow **Back to Judgment** and check focus on each original link. Use two citations to the same article and delay the candidate responses.
- Open a quote-only source that begins with the cited text and repeats it later. Check that the reader explains the ambiguity and highlights neither occurrence.
- Start with a revised view that has an older verdict. Check the verdict in Record and confirm that the current heading reflects only the current wording. Record a new verdict and verify its persistence after reload.
- Verify that recording a verdict preserves private visibility. Share the view and verify the public page link and audience copy. Stop sharing, reload, and check private visibility alongside the same verdict.

Use isolated API fixtures with the optimized UI build. Run Chromium at 1440 and 430 px, WebKit at 1320 and 320 px, and a dark WebKit phone pass at 430 px. Also run the scoped Judgment, Editions, ArticleReader, Wiki sharing and source anchor suites.

The optimized build, 174 scoped UI tests, three server privacy and public projection suites, and five browser configurations passed. The browser tests used isolated data for evidence, verdicts, and sharing. The UI run emitted React and jsdom diagnostics from its test harness.
