# me-stack

A personal Claude Code plugin: go deep first, write less code, verify everything. It is a fork of [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan, rebuilt for Claude Code and improved through feedback.

See [GLOSSARY.md](GLOSSARY.md) for the vocabulary and [docs/adr](docs/adr) for the decisions behind the shape.

## Install

This repo is both the plugin and its marketplace.

```
/plugin marketplace add ShotaTanemura/me-stack
/plugin install me-stack@me-stack
```

While developing, load it live with `claude --plugin-dir <checkout>` and run `/reload-plugins` after edits.

## Use

Start a task with `/me-mode <goal and a check that can pass or fail>`. The mode picks a playbook and runs the other skills as the steps need them. Set the plugin's `reminder_hook` option to `true` to have every prompt carry a one-line reminder to apply it.

Report a problem with `/me-feedback <what went wrong>`. It files a GitHub issue after you confirm the text.

## Status

Phase 1 (core): principles, prompt-only skills, `me-mode`, `me-agent`, `how`, `why`, `me-feedback`. Phase 2 (multi-agent): `arena`, `interrogate`, `architect`, `swarm`, `no-comments`, `comment-sicko`, `simplify`, `code-review`. Phase 3 (scripts and transcripts): the dependency-free `watch-pr` and `orch` Bun tools, `recall`, `reflect`, `show-me-your-work`, `create-verification-skill`, `maintain-verification-skill`, `me-help`.

The scripts need `bun` on PATH. Not ported from pstack: `automate-me`, `setup-pstack`, `make-bot-ui`, the `benny` automation pack, and the guide pages.
