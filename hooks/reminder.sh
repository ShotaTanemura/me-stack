#!/bin/sh
# Opt-in via the plugin's reminder_hook option; stays silent otherwise.
[ "$CLAUDE_PLUGIN_OPTION_REMINDER_HOOK" = "true" ] || exit 0
echo "New task? Playbook match or rigor needed -> apply /me-stack:me-mode. Casual turn or user opts out -> don't."
