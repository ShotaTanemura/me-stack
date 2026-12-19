# Lead judgment

The main agent owns synthesis and fixes. Reviewers are read-only and see only a slice. Judge every finding against the full intent, scope, and codebase.

## Finding record

Normalize every report into one record before merging: severity (`critical`, `warning`, or `nit`), lens, location (file and symbol or line), evidence, suggested fix, behavior risk, confidence (`high`, `medium`, or `low`), and identity (file, symbol, and root cause).

Map named-agent reports into this record:

- `code-simplifier`: Current cost becomes evidence, Simpler form becomes suggested fix, and Risk becomes behavior risk. Infer severity and confidence from impact and evidence.
- `comment-sicko`: each touched file and comment target becomes location and evidence. Keep the deletion count and skips in the round report. Infer severity and confidence. Treat a `MUST KILL` reshape as open unless it is small and in scope.

## Deduplicate and merge

- Merge findings with the same identity, even when different lenses raised them. Keep the list of lenses and reviewers.
- Consensus across reviewers raises confidence, but a shared model family makes agreement weaker evidence.
- Keep disagreements visible in the report. Order each report list by severity.

## Validate high-impact uncertainty

Spawn one fresh `Explore` reviewer with role `judge` when a correctness, security, or type finding is uncertain and would cause a code change. Give it the intent, the scope, the finding, and the evidence. Ask it to confirm or refute the finding with a concrete path.

Do not validate every finding. Do not spawn validators for simplification, comments, tests, or clear defects.

## Accept

Accept a finding when it is concrete, in scope, and the smallest fix is clear.

- Correctness, security, type, and test findings can change broken behavior to match the intent.
- Simplification and comment findings must preserve behavior.
- For comment findings, apply the adjudication, suppression audit, and constraint handling in [the no-comments skill](../../no-comments/SKILL.md). A comment finding can remove a comment or flag a `MUST KILL` target. It cannot add a new explanation comment. Leave a constraint comment in place and offer an encoding for caller approval instead of deleting it. In an unattended run, leave the constraint comment in place and report the encoding offer open. Never delete a constraint comment without approval.
- A missing test finding is accepted when the test is narrow and the project already has a test pattern for it.
- Severity orders findings but does not gate acceptance. A concrete in-scope nit is accepted.

## Reject or leave open

Reject a finding when it is wrong, speculative, preference-only, a linter concern, pre-existing, or outside the diff. Record the reason.

Leave a finding open instead of applying it when the fix needs a bigger redesign, expands scope, changes public behavior not required by the intent, or touches code the caller excluded. Report it as open. Leave a `MUST KILL` reshape open unless the reshape is small and in scope.

## Repeated findings

Track accepted findings across rounds by file, symbol, and root cause, not wording. When a finding reappears in a round after a fix, treat that round as the retry and mark it for one retry fix. A first reappearance in the final allowed round still gets its retry fix and is reported as not re-reviewed. If it reappears again in a later round after the retry fix, stop early before applying fixes in that round and report it unresolved.

## Checks

After applying fixes, run the narrowest relevant tests, typecheck, or lint for the changed files. Record the exact command, exit status, and outcome. Re-run the check after any repair. Allow one repair attempt for a fix that breaks a check, then revert that fix and report it open if the check still fails. If no focused check exists, report the gap as open instead of recording a pass.
