import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  type ExtensionAPI,
  isToolCallEventType,
  type ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import claudeCompat from "pi-claude-compat/index.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REMINDER = join(ROOT, "hooks", "reminder.sh");
const run = promisify(execFile);

function resolvePluginRootInReadPath(event: ToolCallEvent): void {
  if (isToolCallEventType("read", event))
    event.input.path = event.input.path.replaceAll(
      "${CLAUDE_PLUGIN_ROOT}",
      ROOT,
    );
}

export default function meStack(pi: ExtensionAPI): void {
  process.env.CLAUDE_PLUGIN_ROOT = ROOT;
  pi.on("tool_call", resolvePluginRootInReadPath);
  claudeCompat(pi);

  if (
    process.env.CLAUDE_PLUGIN_OPTION_REMINDER_HOOK !== "true" ||
    process.env.PI_SUBAGENT === "1"
  )
    return;
  pi.on("before_agent_start", async (event) => {
    if (event.messageType !== "user") return;
    const { stdout } = await run("sh", [REMINDER]);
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
