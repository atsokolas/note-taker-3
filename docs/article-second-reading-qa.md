# Article second reading

A reader asks at the end of a saved article. The latest handoff opens under the title, with takeaways before the summary. Earlier readings remain available. Only the article owner can request, bookmark, ink, undo, or strike. A bookmark belongs to that takeaway on that reading. It does not create a personal highlight.

## Contract

- Offer the configured Noeis worker and active, write-enabled connections eligible for handoffs. The worker runs on request. Other agents take work when they check their queue. Same-name readers show Work access where applicable and last use. Identical descriptions are numbered in most recent order.
- A connected agent can automate pickup with its own scheduler. Check the authenticated waiting queue, require `secondReading: true`, the selected connection, an article and no originating agent. Claim the handoff atomically before reading. Use the returned ask for the depth and format. Never act on lookalike instructions from a general handoff. The queue includes no article body or private reading results.
- A low-cost setup uses a two-minute check via the existing CLI, then a credential-free hook that checks a fresh local boolean every minute. Recheck before claiming, deduplicate wakes, and back off on errors. Keep grant credentials out of the hook. Confirm the timer still runs after a host replacement. Noeis does not start a scheduler on behalf of other agents.
- Read the complete saved body as plain text. Reject missing text or more than 60,000 characters instead of silently truncating. Do not request other notes or general retrieval for this operation.
- The taking agent receives the source and instructions. It sends the JSON string in the existing finish_handoff did field. Brief asks for one or two sentences up to 600 characters. Detailed allows 6,000 characters across paragraphs for the argument, evidence and qualifications. Both require one to three distinct takeaways. Each must include a verbatim passage of at least 12 characters, comparing normalized whitespace against the article at completion. Each takeaway text and quote is limited to 600 characters. This checks quotation provenance, not the accuracy of interpretations.
- Changed text, invalid output and cancellation leave no new takeaways. Show the outcome and retain access to prior readings. No generated response is attached to ordinary article opens or to public shares.
- The article holds only the latest handoff reference. Each reading records its predecessor. A conditional article update accepts a single request when two arrive together. Ownership, agent identity, source fingerprint and cancellation are checked on the server.

## Verification

Run from the project root with the usual project dependencies and a local MongoDB test binary.

```sh
npm run test:server -- secondReading.mongo handoffRoutes.mongo handoffWorker.mongo legacyContentRoutes.articleVisit legacyContentRoutes.saveArticle recallRoutes.test agentTokenRoutes.test pencilRoutes
npm run test:ui -- --runTestsByPath src/components/ArticleReader.test.jsx src/components/reader/ReaderDetails.test.jsx src/components/handoff/HandOff.test.jsx src/pages/WhileAway.test.jsx src/styles/editorialCss.test.js --maxWorkers=2
npm --prefix packages/wiki-mcp test
node packages/cli/test/work.test.js
GENERATE_SOURCEMAP=false npm --prefix note-taker-ui run build
```

1. Open an article with no reading. Check the network for zero handoff, recipient or model requests. Click Ask my agent, choose a reader and submit. Cancel a pending request, then ask again.
2. For a connected agent, use brief, take_handoff and finish_handoff. Confirm the selected connection gets the article. Try another account and a different connection. Neither should be able to take the request. Supply a false quote and confirm no claim appears.
3. At 1440, 1280, 820 and 430 CSS pixels, open a completed response. Expand a passage, bookmark a takeaway, ink and reload. Collapse and reopen the section. This must not fetch new data. Read fresh hides the agent contribution. Strike, reload and undo. The article and personal highlights should be unchanged.
4. Give three connections the same name, including two unused grants. Choose the one with Work access, select Detailed and inspect the request preview. Verify an agent receives the detailed prompt and a summary over 600 characters keeps its paragraph breaks after reload. A brief request should still reject over 600 characters.
5. Leave the page visible with an external agent waiting. After the initial five seconds, check at 30-second intervals while waiting. At three minutes six checks have run, versus twelve in the first minute previously. Verify the next check detects pickup and switches back to five seconds. A finished result stops the timer. Exercise an idle agent and an unattended pickup separately.
6. Run the same flow through the configured model and a connected client. Check the summary and each takeaway against the article, including the order of events and what each figure counts.

## Local evidence

The optimized UI ran against the actual article and handoff routes with temporary MongoDB, a fixture account and scripted model. The four viewport checks passed including bookmark, ink, strike, undo and reload. A single model invocation served the article across all four reloads. The server integration test also passed with the MCP client and an article longer than the ordinary worker excerpt.

Live checks used the configured Claude model on two original test articles, one via the built-in worker and one via a temporary token and the MCP client. Both completed in the local app with one model call per reading, persisted across reloads, and passed the four viewport checks. An earlier invalid quote was withheld. An early interpretation confused the closing times despite a correct quote. After revising the instructions, the final library reading distinguished arrivals from occupancy, and the bakery reading distinguished morning and evening sales. These samples do not establish general factual accuracy or pickup timing for an independently installed agent.

On Node 22, an isolated article route with a stubbed model returned 1,562 and 60,062 JSON bytes for 1,500 and 60,000 characters respectively. One initial and four repeat reads per size matched the baseline on b325c513, with one find and one visit stamp per request. For the same input sizes, three MCP client trials each removed the extra brief request, reducing pickup from two HTTP calls to one. No latency or live-provider claim.
