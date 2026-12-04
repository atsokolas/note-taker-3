# Noeis agent context audit

December 4, 2026. The inventory and experiment use source commit `e3fb9b94630d7c5a6938d521cc477f776670e74d`.

## Inventory

[The inventory](agent-context-inventory.tsv) records exact Git blob bytes for 279 tracked paths (2,303,055 bytes) and separately records four local files. It includes the repository instructions, distributed skills, discovery assets, developer docs, archived specs, public documentation, and document-shaped fixtures. The tracked checkout had one automatically injected development instruction file, `AGENTS.md`, and no tracked Cursor rule files.

The completed claim inventory indexes 13,150 applicable source units. Manual review bands and explicit metadata labels cover 8,100 units. The remaining 5,050 use local semantic labels for historical material, with current implementation and deployment unverified unless cited. Six paths changed on the subsequent main snapshot and are recorded separately. The inventory keeps the original bytes and proof boundaries for dated material.

## Enforcement

- The [documentation lint](../scripts/check_doc_credentials.js) checks tracked docs for the two QA seed password defaults. It reports paths only. The [Tests workflow](../.github/workflows/tests.yml) runs the lint and its unit tests before scope selection. The lint detected one exposure in the baseline archive and passes after removal.
- [Router integration tests](../note-taker-ui/src/App.test.js) exercise signed-in public Wiki and Question shares outside the app shell, and Connections and its legacy aliases with OAuth query and hash preservation. Existing backend share privacy and retired-link tests remain the behavior owners.
- The [receipt schema](../server/models/editions.js) and [UI status projection](../note-taker-ui/src/system/systemStatusModel.js) replace a speculative duplicate type in the return-loop roadmap. The lean testing guide now points to the executable runner, receipts, and CI routing tests.
- The superseded June 23 design spec was removed. Its consolidated successor and Git history preserve the dated decisions. The architecture document links to the current router and surface definitions.

## Verification

The UI suite passed 3,480 tests. The production-mode local build, strict typecheck gate, extension smoke, and eight classifier and documentation-lint tests passed. Final focused checks on Node 22.23.4 passed 46 UI tests across routing and sharing, plus three server test files covering scope, credential lint, and question sharing. The broad suites used local Node 22.22.3.

The full server run passed all 839 Jest tests and reported four failing Node-style files. All four reproduced on a clean archive of the source baseline in the same environment. The failures covered the Omarchy GNU sed assumption, Kindle clipping dates, Museum year formatting, and an oversized import request timeout. Hosted CI and deployment were outside this run.

## Ablation

The [protocol](agent-context-eval-protocol.md) was registered before model runs. Its SHA-256 is `4417ebd863c7cc281a1237c83a9937ee71e3c14c9904558a822c05001733ff95`. A separate model reviews opaque patches with build screenshots. The [browser probes](../scripts/agent-context-eval/library-probe.cjs) use a synthetic account and block requests outside the local fixture server.

The original build scored 4 of 7 automated points. It passed build, reader top, browser Back and filter preservation. WebKit at 1320px exposed in-app Back and independent-shelf return failures. Direct article URLs picked up stale shelf state at all three widths.

### Scorecard

| Condition | Injected root bytes | Scores out of 10 | Median |
| --- | ---: | --- | ---: |
| A · Full | 8,074 | 6, 8, 7 | 7 |
| B · Domain only | 4,542 | 8, 7, 10 | 8 |
| C · Minimal root | 56 | 9, 8, 10 | **9** |

Condition C wins the registered rule. `AGENTS.md` is now the exact tested C text, a reduction of 8,018 bytes. The [scorecard](agent-context-scorecard.tsv) has all ten criteria for each sample. The [report script](../scripts/agent-context-eval/report.py) checks the protocol and all nine patch hashes before applying the median rule.

All nine independently built. Every patch passed reader opening at the top, browser Back, and filter preservation. In-app Back passed in zero A, one B, and two C runs. Independent shelf return passed in zero A, two B, and two C runs. A direct article link avoided stale shelf return in one A, two B, and two C runs. One B and one C run scored 10/10. The larger bundles supplied no median gain on this task.

### What reached the workers

Native Codex prompt captures matched the assigned `AGENTS.md` in every run. Optional development docs and skills used on-demand discovery. No optional file content appeared in the nine completed tool traces. One B run listed the Library Source Catalogue regression document. One C run searched for the absent frontend README. Three C runs listed the root instructions, which were already in the prompt.

The [access ledger](agent-context-access.tsv) records all 235 optional paths under treatment, the root, and eleven common product or package paths. It distinguishes file availability, injected content, visible search content, explicit read attempts, and path-only sightings. Negative findings are bounded by the recorded prompt and tool traces. The released [connection guide](../note-taker-ui/public/skill.md), packaged Noeis skills, public metadata, and historical records have their own uses outside this Library task. The experiment supports pruning the losing development bundles from default context.

The [published skill follow-up](agent-context-published-skill-study.md) tests Edition filing separately and applies the same threshold to the packaged research skill.

### Evidence boundaries

- The worker was `gpt-5.6-luna` at medium effort with a 480-second cap. The separate judge was `gpt-5.6-terra`. Each accepted worker completed one provider turn in an isolated one-commit checkout. The judge received only the task, rubric, neutral diff, and rendered artifacts. Browser probes ran in Chromium at 1440px and 430px and WebKit at 1320px.
- An initial wave of three was cancelled after a shared test-runner defect. Four subsequent provider-rate-limited launches were replaced by fresh sessions. Focused Jest ran in the corrected workers. Worker-side React Scripts builds hit a common sandbox permission limit. All nine independent scored builds succeeded outside that limit.
- Three retried workspaces contained ignored output from a baseline build. All tracked trees were verified clean, the test caches were reset, and no completed worker trace showed the prior build being read. The grading builds were freshly compiled. The file-access audit had no OS-level visibility.
- This covers one representative coding task and three runs per arm. Confidence is high in the observed scores and low in extrapolating them to unrelated work or individual documents.

To reproduce the worker, scoring, and reporting steps on the macOS runner with the local dependencies and authenticated Codex CLI:

```sh
python3 scripts/agent-context-eval/run-workers.py --output tmp/agent-context-eval/library --parallel 2
python3 scripts/agent-context-eval/grade.py tmp/agent-context-eval/library --wait-for 9
python3 scripts/agent-context-eval/report.py tmp/agent-context-eval/library docs/agent-context-scorecard.tsv
python3 scripts/agent-context-eval/audit-worker-context.py tmp/agent-context-eval/library --ledger docs/agent-context-access.tsv
```
