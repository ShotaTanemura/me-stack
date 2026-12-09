import { afterEach, describe, expect, it } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

const SCRIPT = join(import.meta.dirname, "worktree-audit.sh");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, ...cmd: string[]) {
  const result = Bun.spawnSync(cmd, {
    cwd,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

function put(path: string, text: string, mtime: Date) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  utimesSync(path, mtime, mtime);
}

function audit(
  names: readonly string[],
  seed: (ctx: {
    home: string;
    repo: string;
    slug: string;
    wt: (n: string) => string;
  }) => void,
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "audit-")));
  dirs.push(root);
  const repo = join(root, "repo");
  mkdirSync(repo);
  sh(repo, "git", "init", "-q", "-b", "main");
  sh(repo, "git", "commit", "-q", "--allow-empty", "-m", "init");
  for (const name of names) {
    sh(
      repo,
      "git",
      "worktree",
      "add",
      "-q",
      join(root, "wts", name),
      "-b",
      name,
    );
  }
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const home = join(root, "home");
  seed({
    home,
    repo,
    slug: repo.replace(/[^A-Za-z0-9]/g, "-"),
    wt: (n) => join(root, "wts", n),
  });
  const result = Bun.spawnSync(["bash", relative(root, SCRIPT), repo], {
    cwd: root,
    env: {
      ...process.env,
      HOME: home,
      TZ: "UTC",
      CLAUDE_CONFIG_DIR: "",
      PI_CODING_AGENT_DIR: "",
      PATH: `${bin}:${dirname(process.execPath)}:${process.env["PATH"] ?? ""}`,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode).toBe(0);
  return result.stdout
    .toString()
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .map(([, , merged, dirty, remote, pr, last, bucket, path]) => [
      basename(path ?? ""),
      merged,
      dirty,
      remote,
      pr,
      last,
      bucket,
    ])
    .sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
}

describe("worktree-audit LAST_CHAT", () => {
  it("dates the newest Claude chat that names each worktree", () => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = audit(
      ["wt-1", "wt-1-r2", "wt-3", "wt-4", "wt-5"],
      ({ home, repo, slug, wt }) => {
        const project = join(home, ".claude/projects", slug);
        put(
          join(project, "a.jsonl"),
          `{"cwd":"${repo}","x":"${wt("wt-1")}/src"}\n`,
          new Date("2020-03-04T12:00:00Z"),
        );
        put(
          join(project, "b.jsonl"),
          `{"cwd":"${repo}","x":"${wt("wt-1-r2")}/src"}\n`,
          new Date("2024-01-02T12:00:00Z"),
        );
        put(
          join(project, "c", "subagents", "agent-9.jsonl"),
          `${JSON.stringify({ cwd: wt("wt-3"), x: JSON.stringify({ p: wt("wt-3") }) })}\n`,
          new Date("2022-07-08T12:00:00Z"),
        );
        put(
          join(project, "d.jsonl"),
          `{"cwd":"${repo}","x":"${wt("wt-4")}"}\n`,
          new Date(),
        );
      },
    );
    expect(rows).toEqual([
      ["wt-1", "no", "clean", "no-remote", "-", "2020-03-04", "review"],
      ["wt-1-r2", "no", "clean", "no-remote", "-", "2024-01-02", "review"],
      ["wt-3", "no", "clean", "no-remote", "-", "2022-07-08", "review"],
      ["wt-4", "no", "clean", "no-remote", "-", today, "verify-recent-chat"],
      ["wt-5", "no", "clean", "no-remote", "-", "-", "review"],
    ]);
  });

  it("also dates pi sessions of the main checkout", () => {
    const rows = audit(["wt-2"], ({ home, repo, wt }) => {
      put(
        join(
          home,
          ".pi/agent/sessions/--repo--/2021-05-06T12-00-00-000Z_abc.jsonl",
        ),
        `{"type":"session","version":3,"id":"abc","cwd":"${repo}"}\n{"type":"message","message":{"role":"user","content":"cd ${wt("wt-2")}/src"}}\n`,
        new Date("2021-05-06T12:00:00Z"),
      );
    });
    expect(rows).toEqual([
      ["wt-2", "no", "clean", "no-remote", "-", "2021-05-06", "review"],
    ]);
  });
});
