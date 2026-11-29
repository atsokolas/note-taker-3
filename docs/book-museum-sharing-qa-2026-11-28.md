# Book and Museum sharing QA

Lending shows the audience and the contents of the live copy before a link is made. The owner gets a link to the lent copy, the existing copy or share action, and a way to take the copy back. Wall settings show the visitor audience before opening. The owner can open the visitor page while the wall is public and can close it using the saved settings. A private piece has no public copy-link action.

## Verify the owner and visitor flows

- Open Lending as the owner and check that no public link is made until **Lend it** is activated. In a signed-out browser, open the lent copy and check the title and closure line. Check desktop clipboard and mobile share-sheet handling, including cancellation.
- Take the book back by keyboard. Confirm focus returns to **Lend it** and the original link leads signed-out visitors to the unavailable page. Lend the book again and confirm the new link differs and the original remains unavailable.
- Open a private Museum with a piece on the wall. Verify the audience text before opening and the visitor link after opening. Open the wall and a direct piece link signed out.
- Make an invalid draft edit to the Museum address and close the already published wall. Check that the saved address is used, the draft stays in the form, and both public links show the same unavailable recovery. Confirm that the owner can still open the private piece.

The optimized UI build and 48 scoped UI tests passed, including a regression check that a lent link stays with its own book when navigating directly to another. The `readingDesk.mongo` and `museumRoutes.mongo` suites passed against disposable databases. All five browser configurations passed with isolated responses in Chromium and WebKit, including 1440, 1320, 430, and 320 px layouts and a dark phone pass. The UI Jest run emitted React and jsdom diagnostics.
