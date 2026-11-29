# Top-bar room navigation

Home, Library, Books, Think, Wiki, Editions, Judgment, Museum and Work are direct links in the signed-in top bar. The top bar uses the existing navigation list at every width. More holds secondary destinations and the utilities that move out of the bar at narrower widths.

## Browser checks

- At 1440 and 1320 px, check every link in the desktop masthead alongside Search, Connections, Settings and Account.
- At 1241, 1240, 1024, 561 and 560 px, check the layout transitions and the utility links under More.
- At 430 and 320 px, check both rows without lateral scrolling. Each phone target should be at least 44 × 44 px.
- Follow the room links by keyboard, verify the active room, then use browser Back and check the restored selection. Open and close Search and More.
- Check the space below the fixed header on Home and Work. Follow a Notebook or Wiki citation to a repeated passage and verify the exact occurrence is focused and visible below the header, including after reload.

Use the optimized UI build with isolated frontend responses for the navigation checks. Use a disposable local API and MongoDB for the reading round trip.

## Local result

All ten Chromium and WebKit configurations passed at 320–1440 px. The room links stay in one row through tablet widths and use two rows on phones. On Home and Work, content starts below the fixed masthead. Both the Notebook and Wiki routes reopened the second identical passage and restored focus on desktop Chromium and phone WebKit with the isolated API and MongoDB.
