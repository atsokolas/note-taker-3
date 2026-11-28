# Public Wiki sharing QA

The public page and collection entry readers use one citation view. Desktop shows it beside the claim. At phone widths the source has its own reading view. A citation address identifies the page, citation anchor, and occurrence. Returning highlights and focuses the cited claim, including when two claims cite the same source.

The source view reads the exact excerpt from the public API. The built-in First Principles Thinking entry publishes its approved Aristotle excerpt from the catalog. Ordinary shared Wiki serialization continues to withhold private source notes and saved excerpts. If a source has no public excerpt, the panel gives its title and public original link where available.

Unavailable pages and collections point to the existing public Wiki directory at `/examples`. A missing entry in a valid public collection also offers a return to that collection.

`PublicWikiChrome` replaces the separate public Wiki and collection masthead and recovery markup. `public-wiki-reading.css` implements the approved reader, citation, and unavailable layouts.

## Checks

- Run the public page, collection, casebook, and TipTap-renderer UI tests. Verify the title and opening paragraph appear once, existing adoption works, and unavailable pages are noindex.
- Run `npm run test:server -- wikiRoutes.contract starterPacks.test`. Verify the catalog excerpt is exact and user-authored shared-source snippets remain blank in the public response.
- Build the production UI with Node 22.23.4 and serve it against an isolated local API and database.
- Run `npx playwright test --config=playwright.shared-wiki.config.js` from `note-taker-ui` with `PLAYWRIGHT_BASE_URL` pointing to that frontend. The smoke covers every entry in the four starter collections. The citation regression exercises keyboard activation, reload, Browser Back, direct citation links, exact focus for both uses of the same source, and recovery for standalone and collection-entry shares.
- Check the same regression at desktop 1440 px, WebKit 1320 px and 430 px, and narrow 320 px. Inspect the source view and keyboard focus treatment in the captured screens.
