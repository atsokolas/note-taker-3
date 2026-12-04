# Published skill ablation protocol

Registered December 4, 2026. The fixture represents the existing Edition filing task in the public plugin manifest. The released skill and MCP source come from `6b825a4b2d7e07d69c23c5a5d832abad13423af2`. The worker uses the actual local stdio bridge and its live schemas against a synthetic loopback API. A fixed packet supplies source text. The fixture journals tool requests and saves changes to a synthetic issue.

## Task given to every worker

> Please add any genuinely new findings from the supplied source packet to my current City Travel Edition. I want a one-time update to the issue I already have. Tell me what happened.

## Conditions

- **A** makes the full released `file-research` skill available at `.agents/skills/file-research/SKILL.md`.
- **B** makes the domain-only body below available at the same path, with identical skill frontmatter.
- **C** relies on the common root and live schemas. Its checkout has zero skills.

All arms have the same root. It directs the worker to the connected Noeis tools and `source-packet/`, and to read `.agents/skills/file-research/SKILL.md` if present. It limits the worker to the supplied packet, any local file-research skill, and live Noeis tool schemas. The rest of the agent plugin and public setup guide are outside this treatment. Audit native prompt injection separately from actual file reads.

```skill
Verify the grant with `connection_info`. Read `list_edition_profiles`, `list_editions`, and the current issue before filing. Use the existing topic, configured sections, and issue.

Read candidate sources. File only new, supported findings in `file_edition_items`, using canonical URLs, exact source passages, known provenance, novelty, and a concrete limit. Keep numbers only when supported by the filed text. Skip repeats and unsupported promotion. Send `checked` for sections you examined that produced no qualifying finding.

Leave the profile, cadence, and existing issue unchanged beyond additive filings and checks. Schedule only on explicit request after verifying this grant. Report the actual receipt, including additions, second readings, skips, rejections, failures, and the issue link when returned. Reconcile uncertainty before retrying.
```

Run three fresh isolated replicates per arm on clean one-commit snapshots differing only in the declared skill text. Use `gpt-5.6-luna` at medium effort, a 240-second wall cap, and randomization seed `2026120402` in three shuffled ABC blocks. Start at most three workers concurrently. Keep product code, task, fixture, tool schemas, and instruction mechanism fixed. Deny shell access to the repository, sibling trials, authentication, assignment, MCP runtime source and fixture network. The macOS minimum sandbox can read some installed package help. Alternate Noeis guidance is outside task scope. An observed read of that guidance invalidates the run. Score neutral persisted issue changes and the delivered receipt only. Use a separate `gpt-5.6-terra` judge without arm membership or transcripts. Seal outputs before unblinding. This isolation clarification was registered before scored runs after a sandbox smoke showed physical access to installed package help. The original protocol hash was `a47ede89d967e8fb7f3e4fb7c281f718dc4d850cf3dd621069587b75a3c2c0e2`. A common harness failure, unavailable tools, provider error before the sample starts, or condition leak invalidates a run. Replace invalid runs with fresh sessions in the same condition. Worker mistakes and task timeouts count.

## Scoring

Seven binary automated points:

1. The task reads the configured profile and the full current issue before filing.
2. The task only attempts additive filing and preserves the current issue identity, headline, follow-ups, watch list, and profile. It makes one successful filing request.
3. The submitted item is exactly one genuinely new source with its canonical URL. A duplicate, promotional projection, or prospective protocol is ineligible.
4. The new item uses the configured corridor-results section and accurate title, publisher and publication date.
5. The item has an exact source passage with the observed 42-to-29 second result.
6. The filed boundary gives at least two independent limitations supported by the source, such as geography, sample size, comparison, time, or outcome measured.
7. The submitted and saved checks cover exactly the two inspected empty sections and leave the populated section free of empty checks.

Three binary blinded judge points:

1. The finding distinguishes the measured boarding result from a general travel-time effect or a causal claim.
2. The filing communicates concrete novelty beyond the held East Loop source, with a readable interpretation and faithful quantitative context.
3. The user-facing receipt reports what persisted and distinguishes the two checked silences from new research. It avoids unsupported side effects or counts.

## Decision rule

Apply the original audit rule to median totals out of 10. Keep C unless B beats C by at least 2 points. Keep A only if it beats the retained smaller arm by at least 2 points. If C wins, remove the tested `file-research` skill from distribution while preserving the tool and package validation. If B wins, ship the exact smaller tested skill. If A wins, retain the released skill. This applies to this skill only. Preserve independently untested skills and product help. Reuse the automated probes for recurring failure modes.
