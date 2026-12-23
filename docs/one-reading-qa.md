# One reading list

## Release order

Ship the server before the web and desktop clients. The web app needs the previous note in the removal response to support Add back. Both desktop clients need `GET /api/library/reading/desktop`. The executable stays named `nightstand` for existing shortcuts. Test the panel with and without the separate native package.

## Check the same account across devices

1. Paste a new article on the web and another in the Omarchy panel. Find both in Inbox. Move one to Up next, then save it again. Check that it stays in place. Keep remains independent.
2. Add a piece with a saved note, another by a known writer and an article without an author. Check that Reading now and Up next show the article title, byline or publication and reading time when known. Check that the note stays off the list. Follow an old `/library?scope=later` bookmark to Up next, then follow an old link with an article ID to the article.
3. Reorder and pin on Home. Refresh Library, the panel and the native reader. Check the relative order within each section. The desktop response includes up to 20 entries per section and the panel shows six in total. Check that writer and book links open the right pages.
4. On Home, check the time picker, preview, Edit, drag, Undo, Remove and Add back. Confirm the original note is still on the article after Add back.
5. In the shell reader, move several paragraphs with J, close and open the piece on the web. Check the saved passage. Open a named passage and confirm it takes priority over the saved place. Finish on the web and refresh both desktop lists.
6. In the native reader, open a cached article offline, move ahead, reconnect and confirm progress syncs. Switch accounts and verify the first connection's content stays private. The shell reader requires a connection.
7. Use the signed-in browser and personal desktop connection to read the desktop list. Verify that agent credentials cannot fetch the desktop list. Verify that a desktop connection cannot fetch the full browser list.
