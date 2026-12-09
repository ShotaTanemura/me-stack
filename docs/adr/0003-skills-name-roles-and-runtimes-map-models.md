# Skills name model roles, and each runtime maps a role to models

me-stack runs on Claude Code and on pi, and the owner moved to pi to choose model vendors again. Skills now name a role instead of a model, and each runtime maps the role to models. The `judge` role covers prose, judgment and the hardest code changes. The `worker` role covers ordinary code delegates, runners, explorers and trivial mechanical edits. The `scout` role covers read-only fact finding. Claude Code maps judge, worker and scout to Opus, Sonnet and Haiku. pi maps each role to a list of models across vendors, and also accepts opus, sonnet and haiku as aliases of the three roles.

## Consequences

The `model` parameter of the Claude Code Agent tool is an enum of Claude model names, so a skill can't tell Claude Code to pass a role name. Skills name the role in prose. One table in the me-mode skill's Subagents section maps each role to a Claude model. When the `model` parameter lists the role names, the agent passes the role name. Otherwise it passes the Claude model from that table, which pi reads as the matching role.

The `model` field in `agents/*.md` frontmatter is Claude Code configuration, so it keeps a Claude alias such as `opus`. pi reads that alias as the matching role.

Role names, model lists and rotation on pi come with pi-extensions C3b. Once they ship, panels such as arena, interrogate and swarm mix vendors on pi by rotating through a role's model list. On Claude Code every panel member runs a Claude model, so panels still get variety from different approach prompts.

## Considered Options

The deleted ADR 0002 wrote Claude models into each skill, with Opus for judgment and Sonnet for runners, explorers and workers. It dropped pstack's setup skill, which mapped a model to each role, because three Claude models and one owner did not justify a configuration layer. Running on pi brought vendor choice back, and vendor choice needs a mapping per runtime. A role name keeps that mapping out of the skills, so a skill reads the same on both runtimes.
