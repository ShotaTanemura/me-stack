---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
---

# Arena

Fan out N parallel attempts at the same task. Read every candidate end to end. Pick the strongest as the base. Graft the best ideas from the others into it. Verify the synthesized result.

## Start

Open a TodoWrite list with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Cross-judge
4. Pick
5. Graft
6. Verify

## Phase A: Frame

The N candidates receive the same task brief, and each also gets its own approach lens (step 3). The brief is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric. State what success looks like for *this* task, then turn it into 3-6 concrete gradeable criteria. The rubric is the picker's tool in Phase D. Candidates see the task brief and their own lens, never the rubric.
3. Pick the runners and their approach lenses. Use the `judge` role when the work is judgment-sensitive and the `worker` role when it is generation-bound. The model roles table in [me-mode](../me-mode/SKILL.md) maps each role to a model. The runners share a model family, so identical prompts converge. Give each runner a different approach lens in its prompt (for example data-first, call-site-first, smallest diff, or most general). A lens sets where a runner starts, not what it may produce. Spawn more when the arena covers multiple design directions. Use the same lens N times only when the work is generation-bound rather than judgment-sensitive.
4. Assign output paths. Each candidate writes to its own location, per the **separate-before-serializing-shared-state** principle skill. Spawn a runner that edits the repo with `isolation: "worktree"`. A runner that writes only a design or report writes inside one run directory. Create it once, before spawning, with `mkdir -p "<projects-dir>" && mktemp -d "<projects-dir>/arena-<task-slug>-XXXXXX"`, where `<projects-dir>` is `${CLAUDE_PLUGIN_DATA}/projects/<project-key>` and `<task-slug>` is a short kebab-case name for the task. `mktemp` makes the name unique and creates it atomically, so two arenas never share a directory. Each runner writes to `candidate-<n>/` inside it, and the judge and the graft read only that run directory. `<project-key>` is the main checkout's absolute path with every non-alphanumeric character replaced by `-`, then `-`, then the first 8 hex characters of the SHA-1 of that path (`printf %s "<path>" | shasum | cut -c1-8`). The hash keeps `/repo/a.b` and `/repo/a-b` apart.

## Phase B: Fan out

Spawn all N subagents in one message with `subagent_type: "general-purpose"`, the step 3 `model`, and `run_in_background: true`, each with the task, its approach lens, the path to the shared grounding, its own output path, and instructions to produce both the artifact and a short rationale.

Each rationale names the alternatives the candidate considered and what it rejected.

If a candidate fails to produce output, proceed with N-1 and note the dropout in the synthesis record.

## Phase C: Cross-judge

After all Phase B candidates complete, spawn one judge with `subagent_type: "Explore"` on the `judge` role. It is a fresh agent that has not seen the parent's reasoning or any runner's. It sees the rubric and the candidates by path label, scores each criterion, and recommends a base with rationale. It runs in parallel with the parent's reading in Phase D, not with the candidates themselves. Don't spawn the judge while candidates are still writing.

## Phase D: Pick a base

Read every candidate end to end before picking.

Score each candidate against the rubric criterion by criterion, not on holistic feel. Compare against the cross-judge. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base on which candidate a future maintainer can extend most easily without breaking invariants. Prefer the cleaner boundary or smaller API when two feel tied, per the Laziness Protocol.

Record the pick and the reason in a short synthesis note alongside the base artifact, including the cross-judge's verdict.

## Phase E: Graft

Walk each losing candidate once more and identify what is worth porting into the base. The signal is usually one or two things per candidate, not most of it.

Fold each graft in by hand, per the **redesign-from-first-principles** principle skill. Don't paste mechanically. The result has to remain coherent under one mental model.

Record what was grafted, from which candidate, and what was rejected and why.

When N candidates converge on the same shape, that is a strong agreement signal. Note the convergence in the record and ship the consensus shape. No graft is needed. When N candidates wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

The synthesized artifact has to hold up under the same scrutiny as any other output, per the **prove-it-works** principle skill.

If verification surfaces a problem the arena did not catch, either Phase A was wrong (re-frame and re-run) or one candidate caught it and you missed the graft (go back to Phase E). Don't paper over.

## Outputs

One synthesized artifact. One short synthesis note alongside, naming the base, the grafts (with source candidate), the rejections, the dropouts if any, and the verification result.
