import { afterEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startFakeOpenAI } from "./fakes/openai.ts";
import { check, normalize, type TranscriptEvent } from "./outcome.ts";
import { type Options, runSmoke } from "./run.ts";
import { SCENARIOS } from "./scenarios.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const FAKE_CLAUDE = join(import.meta.dirname, "fakes", "claude.ts");
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function harness(fault?: string): Options {
  const home = mkdtempSync(join(tmpdir(), "smoke-home-"));
  const agent = join(home, "pi-agent");
  mkdirSync(agent);
  const server = startFakeOpenAI();
  cleanups.push(() => {
    void server.stop();
    rmSync(home, { recursive: true, force: true });
  });
  writeFileSync(
    join(agent, "models.json"),
    JSON.stringify({
      providers: {
        fake: {
          baseUrl: server.url,
          apiKey: "not-a-secret",
          api: "openai-completions",
          models: [{ id: "parent-1" }],
        },
      },
    }),
  );
  writeFileSync(join(agent, "auth.json"), "{}");
  const claudeBin = join(home, "claude");
  writeFileSync(
    claudeBin,
    `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CLAUDE}" "$@"\n`,
    { mode: 0o755 },
  );
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    PI_CODING_AGENT_DIR: agent,
    FAKE_CLAUDE_FAULT: fault,
  };
  for (const name of [
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_PLUGIN_ROOT",
    "CLAUDE_PLUGIN_OPTION_REMINDER_HOOK",
    "PI_SUBAGENT",
  ]) {
    delete env[name];
  }
  return {
    root: ROOT,
    runtimes: ["claude", "pi"],
    scenarios: SCENARIOS,
    claudeBin,
    piBin: join(ROOT, "node_modules", ".bin", "pi"),
    piModel: "fake/parent-1",
    timeoutMs: 90_000,
    dryRun: false,
    env,
  };
}

async function smoke(options: Options) {
  const lines: string[] = [];
  const ok = await runSmoke(options, (line) => lines.push(line));
  return { ok, lines };
}

