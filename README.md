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

A plain pi session shows only pi's own tools. The `Skill`, `Agent`, `SendMessage`, `AskUserQuestion` and `TodoWrite` tools turn on when a skill loads, from `/skill:me-mode` or when the model reads a skill's `SKILL.md`. They stay on for the rest of the session.

### Model roles on pi

Skills name the roles `judge`, `worker` and `scout`. Each role uses the active pi model until you map it to a list of `provider/model` IDs in `claude-compat.json` in pi's agent directory, `~/.pi/agent` unless `PI_CODING_AGENT_DIR` points elsewhere. Spawns of one role rotate through its list, so a panel mixes vendors. Start from [pi/claude-compat.example.json](pi/claude-compat.example.json) and keep the models that you have keys for. pi skips an entry with no API key and warns about it at session start. me-stack never writes this file.

### Reminder on pi

To add the one-line me-mode reminder to every prompt, set `CLAUDE_PLUGIN_OPTION_REMINDER_HOOK=true` in the environment that starts pi. This is the variable that the Claude Code `reminder_hook` option sets, and pi runs the same `hooks/reminder.sh`. Child agents don't get the reminder.

### CLAUDE_PLUGIN_ROOT on pi

The extension sets `CLAUDE_PLUGIN_ROOT` to the me-stack checkout when pi loads it. The `bash` tool expands it in commands such as `bun ${CLAUDE_PLUGIN_ROOT}/skills/...`, and the extension replaces `${CLAUDE_PLUGIN_ROOT}` in `read` tool paths. Other tools, such as `edit`, `grep` and `find`, get the literal text. Child agents inherit the variable.

### Known gaps on pi

- `CLAUDE_PLUGIN_ROOT` is one variable for the whole pi process, so it names me-stack even when another Claude Code plugin loads in the same session.
- `CLAUDE_PLUGIN_DATA`, `$ARGUMENTS`, plan mode, Monitor, ScheduleWakeup and background Bash notifications have no pi path yet. `bun run lint:skills` prints the full parity report.
- `reflect`, `recall` and the worktree audit script read only Claude Code transcripts.
- On Windows, pi's `powershell` tool does not expand `${CLAUDE_PLUGIN_ROOT}`, so the skill scripts need `bash`.
- The reminder needs `sh` on PATH when it is on. It also reaches prompts that another extension sends with `pi.sendUserMessage()`, which Claude Code's prompt hook never sees.

## Status

Phase 1 (core): principles, prompt-only skills, `me-mode`, `me-agent`, `how`, `why`, `me-feedback`. Phase 2 (multi-agent): `arena`, `interrogate`, `architect`, `swarm`, `no-comments`, `comment-sicko`. Phase 3 (scripts and transcripts): the dependency-free `watch-pr` and `orch` Bun tools, `recall`, `reflect`, `show-me-your-work`, `create-verification-skill`, `maintain-verification-skill`, `me-help`.

The scripts need `bun` on PATH. Not ported from pstack: `automate-me`, `setup-pstack`, `make-bot-ui`, the `benny` automation pack, and the guide pages.
