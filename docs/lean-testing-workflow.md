# Lean testing workflow

Use the smallest scope that covers the change and its dependencies. The goal is less irrelevant execution and less passing output in agent context, with safety coverage retained.

```sh
npm run test:server -- server/agentEval/ --list
npm run test:server -- server/agentEval/ --maxWorkers 2
npm run test:ui -- --runTestsByPath src/components/ArticleReader.test.jsx --runInBand --list
npm run test:ui -- --runTestsByPath src/components/ArticleReader.test.jsx --runInBand
npm run test:workflow
```

The [server runner](../scripts/run_server_tests.js) defines selectors and accepted options. The [receipt runner](../scripts/test_receipt.js) records selected files, identity, counts and bounded diagnostics in `tmp/test-receipts/`. Use the Node range and dependency versions declared in the manifests.

A receipt is evidence of one run, not an automatic cache. Reuse it only with the same identity and command and an unchanged installation, fixtures and external services. Install-lock hashes do not prove that nobody edited a file inside `node_modules`; re-run if that is possible. Hashing the environment avoids printing environment values. Do not share logs without checking their contents.

## CI boundaries

The [Tests workflow](../.github/workflows/tests.yml) runs on PRs and main pushes. The [scope classifier](../scripts/ci_test_scope.js) and its [regression tests](../scripts/ci_test_scope.test.js) own routing and broad fallbacks. All three named component checks fail on invalid scope and skip only on explicit successful exclusion. UI selection includes a build. The aggregate checks each result. Agent Eval has its own [workflow](../.github/workflows/agent-eval.yml).

## Measurements (2026-10-26)

The independent pre-change audit reported 3,020 frontend tests / 45.364s, a 91s UI job, a 110s Server critical path, and 983,982 UI log characters / 9,165 lines. Its ArticleReader section contained 258 console-error markers, 59 act warnings and 63 XHR AggregateErrors. Agent Eval duplicated two Server test files for roughly 7s. These are historical audit observations, not forecasts for every run.

A same-head local ArticleReader comparison at base `b7cce047` kept all **51 tests** and every assertion. Both runs used the same installed dependencies and a CLI-only mapping for the existing case-sensitive `ReturnGreeting` component/helper filename collision on macOS.

| Metric | Before | After |
| --- | ---: | ---: |
| ArticleReader raw UTF-8 bytes | 761,821 | 493,455 |
| Raw characters | 761,443 | 493,017 |
| Raw lines | 7,741 | 3,843 |
| console.error markers | 258 | 168 |
| act warnings | 59 | 0 |
| XHR AggregateErrors | 63 | 0 |
| Tests passed | 51 | 51 |

The remaining 168 errors are the existing duplicate sibling-key warnings in product code; they stay visible in raw logs and receipt counts. Product-code fixes were deferred. This reused installation does not match the lockfile and cannot support cross-run reuse or an authoritative performance comparison. Only the same-install scoped log-volume comparison is used here. The after receipt took 2.068s excluding selection/fingerprinting; the before Jest run reported 2.665s. Different timing boundaries and warm caches prevent a reliable runtime speedup claim. Raw logs are retained locally in `tmp/lean-evidence/article-before-mapped.log` and `tmp/test-receipts/1793025887789-500d75/`, with the compact surfaced receipt in `tmp/lean-evidence/article-final-receipt.log`. No token-usage percentage is claimed.

Local global validation surfaced the existing dependency/runtime mismatch: root installs lack mongodb-memory-server and include older security dependencies; UI Axios is 1.11.0 while the lockfile pins 1.20.0. The full UI run recorded 3,029/3,030 passing, with the Axios security regression correctly failing. The full Server run recorded 319 node files + 63 Jest suites, with 35 failing entries (31 missing-dependency entries, plus security/upload/timezone fixtures); its Jest portion passed 803/806 cases. These are failed validation receipts, never treated as passes. Full local logs/results remain under `tmp/lean-evidence/` and `tmp/test-receipts/`. Final clean-install Linux CI is the authoritative full validation; no product assertions or security tests were relaxed to accommodate the local install.

Scope and gate jobs add overhead. Skipped execution and critical-path savings are separate measurements.
