---
name: me-help
description: Guides the owner through me-stack, /me-mode, and picking the skill, playbook, or principle for a task. Type /me-help with a question.
disable-model-invocation: true
---

# Me help

Answer the question about me-stack, hand the owner a prompt they can send, and name the file the answer came from. For a help question, don't start the work. The owner asked how, and a me-stack run spends real tokens, so let them send the prompt.

A message that asks for work, such as "use me-stack to fix this bug", is not a help question. Read [`me-mode`](../me-mode/SKILL.md) and do the work under it.

This file maps questions to the skills that hold the answers. Those files own the details. Read the file you route to before you quote it, and trust it when it disagrees with this map.

## Find out what they need

Infer the need from the message and the conversation. A named situation, such as "which skill reviews a PR?", goes straight to its section. If the need is still unclear, ask one `AskUserQuestion` with these options, then answer only the section they pick:

- Start a task with `/me-mode`
- Pick a skill for a situation
- Fix a run that went wrong
- Improve me-stack

If the project has no `verify-*` skill or other app harness, agents have no scripted way to drive the app. Mention `/create-verification-skill` when the question is about proving a change works.

## Start a task with `/me-mode`

`/me-mode` matches the task to a playbook, copies the playbook's steps into the todo list, and runs the other skills as the steps need them. A step it skips stays in the list as `skip: <reason>`. A good prompt states the goal and how to tell it's done. It doesn't list skills, because a hand-written sequence tends to drop or reorder steps the playbook would keep. Read [`references/prompting.md`](references/prompting.md) before you help word one.

The mode stays on only for the message that invokes it. Start each new task with `/me-mode`. The plugin's `reminder_hook` option adds a one-line reminder to every prompt so the mode keeps matching a fresh playbook. Turn it on in the plugin's settings. It is off by default.

`/me-mode` already uses `me-agent` for the subagents its playbook steps spawn. To get the same style from a subagent of your own, spawn it with `subagent_type: "me-stack:me-agent"`.

## Pick a skill

