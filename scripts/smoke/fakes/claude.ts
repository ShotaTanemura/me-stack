// Stands in for `claude -p` in tests. It reads the prompt from stdin, picks a
// scripted run by the SMOKE marker in it, and writes the session file that
// Claude Code would leave under ~/.claude/projects. FAKE_CLAUDE_FAULT breaks
// one thing so the runner's failure reporting can be exercised.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { claudeSlug } from "../../../skills/me-mode/scripts/transcripts/sessions.ts";

const fault = process.env.FAKE_CLAUDE_FAULT;
if (fault === "crash") {
  console.error("fake claude: refusing to start");
  process.exit(3);
}

const prompt = await Bun.stdin.text();
const marker = /SMOKE-[A-Z]+-OK/.exec(prompt)?.[0] ?? "SMOKE-NONE";
const cwd = realpathSync(process.cwd());
let counter = 0;

const record = (type: "user" | "assistant", content: unknown) => ({
  type,
  cwd,
  timestamp: new Date().toISOString(),
  message: { role: type, content },
});
const call = (name: string, input: object, result: string) => {
  const id = `toolu_${++counter}`;
  return [
    record("assistant", [{ type: "tool_use", id, name, input }]),
    record("user", [{ type: "tool_result", tool_use_id: id, content: result }]),
  ];
};

const skill = () =>
  call(
    "Skill",
    { skill: "me-stack:me-mode" },
    "Launching skill: me-stack:me-mode",
  );
const steps: Record<string, () => object[]> = {
  "SMOKE-SKILL-OK": skill,
  "SMOKE-WORKER-OK": () => [
    ...skill(),
    ...(fault === "drop-agent"
      ? []
      : call(
          "Agent",
          {
            description: "child",
            prompt: "Reply with SMOKE-CHILD-DONE",
            model: fault === "wrong-model" ? "haiku" : "sonnet",
          },
          "SMOKE-CHILD-DONE",
        )),
  ],
  "SMOKE-ROOT-OK": () =>
    call(
      "Bash",
      {
        command:
          "bun ${CLAUDE_PLUGIN_ROOT}/skills/me-mode/scripts/transcripts/cli.ts --help",
      },
      "Usage: transcripts <command> [options]",
    ),
  "SMOKE-OWN-OK": () =>
    call(
      "Bash",
      {
        command:
          'bun ${CLAUDE_PLUGIN_ROOT}/skills/me-mode/scripts/transcripts/cli.ts list --cwd "$PWD" --limit 5',
      },
      `{"runtime":"claude","id":"fake","cwd":"${cwd}"}`,
    ),
};

if (fault !== "no-session") {
  const dir = join(
    process.env.CLAUDE_CONFIG_DIR ||
      join(process.env.HOME || homedir(), ".claude"),
    "projects",
    claudeSlug(cwd),
  );
  mkdirSync(dir, { recursive: true });
  const records = [
    record("user", prompt),
    ...(steps[marker]?.() ?? []),
    record("assistant", [
      { type: "text", text: fault === "no-marker" ? "done" : marker },
    ]),
  ];
  writeFileSync(
    join(dir, `${crypto.randomUUID()}.jsonl`),
    records.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
}
console.log(marker);