describe("runSmoke with a fake claude and a real pi on a fake model", () => {
  it("passes every scenario on both runtimes", async () => {
    const { ok, lines } = await smoke(harness());
    expect(lines.filter((line) => /^(PASS|FAIL)/.test(line))).toEqual([
      "PASS skill-loads claude",
      "PASS skill-loads pi",
      "PASS worker-subagent claude",
      "PASS worker-subagent pi",
      "PASS plugin-root claude",
      "PASS plugin-root pi",
      "PASS own-session claude",
      "PASS own-session pi",
    ]);
    expect(lines.at(-1)).toBe("smoke: 8 of 8 runs passed");
    expect(ok).toBe(true);
  }, 120_000);

  it("reports a Claude run that never spawned the subagent", async () => {
    const { ok, lines } = await smoke({
      ...harness("drop-agent"),
      scenarios: SCENARIOS.filter((s) => s.id === "worker-subagent"),
    });
    expect(lines).toContain("FAIL worker-subagent claude");
    expect(lines).toContain("  tool agent was not called (called: skill)");
    expect(lines).toContain(
      "  no subagent ran on the worker role (subagents: none)",
    );
    expect(lines).toContain("PASS worker-subagent pi");
    expect(ok).toBe(false);
  }, 60_000);

  it("fails a pi run that does not load the package", async () => {
    const options = harness();
    const { ok, lines } = await smoke({
      ...options,
      root: options.env.HOME ?? "",
      runtimes: ["pi"],
      scenarios: SCENARIOS.filter((s) => s.id === "worker-subagent"),
    });
    expect(lines[0]).toBe("FAIL worker-subagent pi");
    expect(ok).toBe(false);
  }, 60_000);

  it("reports a subagent that got the wrong role", async () => {
    const { lines } = await smoke({
      ...harness("wrong-model"),
      runtimes: ["claude"],
      scenarios: SCENARIOS.filter((s) => s.id === "worker-subagent"),
    });
    expect(lines).toContain(
      "  no subagent ran on the worker role (subagents: scout)",
    );
  });

  it("reports an answer without the marker", async () => {
    const { lines } = await smoke({
      ...harness("no-marker"),
      runtimes: ["claude"],
      scenarios: SCENARIOS.filter((s) => s.id === "skill-loads"),
    });
    expect(lines).toContain("  answer lacks SMOKE-SKILL-OK");
  });

  it("reports a runtime that exits non-zero", async () => {
    const { ok, lines } = await smoke({
      ...harness("crash"),
      runtimes: ["claude"],
      scenarios: SCENARIOS.filter((s) => s.id === "skill-loads"),
    });
    expect(lines).toEqual([
      "FAIL skill-loads claude",
      "  exit 3: fake claude: refusing to start",
      "smoke: 0 of 1 runs passed",
    ]);
    expect(ok).toBe(false);
  });

  it("reports a run that left no session behind", async () => {
    const { lines } = await smoke({
      ...harness("no-session"),
      runtimes: ["claude"],
      scenarios: SCENARIOS.filter((s) => s.id === "skill-loads"),
    });
    expect(lines[1]).toMatch(/^ {2}no claude session found for \/.*smoke-/);
  });

  it("kills a run that outlasts the timeout", async () => {
    const options = harness();
    const hang = join(options.env.HOME ?? "", "hang");
    writeFileSync(hang, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    const { lines } = await smoke({
      ...options,
      claudeBin: hang,
      runtimes: ["claude"],
      scenarios: SCENARIOS.slice(0, 1),
      timeoutMs: 200,
    });
    expect(lines[1]).toBe("  timed out after 200 ms");
  });

  it("reports a runtime that is not installed and still finishes the run", async () => {
    const { ok, lines } = await smoke({
      ...harness(),
      piBin: "/nonexistent/pi",
      scenarios: SCENARIOS.slice(0, 1),
    });
    expect(lines[0]).toBe("PASS skill-loads claude");
    expect(lines).toContain("FAIL skill-loads pi");
    expect(lines.at(-1)).toBe("smoke: 1 of 2 runs passed");
    expect(ok).toBe(false);
  });

  it("prints the commands of a dry run and starts nothing", async () => {
    const options = harness();
    const { ok, lines } = await smoke({
      ...options,
      dryRun: true,
      scenarios: SCENARIOS.slice(0, 1),
    });
    expect(lines).toEqual([
      `dry run skill-loads claude: ${options.claudeBin} -p --plugin-dir ${ROOT} --allowedTools Bash,Read,Skill,Agent --max-budget-usd 0.50`,
      `  stdin: ${SCENARIOS[0]?.prompt}`,
      `dry run skill-loads pi: ${options.piBin} -p --offline -e ${ROOT} --model fake/parent-1 -- ${SCENARIOS[0]?.prompt}`,
    ]);
    expect(existsSync(join(options.env.HOME ?? "", ".claude"))).toBe(false);
    expect(ok).toBe(true);
  });
});

describe("command line", () => {
  const run = (...args: string[]) =>
    Bun.spawnSync(
      [process.execPath, join(import.meta.dirname, "run.ts"), ...args],
      {
        stdout: "pipe",
        stderr: "pipe",
      },
    );

  it("narrows a dry run to one scenario and one runtime", () => {
    const result = run(
      "--dry-run",
      "--scenario",
      "plugin-root",
      "--runtime",
      "pi",
    );
    const lines = result.stdout.toString().trimEnd().split("\n");
    expect(result.stdout.toString()).not.toContain(
      "dry run plugin-root claude",
    );
    expect(lines[0]).toStartWith("dry run plugin-root pi: pi -p --offline -e ");
    expect(result.exitCode).toBe(0);
  });

  it.each(["abc", "0", "Infinity", "99999999999"])(
    "rejects the timeout %s",
    (value) => {
      const result = run("--timeout", value);
      expect(result.stderr.toString()).toBe(
        "smoke: --timeout must be between 1 and 86400 seconds\n",
      );
      expect(result.exitCode).toBe(2);
    },
  );

  it("rejects an unknown scenario", () => {
    const result = run("--scenario", "nope");
    expect(result.stderr.toString()).toBe(
      "smoke: --scenario 'nope' is not one of skill-loads, worker-subagent, plugin-root, own-session\n",
    );
    expect(result.exitCode).toBe(2);
  });
});

describe("normalize and check", () => {
  const claude: TranscriptEvent[] = [
    { role: "tool_call", tool: "Skill", text: '{"skill":"me-stack:me-mode"}' },
    { role: "tool_call", tool: "Agent", text: '{"model":"sonnet"}' },
    { role: "tool_result", tool: "Agent", text: "child" },
    { role: "assistant", text: "SMOKE-WORKER-OK" },
  ];
  const pi: TranscriptEvent[] = [
    {
      role: "tool_call",
      tool: "read",
      text: '{"path":"/x/skills/me-mode/SKILL.md"}',
    },
    { role: "tool_call", tool: "Agent", text: '{"model":"worker"}' },
    { role: "assistant", text: "SMOKE-WORKER-OK" },
  ];

  it("folds Claude and pi spellings into one outcome", () => {
    expect(normalize(claude, "claude")).toEqual({
      tools: ["agent", "skill"],
      skills: ["me-mode"],
      subagentRoles: ["worker"],
      toolResults: ["child"],
      answer: "SMOKE-WORKER-OK",
    });
    expect(normalize(pi, "pi")).toEqual({
      tools: ["agent", "read"],
      skills: ["me-mode"],
      subagentRoles: ["worker"],
      toolResults: [],
      answer: "SMOKE-WORKER-OK",
    });
  });

  it("does not count a plain read of SKILL.md as a skill load on Claude Code", () => {
    const events: TranscriptEvent[] = [
      {
        role: "tool_call",
        tool: "Read",
        text: '{"file_path":"/x/skills/me-mode/SKILL.md"}',
      },
    ];
    expect(normalize(events, "claude").skills).toEqual([]);
  });

  it("reports the older Task tool name as agent", () => {
    const events: TranscriptEvent[] = [
      { role: "tool_call", tool: "Task", text: '{"model":"sonnet"}' },
    ];
    expect(normalize(events, "claude").tools).toEqual(["agent"]);
  });

  it("reads a full model id as its role", () => {
    const events: TranscriptEvent[] = [
      {
        role: "tool_call",
        tool: "Agent",
        text: '{"model":"claude-sonnet-4-5"}',
      },
    ];
    expect(normalize(events, "claude").subagentRoles).toEqual(["worker"]);
  });

  it("names every missed assertion", () => {
    const outcome = normalize([{ role: "assistant", text: "hello" }], "pi");
    expect(
      check(
        {
          skillLoaded: "me-mode",
          tools: ["bash"],
          subagentRole: "judge",
          resultContains: (runtime) => `"runtime":"${runtime}"`,
          marker: "SMOKE-X-OK",
        },
        outcome,
        "pi",
      ),
    ).toEqual([
      "skill me-mode was not loaded",
      "tool bash was not called (called: none)",
      "no subagent ran on the judge role (subagents: none)",
      'no tool result contains "runtime":"pi"',
      "answer lacks SMOKE-X-OK",
    ]);
  });
});
