# The Forum and the Museum

## The promise
A reader can understand why one piece matters today, check its evidence and take the source home. Someone who contributed can correct or withdraw it. The private workspace stays at / and the Winding Path keeps its place for visitors. /forum opens the common selection. The Museum opens with the curator's story. A small shelf of Forum links follows the last piece.

## Decisions before building
* One editorial order per UTC date. An editor supplies a reason and priority. Collapse the same source using Library's canonical URL, allow a separately justified counterclaim and prefer a different contributor and host before repeating either. At most ten. On a quiet day say so. No manufactured votes or private activity. A substantive sourced reply is a reason for an editor to revisit the work, never an automatic boost.
* Following is chronological and in-app only. Topics are explicit choices. Neither changes Today. Personal responses must require browser authentication and be served without caching. No user IDs, subscription lists or private interaction graph in public responses.
* A deliberate action inside Library, Think, a shared Wiki or the Edition share panel offers a server-built selection. Show every public field, the destination, and what remains private. Bind confirmation to the same content. A link, an open wall or an agent draft never enters the Forum on its own.
* Keep one discussion address. Reuse the Edition's human-approved snapshot and existing share update and revoke operations. Private edits stay private. Show dated corrections. A revoked slug cannot revive through a new share. Resolve visibility before serializing any list, search, archive, Museum shelf, detail or save. A Library save keeps only the independent source. A withdrawal cannot recall copies made elsewhere.
* Reuse existing browser authentication, tenant ownership, article lookup, source projection and Museum settings. Add only discussion records and opt-in reader preferences. No migration or discovery backfill. No editor is enabled by default.

## Scope
Start with a short selection, one level of cited replies, source saves, approved Wiki links, public issue discussion and a modest identity shelf. No notifications, email, popularity counters, content generation or automated publishing. Test with independent synthetic accounts, a quiet source, duplicate tracking links, an opposing claim and a corrected and withdrawn Edition. Pilot curation with a few people before broadening access. Moderation staffing, abuse limits, removal process and operational review are release gates.


## What the slice does

The Winding Path and signed-in Home still own `/`. The public masthead, More menu, palette and Museum editor open `/forum`. A visitor sees Today without a token. Browser authentication and the human-reader guard protect personal views and every mutation. Replies require a citation. Bookmark keeps a post in Forum’s private Saved view. Add to Library saves the original title, credit and URL, including a standalone HTTPS citation at the end of a piece of writing. When there is no independent source, Library keeps a live discussion link. Neither action fetches a URL or copies the conversation. Only the signed-in reader sees In Library and can open their own copy.

| Starting point | What the person approves |
| --- | --- |
| Library → Share to Forum | Original link and credit, optionally one eligible inked highlight |
| Think → Share to Forum | Opening of a saved personal note under the Museum passage limit |
| Wiki → Share to Forum | Title and a link to a currently shared page with its normal public citations |
| Editions → Share → Create share link | A frozen public issue. A separate Forum action features one finding and its boundary |
| Each Forum preview | Format, public name, topic, introduction, visible source fields and optional Museum association. A changed preview must be reviewed again |

A public Museum reads the existing plates in the order the curator saved. There are no quotas for readings or writing, and no artwork is required. Each passage travels with its credit and optional caption. Private notes stay out of new labels unless the owner explicitly copies one. The same editor owns the order, private pencil work and cross-links. View lineage opens the original tree, accession links still open individual plates and printing uses the existing catalogue. A separate shelf shows up to three recent posts the owner explicitly linked. Adding one cannot move the opening piece. Existing profiles get no inferred shelf. Following groups public posts by account, so a byline change does not create a separate identity. There is no mailing-list integration. Original author and contributor have separate fields.

## Review in isolation

Use Node 22, a disposable environment and a clean checkout. No production credentials are needed. The test harness launches only a loopback web server and a random test database. By default it uses mongodb-memory-server. Set FORUM_MEMORY_PORT only for a disposable local Mongo-compatible server. The tests drop only their own randomly named database. The browser uses synthetic JWTs, fixed empty Home and Reading data, stubbed analytics and no off-origin requests. It exercises the real Forum, public Museum and individual Edition routes. It does not run workers or the newsstand aggregation.

