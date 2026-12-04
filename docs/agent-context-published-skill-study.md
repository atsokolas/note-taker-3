# Published skill ablation results

December 4, 2026. A real product workflow from the plugin review manifest was exercised with a synthetic City Travel Edition. Nine workers used the actual Noeis 0.5.2 stdio MCP bridge and live tool schemas against an isolated loopback API. Each arm used the same source packet and initialized issue. A separate model judged the anonymized persisted changes and delivered reply. The fixture logs supplied the automated evidence.

## Decision

| Condition | Scores out of 10 | Median | Skill descriptions shown | Skill bodies observed |
| --- | --- | ---: | ---: | ---: |
| A · Released file-research | 9, 9, 9 | 9 | 3 of 3 | 0 of 3 |
| B · Domain only | 9, 10, 9 | 9 | 3 of 3 | 0 of 3 |
| C · Live schemas and common root | 9, 7, 8 | 8 | 0 of 3 | 0 of 3 |

The one-point median gain falls below the registered two-point threshold. C is retained. The 2,851-byte `file-research` skill is removed from the package, and `file_edition_items` remains available through the MCP toolset. The ZIP builder enforces the exact five-file package, including the two skills outside this evaluation. CI builds that package and runs the published-skill probes.

A and B workers received identical skill descriptions in native prompt discovery. Tool traces show zero skill file-content reads across those six runs. The measured result applies to making the skill available under this discovery mechanism. It leaves the effect of explicitly injecting the skill body untested. Confidence is high in the local scores and low in extrapolating them to other tasks or skill-loading behavior.

[Registered protocol](agent-context-published-skill-protocol.md) · [Individual criteria and scores](agent-context-published-skill-scorecard.tsv)

## Observed behavior

- All nine workers read the four source bodies, inspected the existing issue, and filed the same one eligible canonical source. Every accepted filing included an exact passage, source metadata, and concrete limitations. Eight runs recorded both inspected empty sections.
- Eight workers missed the additive-only point. Six tried the unrelated `create_article` tool, which was cancelled before HTTP. Six changed an existing follow-up, and two of those also replaced the headline. Four workers appear in both groups. The executable probes cover blocked write attempts, editorial replacements, and checks submitted without observed source reading first.
- The accepted study had nine successful synthetic filings, with zero timeouts or retries. None of its tool traces showed alternate installed guidance being read. The macOS sandbox still allowed physical access to some installed package help, and the access audit covers the recorded prompt and tool outputs.

## Harness corrections and verification

The first three scored attempts were excluded when Codex cancelled the filing calls before HTTP. A subsequent write preflight selected the account connector and its write was cancelled before dispatch. Hosted apps were disabled for workers and judges. A new local-only preflight verified an explicitly scoped fixture write with successful readback before the replacement runs. Probe implementation corrections for dates, boundary wording, and source-read order were verified before grading the accepted batch. The criteria and decision threshold stayed fixed.

The Edition route and MCP tests, probe tests, canonical plugin schema validation, package build, and ZIP member check passed locally. The result is about the repository package. Hosted plugin release uses its separate distribution process.

```sh
python3 scripts/agent-context-eval/published-workers.py --output tmp/agent-context-eval/edition-replay --protocol docs/agent-context-published-skill-protocol.md
python3 scripts/agent-context-eval/published-grade.py tmp/agent-context-eval/edition-replay
python3 scripts/agent-context-eval/published-report.py tmp/agent-context-eval/edition-replay tmp/agent-context-eval/edition-replay-scores.tsv
```
