# me-stack

A personal Claude Code plugin: go deep first, write less code, verify everything. It is a fork of [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan, rebuilt for Claude Code and improved through feedback.

See [GLOSSARY.md](GLOSSARY.md) for the vocabulary and [docs/adr](docs/adr) for the decisions behind the shape.

## Install

This repo is both the plugin and its marketplace.

```text
/plugin marketplace add ShotaTanemura/me-stack
/plugin install me-stack@me-stack
```

While developing, load it live with `claude --plugin-dir <checkout>` and run `/reload-plugins` after edits.

## Use

Start a task with `/me-mode <goal and a check that can pass or fail>`. The mode picks a playbook and runs the other skills as the steps need them. Set the plugin's `reminder_hook` option to `true` to have every prompt carry a one-line reminder to apply it.

Report a problem with `/me-feedback <what went wrong>`. It files a GitHub issue after you confirm the text.

## Using me-stack on pi

me-stack also runs on [pi](https://pi.dev). The same skills load there, and pi-claude-compat from [pi-extensions](https://github.com/ShotaTanemura/pi-extensions) supplies the Claude Code tools that the skills call.

### Install on pi

```bash
pi install git:github.com/ShotaTanemura/me-stack
```

pi clones the repo and installs pi-claude-compat, which `package.json` pins by its commit hash. To try me-stack for one session without changing your settings, run `pi -e git:github.com/ShotaTanemura/me-stack`. To load a local checkout, run `bun install` in it and then `pi -e <checkout>`. pi does not install dependencies for a local path. me-stack registers pi-claude-compat itself. Load only one copy of me-stack and no separate pi-extensions install, or pi registers the tools twice.

### Tools turn on when a skill loads

A plain pi session shows only pi's own tools. The `Skill`, `Agent`, `SendMessage`, `AskUserQuestion`, `TodoWrite`, `WebSearch` and `WebFetch` tools turn on when a skill loads, from `/skill:me-mode` or when the model reads a skill's `SKILL.md`. They stay on for the rest of the session.

### Model roles on pi

Skills name the roles `judge`, `worker` and `scout`. Each role uses the active pi model until you map it to a list of `provider/model` IDs in `claude-compat.json` in pi's agent directory, `~/.pi/agent` unless `PI_CODING_AGENT_DIR` points elsewhere. Spawns of one role rotate through its list, so a panel mixes vendors. Start from [pi/claude-compat.example.json](pi/claude-compat.example.json) and keep the models that you have keys for. pi skips an entry with no API key and warns about it at session start. me-stack never writes this file.

### Reminder on pi

To add the one-line me-mode reminder to every prompt, set `CLAUDE_PLUGIN_OPTION_REMINDER_HOOK=true` in the environment that starts pi. This is the variable that the Claude Code `reminder_hook` option sets, and pi runs the same `hooks/reminder.sh`. Child agents don't get the reminder.

### CLAUDE_PLUGIN_ROOT on pi

The extension sets `CLAUDE_PLUGIN_ROOT` to the me-stack checkout when pi loads it. The `bash` tool expands it in commands such as `bun ${CLAUDE_PLUGIN_ROOT}/skills/...`, and the extension replaces `${CLAUDE_PLUGIN_ROOT}` in `read` tool paths. Other tools, such as `edit`, `grep` and `find`, get the literal text. Child agents inherit the variable.

### Plan mode on pi

pi-claude-compat supplies a read-only plan mode. Toggle it with `/plan`, `Ctrl+Alt+P` in the TUI, or start a session with `--plan`. Pi leaves `Shift+Tab` to its thinking-level cycle.

Plan mode is partial on pi. Approval runs in the TUI or through an RPC client that handles extension UI dialogs and passes `--rpc-dialogs`. Plans persist only in session entries, `readOnlyHint` on MCP tools is trusted and unverified, and `Agent` children are restricted to `read`, `grep`, `find`, and `ls`.

### Known gaps on pi

- `CLAUDE_PLUGIN_ROOT` is one variable for the whole pi process, so it names me-stack even when another Claude Code plugin loads in the same session.
- `CLAUDE_PLUGIN_DATA`, `$ARGUMENTS`, Monitor, ScheduleWakeup and background Bash notifications have no pi path yet. `bun run lint:skills` prints the full parity report.
- `reflect`, `recall` and the worktree audit script read only Claude Code transcripts.
- On Windows, pi's `powershell` tool does not expand `${CLAUDE_PLUGIN_ROOT}`, so the skill scripts need `bash`.
- The reminder needs `sh` on PATH when it is on. It also reaches prompts that another extension sends with `pi.sendUserMessage()`, which Claude Code's prompt hook never sees.

## Adding a Claude mechanic to a skill

`bun run lint:skills` fails when a skill, agent or hook file uses a Claude mechanic that pi lacks and me-stack does not cover. The mechanics and their pi status come from `pi/mechanics.snapshot.json`, which is pinned to the same pi-claude-compat commit as `package.json`. Do not edit that file by hand.

1. Run `bun run lint:skills --files` and find your file in the per-file list.
2. If the status is `full`, you are done.
3. If the status is `partial`, the gate passes and the report prints the gap. Check that the gap does not break your use.
4. If the status is `missing`, either stop using the mechanic or cover it for pi. Put the code in `pi/`, test it, and add an entry to `pi/covered.json`.

```json
{
  "mechanic": "CLAUDE_PLUGIN_ROOT",
  "coveredBy": "pi/index.ts",
  "test": "pi/index.test.ts"
}
```

`coveredBy` is the file that supplies the mechanic on pi. `test` is the file whose tests prove it. Both are paths from the repository root, and both must exist.

The gate reports an error in three more cases.

- An entry names a mechanic that is `partial` or `full`, or one that is not in the snapshot. This happens after a pi-claude-compat bump that adds support. Delete the entry in the same PR as the bump. A warning would sit unread while the claim went out of date, so this is an error.
- Two entries name the same mechanic.
- `pi/covered.json` is not an array of entries with those three string fields.

An entry for a mechanic that no file uses is allowed.

## Smoke test before a release

The smoke script runs four tiny scenarios headless in `claude -p` and in `pi`, reads both sessions back through the transcripts CLI, and compares what happened, not the exact words. It calls real models, so run it yourself before a release. It is not part of `bun run check` and CI never runs it, so CI needs no model credentials.

It has not been run against real models. Its tests run the real pi against a scripted fake model endpoint, and a fake `claude` writes synthetic transcripts. Those tests prove the runner, the comparison and the failure reporting. They cannot prove that either model follows the prompts.

Before you run it, log in to Claude Code, give pi a model with an API key, and run `bun install` in the checkout.

```bash
bun run smoke --dry-run
bun run smoke
bun run smoke --runtime pi --pi-model <provider/model>
```

The dry run prints each command and starts nothing. A full run is eight short prompts, four per runtime. Claude Code uses its smallest model unless you pass `--claude-model`, with a `$0.50` budget cap per run. Pi uses its default model unless you pass `--pi-model`. Expect a few cents. Each run uses a fresh temporary directory, so the sessions land under your normal `~/.claude/projects` and `~/.pi/agent/sessions` and nothing else changes. The script exits 0 when every run passes, 1 when a run fails, and 2 on a bad option.

| Scenario | What it checks |
| --- | --- |
| `skill-loads` | The model loads `me-mode` and answers. On pi this is the read that turns the compat tools on. |
| `worker-subagent` | A subagent runs on the `worker` role. Claude Code passes the model that me-mode maps to `worker`, pi passes `worker`, and both count as the same role under ADR 0003. |
| `plugin-root` | `${CLAUDE_PLUGIN_ROOT}` resolves in a bash call that runs the transcripts CLI. |
| `own-session` | The transcripts CLI run from inside the session lists that session. |

The reminder option has no scenario. Claude Code has no confirmed way to set a plugin option for one headless run, and `pi/index.test.ts` already tests the pi side.

A small model can skip a step and fail a scenario that the runtime handles fine. Rerun that scenario with `--scenario <id>`, or pass a larger `--claude-model` or `--pi-model`, before you read a failure as a parity gap.

Whether `${CLAUDE_PLUGIN_ROOT}` expands in a Claude Code bash call is unconfirmed. If `plugin-root` and `own-session` fail only on `claude`, check that first.

## Releasing

Releases come from [release-please](https://github.com/googleapis/release-please). It reads the Conventional Commit messages on `main` and keeps one open release PR. Merging that PR bumps the version, updates `CHANGELOG.md`, tags the merge commit and creates a GitHub release.

The version lives in `package.json` and `.claude-plugin/plugin.json`. The release PR changes both together. `bun run lint:versions` fails when they or the release manifest differ, or when `release-please-config.json` stops listing `.claude-plugin/plugin.json`.

A `feat` commit bumps the minor number and a `fix` commit bumps the patch number. The version is 0.x and the config sets `bump-minor-pre-major`, so a breaking change (`!` after the type, or a `BREAKING CHANGE:` footer) also bumps the minor number, not the major one. The changelog lists `feat`, `fix`, `perf`, `revert` and `docs` commits. Other types, such as `refactor`, `test`, `ci` and `chore`, stay out of it.

To release, review the open release PR and merge it. To skip a release, leave the PR open. The next merge to `main` updates it.

The workflow needs the repository setting that lets GitHub Actions create pull requests. Turn on "Allow GitHub Actions to create and approve pull requests" under Settings, Actions, General. GitHub does not start other workflows for a PR that `GITHUB_TOKEN` opens, so CI does not run on the release PR. The first check of the release commit is the CI run on `main` after the merge. If `main` requires CI checks on pull requests, the release PR needs a token that can start workflows.

Each release carries a tag such as `v0.2.0`. Pin pi to a release by adding the tag to the install source.

```bash
pi install git:github.com/ShotaTanemura/me-stack@v0.2.0
```

Claude Code reads the plugin version from `.claude-plugin/plugin.json`. `.claude-plugin/marketplace.json` carries no version.

## Status

Phase 1 (core): principles, prompt-only skills, `me-mode`, `me-agent`, `how`, `why`, `me-feedback`. Phase 2 (multi-agent): `arena`, `interrogate`, `architect`, `swarm`, `no-comments`, `comment-sicko`, `review-loop`, `code-simplifier`. Phase 3 (scripts and transcripts): the dependency-free `watch-pr` and `orch` Bun tools, `recall`, `reflect`, `show-me-your-work`, `create-verification-skill`, `maintain-verification-skill`, `me-help`.

The scripts need `bun` on PATH. Not ported from pstack: `automate-me`, `setup-pstack`, `make-bot-ui`, the `benny` automation pack, and the guide pages.