```sh
npm ci --ignore-scripts
(cd note-taker-ui && npm ci --ignore-scripts && GENERATE_SOURCEMAP=false npm run build)
export TZ=UTC NOEIS_TENANT_GUARD=throw
MONGODB_URI=mongodb://127.0.0.1:27017/noeis-boot-check node scripts/boot_check.js
node --test server/routes/forumRoutes.mongo.test.js
node --test server/routes/museumRoutes.mongo.test.js
node scripts/run_server_tests.js editionRoutes.test.js editionShape.test.js museumShape.test.js wikiProtectedArtifactModel.test.js authDiscoveryRoutes.deleteAccount wikiRoutes.sharedEvidencePrivacy wikiRoutes.researchLedgerPrivacy --runInBand
(cd note-taker-ui && CI=true npm test -- --watchAll=false --runInBand --testPathPattern='shareWithdrawal.test|shareSnapshot.test|noeisSurfaceDefinitions.test|noeisSystemRegistry.test|paletteDestinations.test|appNavigation.test|TopBar.test|App.test|/Home.test|/Landing.test|/Museum|/SharedEdition.test|EditionShare.test|publicLayout.test|/HangInMuseum|authScopedSnapshotCache|/ArticleReader.test|/WikiPageReadView.test')
(cd note-taker-ui && npx playwright install chromium)
FORUM_OUTPUT="$PWD/../forum-captures" node scripts/check_forum.js
```

Set FORUM_BROWSER to a local Chromium executable if Playwright has no managed installation. Set FORUM_AXE to a local axe.min.js for WCAG A and AA checks on the main content. Set FORUM_BEFORE to an absolute path containing the built UI from c19db42 for paired captures using the same five Library pieces. The browser check follows the byline, opens a legacy link, checks print visibility and source pairing, adds a Forum post, edits the second caption and moves it to the start. Both visitor sessions reload after each change. A standalone run needs only the current build. The harness defaults to an in-memory native MongoDB binary, which may need an initial download.

## Operations and limits

The two new collections are ForumPost and ForumReader. Build their declared indexes if automatic creation is disabled. Existing SharedEdition rows need no rewrite. Missing correction means none. A discussion references an approved slug and finding ID. Opening any view resolves the current grant with matching ownership. Revoking a link removes eligibility even if the discussion row still exists. Creating a new slug never restores the old link. A correction records only the latest notice. Removing an Edition discussion requires the owner to choose a scope. The forum scope removes the post and replies but expressly keeps the existing issue link public. The issue scope also revokes that exact link. The original Edition revoke operation works independently. A new post starts a new discussion. Third parties can keep copies.

A Wiki post binds to a specific period of public visibility. The initial grant uses the page ID. Saving an unshare or archive rotates the private grant in the same write. Old posts and previews then fail, including posts without a grant from the earlier prototype. Reopening the page alone cannot publish it. A new preview and confirmation create a fresh discussion. Mongoose save, updateOne, updateMany and findOneAndUpdate handle ordinary visibility changes. Raw driver writes, update pipelines and bulkWrite bypass this protection and must not change visibility without rotating the grant. Existing pages need no backfill. For a reused c19db42 development database replace the four-field ForumPost unique index with the declared five-field one including wikiGrant before testing another publication. Fresh databases need only the declared indexes.

No editor exists until FORUM_EDITOR_IDS contains a comma-separated list of trusted account IDs. Pick from an individual discussion. A post can appear on one UTC day. A reader sees up to ten after source and voice checks, with a human reason for each selection. Other views scan at most 200 recent candidates and return at most 40. No full-text index or pagination. The archive reflects corrections and withdrawals. There is no private-activity score.

Before a pilot, reproduce on native MongoDB and real browser authentication, check physical mobile Safari, and review byline impersonation, report and takedown, abusive replies, and account deletion. Confirm that editors can leave a day short, explain why each piece matters, and reject thin citations or coordinated reposts. If useful sources still lose to repeat voices, revise the selection rule before considering personal ranking.
