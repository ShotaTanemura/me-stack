---
name: simplify
description: "Use for \"simplify\", \"clean this up before commit\", \"strip the slop\", or before committing a diff. Reviews changed code for reuse, simplification, efficiency, and altitude, then applies the behavior-preserving fixes. Quality only. Use code-review to hunt bugs."
---

# Simplify

Make the changed code smaller and more direct without changing behavior. Run it inline. Do not spawn a subagent.

## Scope

Use the caller's files or diff. Otherwise use the working tree against the branch's base. The base is the PR base from `gh pr view --json baseRefName`, else origin's default branch from `git symbolic-ref --short refs/remotes/origin/HEAD`, else `main`. Never use the branch's own upstream, which for a pushed feature branch is `origin/<feature>` and makes the diff empty. The diff is `git diff $(git merge-base HEAD <base>)` plus every file in `git ls-files --others --exclude-standard`, since a plain diff omits new files. Touch only lines in scope.

## Steps

1. Run the project's checks first (the commands in AGENTS.md or CLAUDE.md, else the test and lint scripts). Record the result as the baseline. If the baseline fails, report it and stop.
2. Read the diff, then read the code around it. Look for each of these:
   - **Reuse.** A helper, type, or constant that already exists in the repo and replaces new code.
   - **Simplification.** A branch, wrapper, parameter, or layer that can go. Apply the dimensions in `../interrogate/references/code-quality-review.md`, kept to changes that preserve behavior.
   - **Efficiency.** Independent work run in sequence, repeated reads, avoidable allocation on a hot path. Skip micro-optimizations.
   - **Altitude.** Logic placed in the wrong layer, or a one-caller wrapper that hides the real call.
3. Apply each fix. Prefer deleting over rearranging. Match the surrounding style.
4. Run the same checks. They must match the baseline or improve it. Undo any fix that breaks them by editing that one change back by hand. Never use `git checkout` or `git restore` on a file, because the file may hold the user's uncommitted work.
5. Report what changed, what you left alone and why, and the before and after check results.

## Limits

- Do not fix bugs here. Report one you notice and leave it. Use the **code-review** skill to hunt bugs.
- Do not touch code outside the scope, even when it is worse.
- Do not add comments or abstractions. A fix that needs a new abstraction is not a simplification.
