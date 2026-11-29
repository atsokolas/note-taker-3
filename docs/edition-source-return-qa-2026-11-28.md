# Edition source return QA

The private Edition reader uses its existing source view and Library reader. The source view distinguishes the original link from the saved article. A checked quote gets a passage jump when its full continuous opening appears once in the saved copy. An ellipsis ends that opening. Repeated or missing text leaves the saved article and original available for manual reading.

## Round trip

- Use an issue with multiple findings and a saved source that contains both a near match and the full checked passage. Open the second finding’s source from the issue. Verify that only the full matching words receive the mark and keyboard focus.
- Check that **Back to finding** stays visible while scrolling. Browser Back restores the same source button in the issue. Reloading the source URL returns to the marked words. **Back to finding** closes the view and restores the exact source button.
- Follow **Open saved passage in Library**. Verify that the Library reader marks the same words. Follow **Back to the finding** and verify that the issue, item, and source button are restored with focus.
- Open findings with repeated, missing, and original-only sources. Check that no text is marked in the saved copy when its location is uncertain. A saved copy still opens from its article link. An original-only finding still opens the original.

Run the optimized UI build at 1440, 1320, 430, and 320 px across Chromium and WebKit, including a dark-theme phone pass. Use isolated response fixtures for the Edition and article data. The scoped UI run covers Edition reading, public Edition, notes beside the source, source routes, and passage anchors.

The optimized build, 113 scoped UI tests, and all five browser configurations passed. The browser checks covered the marked words, focus, reload, Browser Back, the Library round trip, and all three fallback states.
