#!/usr/bin/env bun
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { main as transcripts } from "../../skills/me-mode/scripts/transcripts/cli.ts";
import { check, normalize, type TranscriptEvent } from "./outcome.ts";
import {
  type Runtime,
  RUNTIMES,
  type Scenario,
  SCENARIOS,
} from "./scenarios.ts";

export interface Options {
  readonly root: string;
  readonly runtimes: readonly Runtime[];
  readonly scenarios: readonly Scenario[];
  readonly claudeBin: string;
  readonly piBin: string;
  readonly claudeModel?: string | undefined;
  readonly piModel?: string | undefined;
  readonly timeoutMs: number;
  readonly dryRun: boolean;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export interface Invocation {
  readonly argv: readonly string[];
  readonly stdin?: string;
}

export interface RunResult {
  readonly scenario: string;
  readonly runtime: Runtime;
  readonly failures: readonly string[];
  readonly summary?: string;
}

// Claude Code reads the prompt from stdin so that the variadic --allowedTools
// cannot swallow it.
export function invocation(
  runtime: Runtime,
  scenario: Scenario,
  options: Options,
): Invocation {
  if (runtime === "claude") {
    return {
      argv: [
        options.claudeBin,
        "-p",
        "--plugin-dir",
        options.root,
        "--allowedTools",
        "Bash,Read,Skill,Agent",
        "--max-budget-usd",
        "0.50",
        ...(options.claudeModel ? ["--model", options.claudeModel] : []),
      ],
      stdin: scenario.prompt,
    };
  }
  return {
    argv: [
      options.piBin,
      "-p",
      "--offline",
      "-e",
      options.root,
      ...(options.piModel ? ["--model", options.piModel] : []),
      "--",
      scenario.prompt,
    ],
  };
}

async function execute(
  { argv, stdin }: Invocation,
  cwd: string,
  options: Options,
): Promise<string | undefined> {
  // stderr goes to a file, not a pipe: a grandchild that outlives a killed
  // child would hold a pipe open and block the read past the timeout.
  const stderrFile = `${cwd}.stderr`;
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn([...argv], {
      cwd,
      env: options.env,
      stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
      stdout: "ignore",
      stderr: Bun.file(stderrFile),
    });
  } catch (error) {
    return `could not start ${argv[0]}: ${(error as Error).message}`;
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, options.timeoutMs);
  const code = await child.exited;
  clearTimeout(timer);
  const stderr = existsSync(stderrFile) ? readFileSync(stderrFile, "utf8") : "";
  rmSync(stderrFile, { force: true });
  if (timedOut) return `timed out after ${options.timeoutMs} ms`;
  if (code !== 0)
    return `exit ${code}: ${stderr.trim().split("\n").at(-1) || "no stderr"}`;
  return undefined;
}

function jsonLines(text: string): Record<string, unknown>[] {
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

async function readBack(
  runtime: Runtime,
  cwd: string,
  options: Options,
): Promise<TranscriptEvent[] | string> {
  const listed = await transcripts(
    ["list", "--cwd", cwd, "--runtime", runtime, "--limit", "1"],
    options.env,
  );
  const file = jsonLines(listed.out)[0]?.file;
  if (typeof file !== "string") return `no ${runtime} session found for ${cwd}`;
  const read = await transcripts(
    ["read", file, "--limit", "100000", "--max-chars", "1000000"],
    options.env,
  );
  if (read.code !== 0) return `transcripts read failed: ${read.err.trim()}`;
  return jsonLines(read.out).filter(
    (line) => "role" in line,
  ) as unknown as TranscriptEvent[];
}

async function runOne(
  runtime: Runtime,
  scenario: Scenario,
  options: Options,
): Promise<RunResult> {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "smoke-")));
  try {
    const problem = await execute(
      invocation(runtime, scenario, options),
      cwd,
      options,
    );
    if (problem !== undefined) {
      return { scenario: scenario.id, runtime, failures: [problem] };
    }
    const events = await readBack(runtime, cwd, options).catch(
      (error: Error) => `reading the session failed: ${error.message}`,
    );
    if (typeof events === "string") {
      return { scenario: scenario.id, runtime, failures: [events] };
    }
    const outcome = normalize(events, runtime);
    return {
      scenario: scenario.id,
      runtime,
      failures: check(scenario.expect, outcome, runtime),
      summary: `tools=[${outcome.tools.join(",")}] skills=[${outcome.skills.join(",")}] subagents=[${outcome.subagentRoles.join(",")}]`,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export async function runSmoke(
  options: Options,
  print: (line: string) => void,
): Promise<boolean> {
  let passed = 0;
  let total = 0;
  for (const scenario of options.scenarios) {
    for (const runtime of options.runtimes) {
      if (options.dryRun) {
        const { argv, stdin } = invocation(runtime, scenario, options);
        print(`dry run ${scenario.id} ${runtime}: ${argv.join(" ")}`);
        if (stdin !== undefined) print(`  stdin: ${stdin}`);
        continue;
      }
      const result = await runOne(runtime, scenario, options);
      total++;
      if (result.failures.length === 0) passed++;
      print(
        `${result.failures.length === 0 ? "PASS" : "FAIL"} ${scenario.id} ${runtime}`,
      );
      if (result.summary !== undefined) print(`  ${result.summary}`);
      for (const failure of result.failures) print(`  ${failure}`);
    }
  }
  if (!options.dryRun) print(`smoke: ${passed} of ${total} runs passed`);
  return passed === total;
}

function pick<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  name: string,
): T[] {
  if (value === undefined) return [...allowed];
  return value.split(",").map((item) => {
    const found = allowed.find((candidate) => candidate === item);
    if (found === undefined) {
      throw new Error(
        `--${name} '${item}' is not one of ${allowed.join(", ")}`,
      );
    }
    return found;
  });
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        runtime: { type: "string" },
        scenario: { type: "string" },
        "claude-bin": { type: "string", default: "claude" },
        "pi-bin": { type: "string", default: "pi" },
        "claude-model": { type: "string", default: "haiku" },
        "pi-model": { type: "string" },
        timeout: { type: "string", default: "180" },
        "dry-run": { type: "boolean", default: false },
      },
      strict: true,
    });
    const seconds = Number(values.timeout);
    if (!(seconds > 0 && seconds <= 86_400)) {
      throw new Error("--timeout must be between 1 and 86400 seconds");
    }
    const ids = pick(
      values.scenario,
      SCENARIOS.map((s) => s.id),
      "scenario",
    );
    const ok = await runSmoke(
      {
        root: dirname(dirname(import.meta.dirname)),
        runtimes: pick(values.runtime, RUNTIMES, "runtime"),
        scenarios: SCENARIOS.filter((s) => ids.includes(s.id)),
        claudeBin: values["claude-bin"],
        piBin: values["pi-bin"],
        claudeModel: values["claude-model"],
        piModel: values["pi-model"],
        timeoutMs: seconds * 1000,
        dryRun: values["dry-run"],
        env: process.env,
      },
      console.log,
    );
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    console.error(`smoke: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}
