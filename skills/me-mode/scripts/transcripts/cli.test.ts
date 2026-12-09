import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { main } from "./cli.ts";

const CLI = join(import.meta.dirname, "cli.ts");
const NOW = Date.parse("2026-01-10T00:00:00Z");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function home(): string {
  const dir = mkdtempSync(join(tmpdir(), "transcripts-"));
  dirs.push(dir);
  return dir;
}

function write(path: string, lines: readonly unknown[], isoMtime?: string) {
  mkdirSync(dirname(path), { recursive: true });
  const body = lines
    .map((line) => (typeof line === "string" ? line : JSON.stringify(line)))
    .join("\n");
  writeFileSync(path, `${body}\n`);
  if (isoMtime !== undefined) {
    const when = new Date(isoMtime);
    utimesSync(path, when, when);
  }
}

const CLAUDE_LINES = [
  { type: "queue-operation", operation: "enqueue" },
  {
    type: "user",
    cwd: "/work/app",
    timestamp: "2026-01-02T03:04:05.000Z",
    message: { role: "user", content: "fix the login bug" },
  },
  {
    type: "assistant",
    cwd: "/work/app",
    timestamp: "2026-01-02T03:04:06.000Z",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "Reading the file." },
        {
          type: "tool_use",
          id: "t1",
          name: "Read",
          input: { file_path: "/work/app/a.ts" },
        },
      ],
    },
  },
  {
    type: "user",
    cwd: "/work/app",
    timestamp: "2026-01-02T03:04:07.000Z",
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          content: [{ type: "text", text: "export const a = 1" }],
        },
      ],
    },
  },
  "{not json",
  {
    type: "assistant",
    cwd: "/work/app",
    timestamp: "2026-01-02T03:04:08.000Z",
    message: { role: "assistant", content: "Done." },
  },
];

const PI_LINES = [
  {
    type: "session",
    version: 3,
    id: "bbbb-2222",
    timestamp: "2026-01-03T00:00:00.000Z",
    cwd: "/work/app",
  },
  {
    type: "model_change",
    id: "m1",
    parentId: null,
    provider: "p",
    modelId: "m",
  },
  {
    type: "message",
    id: "e1",
    parentId: "m1",
    timestamp: "2026-01-03T00:00:01.000Z",
    message: {
      role: "user",
      content: [{ type: "text", text: "add a flag" }],
    },
  },
  {
    type: "message",
    id: "e2",
    parentId: "e1",
    timestamp: "2026-01-03T00:00:02.000Z",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "plan" },
        { type: "text", text: "Listing files." },
        {
          type: "toolCall",
          id: "c1",
          name: "bash",
          arguments: { command: "ls" },
        },
      ],
    },
  },
  {
    type: "message",
    id: "e3",
    parentId: "e2",
    timestamp: "2026-01-03T00:00:03.000Z",
    message: {
      role: "toolResult",
      toolCallId: "c1",
      toolName: "bash",
      content: [{ type: "text", text: "a.ts" }],
    },
  },
  {
    type: "message",
    id: "e4",
    parentId: "e3",
    timestamp: "2026-01-03T00:00:04.000Z",
    message: { role: "bashExecution", command: "ls", output: "a.ts" },
  },
  "not json either",
];

function fixture() {
  const root = home();
  const claude = join(root, ".claude/projects/-work-app/aaaa-1111.jsonl");
  const pi = join(
    root,
    ".pi/agent/sessions/--work-app--/2026-01-03T00-00-00-000Z_bbbb-2222.jsonl",
  );
  write(claude, CLAUDE_LINES, "2026-01-05T00:00:00Z");
  write(pi, PI_LINES, "2026-01-06T00:00:00Z");
  return { root, claude, pi, env: { HOME: root } };
}

