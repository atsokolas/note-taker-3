# Public site and guides QA

The signed-out Landing, Evidence and Guides routes use the approved desktop and phone layout. Guides and guide articles share the same templates in generated HTML and the app. Their original addresses, canonical metadata, structured data and signup attribution stay in place.

## Cases

- On Landing, reveal the current public Wiki excerpt with the keyboard. Compare its words and source address with the linked Wiki. If the collection fetch fails or the claim has no public excerpt, the card still links to the Wiki.
- On Evidence, check loading, an unavailable registry, a comparison-only candidate, and an explicitly accepted proof. Inspect the candidate grade and editorial decision in the first viewport. Follow the comparison and check its revision IDs against the card.
- Confirm a comparison-only candidate has a public comparison link and no library-adoption action. Confirm private acceptance entries do not gain a share link. Additional proven records remain available.
- In Guides, visit all 16 articles and the agent setup document from their task groups. Check a guide's single byline/date, keyboard navigation to an exact section, canonical URL, Article JSON-LD and signup attribution. Open a guide directly, reload it, and check the React route.
- Test 1440, 1320, 430 and 320 px in Chromium and WebKit. Check horizontal fit and the light text over the navy source and evidence cards.

For local validation, serve the optimized UI build with the repository's Vercel rewrites. The browser flow can use the public collection, registry and comparison response shape with isolated replies. Before release, rerun the signed-out flow against the deployment and verify its own registry, route and metadata responses.
