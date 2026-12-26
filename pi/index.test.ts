import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { MECHANICS } from "pi-claude-compat/index.ts";

import meStack from "./index.ts";

const ROOT = resolve(import.meta.dir, "..");
const SKILL_PATH = `${ROOT}/skills/me-mode/SKILL.md`;
const REMINDER =
  "New task? Playbook match or rigor needed -> apply /me-stack:me-mode. Casual turn or user opts out -> don't.";

type Handler = (event: unknown, ctx: unknown) => unknown;

function fakePi() {
  let active = ["read", "bash"];
  const handlers = new Map<string, Handler[]>();
  const pi = {
    registerTool(tool: { name: string; defaultActive?: boolean }) {
      if (tool.defaultActive !== false) active.push(tool.name);
    },
    registerCommand() {},
    registerFlag() {},
    registerShortcut() {},
    getActiveTools: () => [...active],
    setActiveTools(names: string[]) {
      active = names;
    },
    getCommands: () => [
      {
        name: "skill:me-mode",
        source: "skill",
        sourceInfo: { path: SKILL_PATH },
      },
    ],
    on(name: string, handler: Handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
  };
  meStack(pi as never);
  return {
    active: () => active,
    emit: async (name: string, event: object) => {
      const results = [];
      const full =
        name === "before_agent_start"
          ? { systemPromptOptions: { sections: {} }, ...event }
          : event;
      for (const handler of handlers.get(name) ?? [])
        results.push(await handler(full, { cwd: "/work" }));
      return results.filter((r) => r !== undefined);
    },
  };
}

const env = process.env;
afterAll(() => {
  process.env = env;
});
beforeEach(() => {
  process.env = { ...env };
  delete process.env.PI_SUBAGENT;
  delete process.env.CLAUDE_PLUGIN_OPTION_REMINDER_HOOK;
});

describe("CLAUDE_PLUGIN_ROOT", () => {
  test("is exported as the checkout root", () => {
    process.env.CLAUDE_PLUGIN_ROOT = "/another/plugin";
    fakePi();
    expect(process.env.CLAUDE_PLUGIN_ROOT).toBe(ROOT);
  });

  test("resolves in read paths and activates the compat tools", async () => {
    const pi = fakePi();
    const event = {
      toolName: "read",
      input: { path: "${CLAUDE_PLUGIN_ROOT}/skills/me-mode/SKILL.md" },
    };
    await pi.emit("tool_call", event);
    expect(event.input.path).toBe(SKILL_PATH);
    expect(pi.active()).toContain("Agent");
  });

  test("leaves bash commands for the shell to expand", async () => {
    const pi = fakePi();
    const event = {
      toolName: "bash",
      input: { command: "bun ${CLAUDE_PLUGIN_ROOT}/x.ts" },
    };
    await pi.emit("tool_call", event);
    expect(event.input.command).toBe("bun ${CLAUDE_PLUGIN_ROOT}/x.ts");
  });
});

test("the mechanics snapshot comes from the pinned pi-claude-compat", async () => {
  const pkg = (await Bun.file(`${ROOT}/package.json`).json()) as {
    dependencies: Record<string, string>;
  };
  const snapshot = (await Bun.file(
    `${ROOT}/pi/mechanics.snapshot.json`,
  ).json()) as { source: { sha: string }; mechanics: unknown };
  const pin = pkg.dependencies["pi-claude-compat"];
  expect(pin?.split("#")[1]).toBe(snapshot.source.sha);
  expect(snapshot.mechanics).toEqual(MECHANICS);

  const lock = Bun.JSONC.parse(await Bun.file(`${ROOT}/bun.lock`).text()) as {
    workspaces: Record<string, { dependencies?: Record<string, string> }>;
    packages: Record<string, unknown[]>;
  };
  expect(lock.workspaces[""]?.dependencies?.["pi-claude-compat"]).toBe(pin);
  expect(lock.packages["pi-claude-compat"]?.[0]).toBe(
    `pi-claude-compat@github:ShotaTanemura/pi-extensions#${snapshot.source.sha.slice(0, 7)}`,
  );
});

describe("reminder", () => {
  const prompt = { messageType: "user", prompt: "hi" };

  test("injects the hook's line when the option is on", async () => {
    process.env.CLAUDE_PLUGIN_OPTION_REMINDER_HOOK = "true";
    expect(await fakePi().emit("before_agent_start", prompt)).toEqual([
      {
        message: {
          customType: "me-stack-reminder",
          content: REMINDER,
          display: false,
        },
      },
    ]);
  });

  test("stays silent when the option is off", async () => {
    expect(await fakePi().emit("before_agent_start", prompt)).toEqual([]);
  });

  test("skips runs a custom message starts", async () => {
    process.env.CLAUDE_PLUGIN_OPTION_REMINDER_HOOK = "true";
    const event = { messageType: "custom", message: {} };
    expect(await fakePi().emit("before_agent_start", event)).toEqual([]);
  });

  test("skips child agent processes", async () => {
    process.env.CLAUDE_PLUGIN_OPTION_REMINDER_HOOK = "true";
    process.env.PI_SUBAGENT = "1";
    expect(await fakePi().emit("before_agent_start", prompt)).toEqual([]);
  });
});