The default answer is `/me-mode`, which runs most of the others when its steps need them. Name a skill directly when the owner wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The owner wants to | Skill |
| --- | --- |
| Do any non-trivial task with rigor | [`/me-mode`](../me-mode/SKILL.md) |
| Know how code works now, or where new code should live | [`/how`](../how/SKILL.md) |
| Know why code is shaped this way, or where a number came from | [`/why`](../why/SKILL.md) |
| Understand a change or subsystem, explained plainly | [`/teach`](../teach/SKILL.md) |
| Catch up on their own recent work on a topic | [`/recall`](../recall/SKILL.md) |
| Know what a small diff could break outside itself | [`/blast-radius`](../blast-radius/SKILL.md) |
| Settle types and module shape before code that crosses a function boundary | [`/architect`](../architect/SKILL.md) |
| Get several attempts at one brief, merged into the best one | [`/arena`](../arena/SKILL.md) |
| Run parallel checks over slices, or race workers | [`/swarm`](../swarm/SKILL.md) |
| Have independent reviewers try to break a diff | [`/interrogate`](../interrogate/SKILL.md) |
| Review a diff from several perspectives, fix accepted findings, and re-check under a round cap | [`/review-loop`](../review-loop/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [`/tdd`](../tdd/SKILL.md) |
| Apply TypeScript rules to `.ts` or `.tsx` work | [`/typescript-best-practices`](../typescript-best-practices/SKILL.md) |
| Strip comments before review, using a reviewer that didn't write them | [`/no-comments`](../no-comments/SKILL.md) |
| Clean AI tells out of prose | [`/unslop`](../unslop/SKILL.md) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | [`/technical-writing`](../technical-writing/SKILL.md) |
| Hear the last reply again in plain words | [`/bro`](../bro/SKILL.md) |
| Give agents a scripted way to drive the app and prove behavior | [`/create-verification-skill`](../create-verification-skill/SKILL.md) |
| Bring a verification skill and its feature map back in line with the app | [`/maintain-verification-skill`](../maintain-verification-skill/SKILL.md) |
| Vet a performance number before reporting or acting on it | [`/benchmark-checklist`](../benchmark-checklist/SKILL.md) |
| Run a large or cross-cutting change, or one to review after stepping away | [`/figure-it-out`](../figure-it-out/SKILL.md) |
| Keep a decision log during a run, and review it afterward | [`/show-me-your-work`](../show-me-your-work/SKILL.md) |
| Turn what a finished session taught into issues | [`/reflect`](../reflect/SKILL.md) |
| Report a problem with me-stack | [`/me-feedback`](../me-feedback/SKILL.md) |
| Stop agents from repeating the same mistakes in this repo | [`/correct`](../correct/SKILL.md) |
| Find their way around me-stack | `/me-help` |

If a skill directory next to this one is missing from the table, read its frontmatter and route by its description. The `principle-*` directories are covered under principles below.

Close calls:

- `/how` explains what the code does. `/why` explains the reasons. `/teach` runs one or both and explains the result plainly.
- `/arena` gives every runner the same brief and merges the best parts. `/swarm` splits work into slices or a race and returns one report.
- `/architect` implements right after it settles the design. Add "with checkpoint" to review the design before it writes code.
- `/interrogate` reviews the diff. `/blast-radius` looks for breakage outside the diff and proves the one fact that makes the change safe.
- `/interrogate` returns a verdict without applying edits. `/review-loop` runs a five-lens panel, applies accepted in-scope fixes, runs checks, and repeats under a round cap.
- `/recall` rebuilds context across recent sessions. Resuming one specific session or branch is the Session pickup playbook.
- `/figure-it-out` designs one rigorous run. The Orchestrate playbook runs a program that spans days and many PRs. The Autonomous run playbook drives one task to a finish condition.

me-stack has no `/orchestrate` skill. Orchestrate is a `/me-mode` playbook. If the slash menu shows `/orchestrate`, another plugin provides it.

## Playbooks and principles

Playbooks are step lists inside `/me-mode`, not skills, so they have no slash command. Inside `/me-mode`, describing the task picks one, and these phrases name one directly:

- "babysit this pr" or "check on pr 123" runs Babysit. It drives the PR to merge-ready and stops there. It doesn't merge unless the owner asks to merge, land, or ship.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "stack them, don't ship" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

The Playbooks section of [`me-mode`](../me-mode/SKILL.md) lists every playbook and when it applies.

me-stack has no planning skill. For work that spans phases or stacked PRs, asking `/me-mode` for a plan runs the [Multi-phase plan playbook](../me-mode/playbooks/multi-phase-plan.md), which writes the plan and doesn't implement it. For a design question, the Prototype playbook or `/architect` settles it in code first.

Principles are one-rule skills that `/me-mode` reads and cites in its replies. The owner rarely invokes one. They steer with the names instead, as in "apply prove it works. show me the real output." Typing `/principle-<name>` still loads one on demand.

## Fix a run that went wrong

| Symptom | Fix |
| --- | --- |
| The mode stopped applying after a few turns | It applies to the message that invoked it. Start each task with `/me-mode`, or turn on the `reminder_hook` option. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A skill didn't load on its own | The skills load when the owner types them or when `/me-mode` runs them, and it doesn't run every skill. |
| Parallel agents overwrote each other | Give each agent its own worktree with `isolation: "worktree"`. |
| An overnight run moved but finished nothing | `/loop` needs a check that can pass or fail, not a duration. |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle. |

For a run that drifts, [`references/prompting.md`](references/prompting.md) has one-line steers.

## Improve me-stack

- `/me-feedback <what went wrong>` files a GitHub issue after the owner confirms the text.
- [`/reflect`](../reflect/SKILL.md) after a session turns its lessons into issues the owner approves.
- Fixing an issue is a normal task in the checkout: `/me-mode fix #N`.
- Fix a misbehaving skill in its own PR, not inside the feature work where it went wrong.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md) when one fits, then the path of the file the answer came from. Keep it short unless the owner asked for the whole map.
