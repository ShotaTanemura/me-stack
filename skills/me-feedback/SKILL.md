---
name: me-feedback
description: File a me-stack problem as a GitHub issue so it can be fixed later. Use for /me-feedback <problem>, or when another skill hands over a lesson to file.
disable-model-invocation: true
argument-hint: <what went wrong or what should change>
---

# me-feedback

Turn one problem with me-stack into one GitHub issue. me-stack's install is read-only, so a lesson never edits a skill in place. The issue is the record, and a later `/me-mode fix #N` session in the checkout makes the change.

Filing an issue publishes text to GitHub. Never run a `gh` command that writes until the user has confirmed the exact target and text in this chat.

## Steps

1. **Take the problem.** Use the arguments. If there are none, ask what went wrong in one `AskUserQuestion`.
2. **Pick the label.** `feedback` when the user raised it. `self-feedback` when an agent noticed it, for example a skill that handed over a lesson.
3. **Find the target repo.** Read the `repository` field of `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` and strip `https://github.com/`. Run `gh repo view <owner/repo> --json visibility -q .visibility` and say whether it is public.
4. **Search for a duplicate.** Run `gh issue list -R <owner/repo> --state open --search "<keywords>" --json number,title,url`. Read any close match with `gh issue view`.
5. **Draft one issue per distinct lesson.** Split a mixed report. Each draft has:
   - A title that names the skill or file and the failure.
   - **Problem.** What happened and what was expected.
   - **Evidence.** A short quote or command output from this session. Leave out secrets, tokens, customer data, and private paths. Redact them even when the repo is private.
   - **Proposed change.** The specific skill, playbook, or file, and the edit.
6. **Confirm.** Show the target repo and its visibility, the label, and the full draft. Offer these choices with `AskUserQuestion`: file as new, comment on the matching issue #N, edit the draft, cancel. Filing waits for the user's pick.
7. **File.** Check the label exists with `gh label list -R <owner/repo>`. If it is missing, say so and ask before `gh label create`. Then run `gh issue create -R <owner/repo> --title ... --body-file ... --label <label>` or `gh issue comment <N> -R <owner/repo> --body-file ...`. Write the body to a temp file under `$TMPDIR` first.
8. **Report.** Give the issue URL and nothing else.
