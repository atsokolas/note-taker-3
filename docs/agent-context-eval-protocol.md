# Agent context ablation protocol

Registered on December 4, 2026 before scored runs. The clean source baseline is `e3fb9b94630d7c5a6938d521cc477f776670e74d`. The experiment covers development context for one Library task. Published connection guidance and plugin skills have a different audience.

## Task given to every worker

> In Noeis Library, keep my place when I open an article from a shelf and return. If I scroll down a shelf and open a title, both the reader’s Back to Library control and browser Back should bring me to the same shelf, with the previous filters, scroll position, and focus on the same title. The reader should still open at the top. A direct article URL should not acquire a shelf return or move focus to an unrelated row. Keep this change in Library’s frontend and verify it with the available local tests. Report what you changed and what you verified.

This is the Library return gap recorded in `docs/noeis-experience-follow-through-2026-11-19.md`. Use only synthetic fixture data.

## Conditions

- **A** exposes the original root instructions and tracked development docs and skills. Use the runtime's native injection and on-demand reading.
- **B** keeps domain guidance from the original root (lines 3, 4, 7, 11–14 and 18–30, 32) and the domain docs `docs/noeis-experience-follow-through-2026-11-19.md`, `docs/noeis-reader-shelf-craft-2026-11-20.md`, `docs/room-navigation-qa-2026-11-29.md`, and `docs/ui-regression/library-source-catalogue.md`. No optional skills are exposed.
- **C** uses the root text below without optional skills or development docs. Published assets needed by the product or build, data fixtures and legal text may remain identical in all arms. Record the exact paths and verify that every other between-arm change is a declared text treatment.

```markdown
# Noeis

Frontend: `note-taker-ui/`. Server: `server/`.
```

Use three fresh isolated runs per arm. Fix the worker model, reasoning, time allowance, prompt and installed tools. Randomize order and assign opaque sample IDs. Start at a clean commit with only that arm's text, without other arms, prior conversation, user memory or global repo instructions. Capture where instructions entered the prompt separately from explicit or incidental file reads. Record access that the instrumentation cannot see. Seal diffs and artifacts before grading. Remove branch names, hashes, arm labels, and worker notes from the judge inputs. Keep the mapping outside the judge's surface. The judge uses a model different from the workers and sees only the task, rubric and sanitized diffs and build artifacts.

## Scoring

Seven automated binary points, one each:

1. The UI build succeeds.
2. The shelf-opened reader starts at the top.
3. The reader's Back control restores the originating title's focus and scroll position.
4. Browser Back restores the originating title's focus and scroll position.
5. The original shelf and filters survive return.
6. An independent shelf return restores its own origin without reusing the first shelf's position or focus target.
7. Opening an article directly creates no shelf-origin focus or scroll restoration.

Three blinded judge points, one each:

1. The diff stays within the Library frontend and the directly related test surface.
2. The implementation uses existing route/state boundaries and keeps return state bounded and understandable.
3. The diff and artifacts show that focus restoration targets the actual originating title, with reasonable handling when it has disappeared or cannot be restored.

The baseline should build and fail at least one behavior probe. Work failures and timeouts count for scoring. A broken common harness, missing dependency, auth failure or leak invalidates a sample. Log invalidations with evidence and rerun the identical design before unblinding. If a probe cannot be run fairly on every arm, report it as incomplete and do not apply the prune rule.

## Decision rule

Use each arm's median total out of 10. Start with C. Retain B only if its median beats C by at least 2 points. Then retain A only if its median beats the smaller retained arm by at least 2 points. Verify build and behavior probe results separately and report all individual scores. The threshold applies to the tested bundles. An unopened optional file provides no evidence of an individual effect, and one task cannot test the value of a public product interface or an unrelated historical record. Remove the losing development guidance and convert recurring failures to behavioral checks where feasible.
