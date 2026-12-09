---
name: reflect
description: Review the current session with three parallel subagents, surface durable lessons about me-stack, and file each approved lesson as a GitHub issue. Use when the user says reflect.
disable-model-invocation: true
---

# Reflect

Mine the current conversation for durable lessons about me-stack, then file each approved lesson as a self-feedback issue. This skill never edits a skill. The install is read-only, and a later `/me-mode fix #N` session in the checkout makes the change. See ADR 0001.

## When to invoke

Invoke when the user says "reflect" or "/reflect". Skip when the conversation is trivial, off-topic, or already covered by an existing skill the parent followed correctly. One-offs are not lessons.

## Process

### 1. Locate the active transcript

The parent finds its own transcript before fanning out. Claude Code stores each session at `~/.claude/projects/<slug>/<session-id>.jsonl`, where `<slug>` is the working directory's absolute path with every non-alphanumeric character replaced by `-`. Subagent logs sit in a per-session directory next to it. Do not glob across `~/.claude/projects/*/`. That crosses project boundaries and reads private sessions from unrelated work.

```bash
ls -t ~/.claude/projects/<slug>/*.jsonl | head -5
```

For each candidate, search it for the conversation's opening user prompt, and take the match. The session in progress is usually the newest file. If no path resolves, write a tight digest of the session and pass that instead.

### 2. Spawn three reviewers in parallel

One message, three `Agent` calls with `subagent_type: general-purpose`, so reviewers can reach MCP tools for context lookups (tickets, chat threads, traces referenced in the transcript).

| Lens | Role | Prompt template |
| --- | --- | --- |
| Judgment | `judge` | `references/judgment-reviewer.md` |
| Tooling | `worker` | `references/tooling-reviewer.md` |
| Divergent | `judge` | `references/divergent-reviewer.md` |

The model roles table in [me-mode](../me-mode/SKILL.md) maps each role to a model. Pass each template verbatim, substituting the transcript path or digest where marked. Reviewers return findings in the `Agent` response body.

### 3. Synthesize

One `Agent` call with `subagent_type: general-purpose` on the `judge` role. The synthesizer's quality check includes spot-verifying citations, which can require MCP access. Use `references/synthesizer.md` verbatim, with each reviewer's full output inlined where marked. The synthesizer returns a structured Accepted / Rejected / Backlog list.

### 4. Structural enforcement check

Sanity-check the synthesizer's Accepted list. For any item that would be enforced more reliably by a lint rule, script, metadata flag, or runtime check, move it from Accepted to Backlog. See the **encode-lessons-in-structure** principle skill.

### 5. File

Present the synthesizer's full Accepted / Rejected / Backlog output to the user and wait for explicit approval. The user picks which Accepted and Backlog items to file and may redirect any routing.

For each approved item, follow the **me-feedback** skill's steps 3 to 8 with the `self-feedback` label. The row's Problem becomes the issue's Problem, the transcript moment becomes its Evidence, and the Routing and Proposal become its Proposed change. One item makes one issue. Me-feedback's confirmation step still applies to every issue, so nothing reaches GitHub without the user's pick.

### 6. Summarize for the user

Short list, no preamble:

- Issues filed: `<issue URL>`. One line each.
- Comments added to existing issues: `<issue URL>`. One line each.
- Dropped: one line per rejected finding, with the synthesizer's reason.