async function run(argv: string[], env: Record<string, string>) {
  const result = await main(argv, env, NOW);
  return {
    code: result.code,
    err: result.err,
    json: result.out
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe("read", () => {
  it("normalizes a Claude Code session and reports what it skipped", async () => {
    const { env, claude } = fixture();
    const { code, json } = await run(["read", "aaaa-1111"], env);
    expect(code).toBe(0);
    expect(json).toEqual([
      {
        runtime: "claude",
        session: "aaaa-1111",
        cwd: "/work/app",
        timestamp: "2026-01-02T03:04:05.000Z",
        role: "user",
        text: "fix the login bug",
        file: claude,
        line: 2,
      },
      {
        runtime: "claude",
        session: "aaaa-1111",
        cwd: "/work/app",
        timestamp: "2026-01-02T03:04:06.000Z",
        role: "assistant",
        text: "Reading the file.",
        file: claude,
        line: 3,
      },
      {
        runtime: "claude",
        session: "aaaa-1111",
        cwd: "/work/app",
        timestamp: "2026-01-02T03:04:06.000Z",
        role: "tool_call",
        text: '{"file_path":"/work/app/a.ts"}',
        tool: "Read",
        file: claude,
        line: 3,
      },
      {
        runtime: "claude",
        session: "aaaa-1111",
        cwd: "/work/app",
        timestamp: "2026-01-02T03:04:07.000Z",
        role: "tool_result",
        text: "export const a = 1",
        tool: "Read",
        file: claude,
        line: 4,
      },
      {
        runtime: "claude",
        session: "aaaa-1111",
        cwd: "/work/app",
        timestamp: "2026-01-02T03:04:08.000Z",
        role: "assistant",
        text: "Done.",
        file: claude,
        line: 6,
      },
      {
        summary: {
          runtime: "claude",
          session: "aaaa-1111",
          file: claude,
          total: 5,
          returned: 5,
          nextOffset: null,
          skipped: { "queue-operation": 1, "assistant.thinking": 1 },
          malformed: [5],
        },
      },
    ]);
  });

  it("normalizes a pi session and reports what it skipped", async () => {
    const { env, pi } = fixture();
    const { code, json } = await run(["read", "bbbb"], env);
    expect(code).toBe(0);
    const base = {
      runtime: "pi",
      session: "bbbb-2222",
      cwd: "/work/app",
      file: pi,
    };
    expect(json).toEqual([
      {
        ...base,
        timestamp: "2026-01-03T00:00:01.000Z",
        role: "user",
        text: "add a flag",
        line: 3,
      },
      {
        ...base,
        timestamp: "2026-01-03T00:00:02.000Z",
        role: "assistant",
        text: "Listing files.",
        line: 4,
      },
      {
        ...base,
        timestamp: "2026-01-03T00:00:02.000Z",
        role: "tool_call",
        text: '{"command":"ls"}',
        tool: "bash",
        line: 4,
      },
      {
        ...base,
        timestamp: "2026-01-03T00:00:03.000Z",
        role: "tool_result",
        text: "a.ts",
        tool: "bash",
        line: 5,
      },
      {
        summary: {
          runtime: "pi",
          session: "bbbb-2222",
          file: pi,
          total: 4,
          returned: 4,
          nextOffset: null,
          skipped: {
            model_change: 1,
            "assistant.thinking": 1,
            "message.bashExecution": 1,
          },
          malformed: [7],
        },
      },
    ]);
  });

  it("pages with offset and limit and filters by role", async () => {
    const { env } = fixture();
    const page = await run(
      ["read", "aaaa-1111", "--offset", "1", "--limit", "2"],
      env,
    );
    expect(page.json.map((event) => event["text"])).toEqual([
      "Reading the file.",
      '{"file_path":"/work/app/a.ts"}',
      undefined,
    ]);
    expect(page.json[2]?.["summary"]).toMatchObject({
      total: 5,
      returned: 2,
      nextOffset: 3,
    });
    const calls = await run(
      ["read", "aaaa-1111", "--roles", "tool_call,tool_result"],
      env,
    );
    expect(calls.json.map((event) => event["role"])).toEqual([
      "tool_call",
      "tool_result",
      undefined,
    ]);
  });

  it("cuts long text to --max-chars", async () => {
    const { env } = fixture();
    const { json } = await run(
      [
        "read",
        "aaaa-1111",
        "--roles",
        "user",
        "--limit",
        "1",
        "--max-chars",
        "7",
      ],
      env,
    );
    expect(json[0]?.["text"]).toBe("fix the…[+10 chars]");
  });

  it("reads a session by file path", async () => {
    const { env, pi } = fixture();
    const { json } = await run(["read", pi, "--limit", "1"], env);
    expect(json[0]?.["session"]).toBe("bbbb-2222");
    expect(json[0]?.["runtime"]).toBe("pi");
  });

  it("fails on an unknown session and on an ambiguous prefix", async () => {
    const { env, root } = fixture();
    write(join(root, ".claude/projects/-work-app/aaaa-9999.jsonl"), []);
    const missing = await run(["read", "zzzz"], env);
    expect([missing.code, missing.err]).toEqual([
      2,
      "transcripts: no session 'zzzz'\n",
    ]);
    const ambiguous = await run(["read", "aaaa"], env);
    expect([ambiguous.code, ambiguous.err]).toEqual([
      2,
      "transcripts: 'aaaa' matches 2 sessions\n",
    ]);
  });
});

describe("list", () => {
  it("lists both runtimes newest first", async () => {
    const { env, claude, pi } = fixture();
    const { json } = await run(["list"], env);
    expect(json).toEqual([
      {
        runtime: "pi",
        id: "bbbb-2222",
        file: pi,
        project: "--work-app--",
        cwd: "/work/app",
        modified: "2026-01-06T00:00:00Z",
        kind: "session",
      },
      {
        runtime: "claude",
        id: "aaaa-1111",
        file: claude,
        project: "-work-app",
        cwd: "/work/app",
        modified: "2026-01-05T00:00:00Z",
        kind: "session",
      },
    ]);
  });

  it("filters by cwd, runtime, since and limit", async () => {
    const { env, root } = fixture();
    write(
      join(
        root,
        ".pi/agent/sessions/--other--/2026-01-07T00-00-00-000Z_cccc-3333.jsonl",
      ),
      [{ type: "session", version: 3, id: "cccc-3333", cwd: "/other" }],
      "2026-01-07T00:00:00Z",
    );
    const ids = async (...args: string[]) =>
      (await run(["list", ...args], env)).json.map((row) => row["id"]);
    expect(await ids("--cwd", "/work/app")).toEqual(["bbbb-2222", "aaaa-1111"]);
    expect(await ids("--cwd", "/other")).toEqual(["cccc-3333"]);
    expect(await ids("--runtime", "claude")).toEqual(["aaaa-1111"]);
    expect(await ids("--since", "4d")).toEqual(["cccc-3333", "bbbb-2222"]);
    expect(await ids("--since", "2026-01-06")).toEqual([
      "cccc-3333",
      "bbbb-2222",
    ]);
    expect(await ids("--limit", "1")).toEqual(["cccc-3333"]);
  });

  it("keeps two directories that share a Claude project slug apart", async () => {
    const root = home();
    const project = join(root, ".claude/projects/-a-b-c");
    write(join(project, "one.jsonl"), [{ type: "user", cwd: "/a/b-c" }]);
    write(join(project, "two.jsonl"), [{ type: "user", cwd: "/a/b/c" }]);
    const { json } = await run(["list", "--cwd", "/a/b-c"], { HOME: root });
    expect(json.map((row) => row["id"])).toEqual(["one"]);
  });

  it("finds the cwd of a session whose first record is larger than 64 KB", async () => {
    const root = home();
    write(join(root, ".claude/projects/-big/big.jsonl"), [
      { type: "user", message: { content: "x".repeat(100_000) } },
      { type: "user", cwd: "/big" },
    ]);
    const { json } = await run(["list", "--cwd", "/big"], { HOME: root });
    expect(json.map((row) => row["id"])).toEqual(["big"]);
  });

  it.skipIf(process.getuid?.() === 0)(
    "skips a session file it cannot read",
    async () => {
      const root = home();
      const project = join(root, ".claude/projects/-p");
      write(join(project, "ok.jsonl"), [{ type: "user", cwd: "/p" }]);
      write(join(project, "locked.jsonl"), [{ type: "user", cwd: "/p" }]);
      chmodSync(join(project, "locked.jsonl"), 0o000);
      const { json } = await run(["list", "--cwd", "/p"], { HOME: root });
      expect(json.map((row) => row["id"])).toEqual(["ok"]);
    },
  );

  it("matches a mentioned path only at a path boundary, and lists subagent logs on request", async () => {
    const { env, root } = fixture();
    const project = join(root, ".claude/projects/-work-app");
    write(
      join(project, "s-1.jsonl"),
      ['{"type":"user","x":"/wt/a-1-r2/file"}'],
      "2026-01-01T00:00:00Z",
    );
    write(
      join(project, "s-2.jsonl"),
      ['{"type":"user","x":"cd /wt/a-1"}', '{"y":"/wt/a-1\\"}'],
      "2026-01-02T00:00:00Z",
    );
    write(
      join(project, "s-3", "subagents", "agent-7.jsonl"),
      ['{"x":"/wt/a-1\\"}'],
      "2026-01-04T00:00:00Z",
    );
    const rows = async (...args: string[]) =>
      (
        await run(["list", "--mentions-path", "/wt/a-1", ...args], env)
      ).json.map((row) => [row["id"], row["kind"], row["parent"]]);
    expect(await rows()).toEqual([["s-2", "session", undefined]]);
    expect(await rows("--subagents")).toEqual([
      ["agent-7", "subagent", "s-3"],
      ["s-2", "session", undefined],
    ]);
  });

  it("honors CLAUDE_CONFIG_DIR and PI_CODING_AGENT_DIR", async () => {
    const root = home();
    write(join(root, "cc/projects/-p/one.jsonl"), [
      { type: "user", cwd: "/p" },
    ]);
    write(join(root, "pa/sessions/--p--/2026-01-01T00-00-00-000Z_two.jsonl"), [
      { type: "session", version: 3, cwd: "/p" },
    ]);
    const { json } = await run(["list"], {
      HOME: join(root, "empty"),
      CLAUDE_CONFIG_DIR: join(root, "cc"),
      PI_CODING_AGENT_DIR: join(root, "pa"),
    });
    expect(json.map((row) => [row["runtime"], row["id"]]).sort()).toEqual([
      ["claude", "one"],
      ["pi", "two"],
    ]);
  });

  it("returns an empty list when neither sessions directory exists", async () => {
    expect(await run(["list"], { HOME: home() })).toEqual({
      code: 0,
      err: "",
      json: [],
    });
  });
});

describe("usage", () => {
  it("rejects bad input with exit code 2", async () => {
    const env = { HOME: home() };
    expect((await run(["list", "--runtime", "codex"], env)).err).toBe(
      "transcripts: --runtime must be claude or pi\n",
    );
    expect((await run(["list", "--limit", "x"], env)).err).toBe(
      "transcripts: --limit must be a number\n",
    );
    expect((await run(["read"], env)).code).toBe(2);
    expect((await run(["wat"], env)).err).toBe(
      "transcripts: unknown command 'wat'\n",
    );
    expect((await run(["list", "--nope"], env)).code).toBe(2);
  });

  it("runs as a program", () => {
    const { root } = fixture();
    const result = Bun.spawnSync(
      [process.execPath, CLI, "list", "--limit", "1"],
      {
        env: {
          ...process.env,
          HOME: root,
          CLAUDE_CONFIG_DIR: "",
          PI_CODING_AGENT_DIR: "",
        },
        stdout: "pipe",
      },
    );
    expect(JSON.parse(result.stdout.toString())).toMatchObject({
      runtime: "pi",
      id: "bbbb-2222",
    });
  });
});
