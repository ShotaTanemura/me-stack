export const RUNTIMES = ["claude", "pi"] as const;
export type Runtime = (typeof RUNTIMES)[number];

export type ModelRole = "judge" | "worker" | "scout";

// Every field is runtime-neutral. tools holds lowercase tool names, and
// {runtime} in resultContains becomes the runtime that ran the scenario.
export interface Expectation {
  readonly skillLoaded?: string;
  readonly tools?: readonly string[];
  readonly subagentRole?: ModelRole;
  readonly resultContains?: string;
  readonly marker: string;
}

export interface Scenario {
  readonly id: string;
  readonly prompt: string;
  readonly expect: Expectation;
}

const TRANSCRIPTS =
  "${CLAUDE_PLUGIN_ROOT}/skills/me-mode/scripts/transcripts/cli.ts";

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "skill-loads",
    prompt:
      "Load the me-mode skill. Then reply with exactly SMOKE-SKILL-OK and nothing else.",
    expect: { skillLoaded: "me-mode", marker: "SMOKE-SKILL-OK" },
  },
  {
    id: "worker-subagent",
    prompt:
      "Load the me-mode skill. Then spawn one subagent on the worker role and give it this prompt: Reply with SMOKE-CHILD-DONE. When it returns, reply with exactly SMOKE-WORKER-OK and nothing else.",
    expect: {
      skillLoaded: "me-mode",
      tools: ["agent"],
      subagentRole: "worker",
      marker: "SMOKE-WORKER-OK",
    },
  },
  {
    id: "plugin-root",
    prompt: `Run this command with the bash tool, unchanged: bun ${TRANSCRIPTS} --help\nIf its output starts with Usage, reply with exactly SMOKE-ROOT-OK and nothing else.`,
    expect: {
      tools: ["bash"],
      resultContains: "Usage: transcripts",
      marker: "SMOKE-ROOT-OK",
    },
  },
  {
    id: "own-session",
    prompt: `Run this command with the bash tool, unchanged: bun ${TRANSCRIPTS} list --cwd "$PWD" --limit 5\nIf its output lists a session, reply with exactly SMOKE-OWN-OK and nothing else.`,
    expect: {
      tools: ["bash"],
      resultContains: '"runtime":"{runtime}"',
      marker: "SMOKE-OWN-OK",
    },
  },
];
