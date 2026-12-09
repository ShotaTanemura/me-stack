import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  type ExtensionAPI,
  isToolCallEventType,
} from "@earendil-works/pi-coding-agent";
import claudeCompat from "pi-claude-compat/index.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REMINDER = join(ROOT, "hooks", "reminder.sh");

export default function meStack(pi: ExtensionAPI): void {
  process.env.CLAUDE_PLUGIN_ROOT = ROOT;

  // Registered before the compat layer, whose own tool_call handler activates
  // its tools only when a read path already names a skill file.
  pi.on("tool_call", (event) => {
    if (isToolCallEventType("read", event))
      event.input.path = event.input.path.replaceAll(
        "${CLAUDE_PLUGIN_ROOT}",
        ROOT,
      );
  });

  claudeCompat(pi);

  pi.on("before_agent_start", async (event) => {
    // Claude Code runs UserPromptSubmit hooks for the user's prompts only, and
    // pi-claude-compat marks its child agent processes with PI_SUBAGENT.
    if (event.messageType !== "user" || process.env.PI_SUBAGENT === "1") return;
    const { stdout } = await promisify(execFile)("sh", [REMINDER]);
    const text = stdout.trim();
    if (!text) return;
    return {
      message: {
        customType: "me-stack-reminder",
        content: text,
        display: false,
      },
    };
  });
}
