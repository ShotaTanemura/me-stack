import type { Expectation, ModelRole, Runtime } from "./scenarios.ts";

export interface TranscriptEvent {
  readonly role: string;
  readonly text: string;
  readonly tool?: string;
}

export interface Outcome {
  readonly tools: readonly string[];
  readonly skills: readonly string[];
  readonly subagentRoles: readonly string[];
  readonly toolResults: readonly string[];
  readonly answer: string;
}

// Claude Code passes the model that ADR 0003 maps a role to, and pi accepts
// either spelling, so both fold into one role name.
const ROLE_OF: [RegExp, ModelRole][] = [
  [/judge|opus/, "judge"],
  [/worker|sonnet/, "worker"],
  [/scout|haiku/, "scout"],
];

function roleOf(model: string): string {
  return ROLE_OF.find(([pattern]) => pattern.test(model))?.[1] ?? model;
}

function input(event: TranscriptEvent): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(event.text);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function skillOf(event: TranscriptEvent, runtime: Runtime): string | undefined {
  const args = input(event);
  const tool = event.tool?.toLowerCase();
  if (tool === "skill" && typeof args.skill === "string") {
    return args.skill.split(":").at(-1);
  }
  // pi has no Skill tool until a skill loads, so reading SKILL.md is how it
  // loads one. On Claude Code a plain read must not count.
  if (runtime === "pi" && tool === "read") {
    const path = args.file_path ?? args.path;
    if (typeof path === "string") {
      return /skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1];
    }
  }
  return undefined;
}

export function normalize(
  events: readonly TranscriptEvent[],
  runtime: Runtime,
): Outcome {
  const calls = events.filter((event) => event.role === "tool_call");
  const answers = events.filter((event) => event.role === "assistant");
  return {
    tools: [...new Set(calls.map((e) => (e.tool ?? "").toLowerCase()))].sort(),
    skills: calls
      .map((e) => skillOf(e, runtime))
      .filter((name) => name !== undefined),
    subagentRoles: calls
      .filter((e) => ["agent", "task"].includes((e.tool ?? "").toLowerCase()))
      .map((e) => {
        const model = input(e).model;
        return typeof model === "string" ? roleOf(model) : "no model";
      }),
    toolResults: events
      .filter((event) => event.role === "tool_result")
      .map((event) => event.text),
    answer: answers.at(-1)?.text ?? "",
  };
}

export function check(
  expectation: Expectation,
  outcome: Outcome,
  runtime: Runtime,
): string[] {
  const failures: string[] = [];
  const { skillLoaded, tools, subagentRole, resultContains, marker } =
    expectation;
  if (skillLoaded !== undefined && !outcome.skills.includes(skillLoaded)) {
    failures.push(`skill ${skillLoaded} was not loaded`);
  }
  for (const tool of tools ?? []) {
    if (!outcome.tools.includes(tool)) {
      failures.push(
        `tool ${tool} was not called (called: ${outcome.tools.join(", ") || "none"})`,
      );
    }
  }
  if (
    subagentRole !== undefined &&
    !outcome.subagentRoles.includes(subagentRole)
  ) {
    failures.push(
      `no subagent ran on the ${subagentRole} role (subagents: ${outcome.subagentRoles.join(", ") || "none"})`,
    );
  }
  if (resultContains !== undefined) {
    const wanted = resultContains(runtime);
    if (!outcome.toolResults.some((text) => text.includes(wanted))) {
      failures.push(`no tool result contains ${wanted}`);
    }
  }
  if (!outcome.answer.includes(marker)) {
    failures.push(`answer lacks ${marker}`);
  }
  return failures;
}
