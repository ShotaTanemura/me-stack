import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dirname, "lint-skills.ts");
const roots: string[] = [];

function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "lint-skills-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

function lint(root: string, ...args: string[]) {
  const result = Bun.spawnSync(
    [process.execPath, SCRIPT, "--root", root, ...args],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return {
    code: result.exitCode,
    out: result.stdout.toString(),
    err: result.stderr.toString(),
  };
}

function specLines(out: string): string[] {
  return (out.split("\n\n")[0] ?? "").split("\n");
}

const covers = (...mechanics: string[]) =>
  JSON.stringify(
    mechanics.map((mechanic) => ({
      mechanic,
      coveredBy: "pi/glue.ts",
      test: "pi/glue.test.ts",
    })),
  );

const skill = (name: string, body = "") =>
  `---\nname: ${name}\ndescription: Does a thing.\n---\n${body}`;

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe("spec checks", () => {
  it("accepts every spec field and both Claude extensions", () => {
    const root = makeRepo({
      "skills/full/SKILL.md": [
        "---",
        "name: full",
        "description: Does a thing.",
        "license: MIT",
        "compatibility: Needs git",
        "metadata:",
        '  version: "1.0"',
        "allowed-tools: Bash(git:*) Read",
        "disable-model-invocation: true",
        "argument-hint: <pr>",
        "---",
        "body",
      ].join("\n"),
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual(["spec errors: 0"]);
    expect(code).toBe(0);
  });

  it("fails a skill without a frontmatter block", () => {
    const root = makeRepo({ "skills/bare/SKILL.md": "# just a body\n" });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      "skills/bare/SKILL.md: frontmatter: no frontmatter block",
      "spec errors: 1",
    ]);
    expect(code).toBe(1);
  });

  it("fails frontmatter that is not valid YAML", () => {
    const root = makeRepo({
      "skills/bad/SKILL.md": "---\nname: [unclosed\n---\n",
    });
    const { code, out } = lint(root);
    expect(out).toContain("skills/bad/SKILL.md: frontmatter:");
    expect(code).toBe(1);
  });

  it("fails a missing name and a missing description", () => {
    const root = makeRepo({
      "skills/a/SKILL.md": "---\ndescription: Does a thing.\n---\n",
      "skills/b/SKILL.md": "---\nname: b\n---\n",
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      "skills/a/SKILL.md: missing `name`",
      "skills/b/SKILL.md: missing `description`",
      "spec errors: 2",
    ]);
    expect(code).toBe(1);
  });

  it("fails a name that differs from its directory", () => {
    const root = makeRepo({ "skills/dir-name/SKILL.md": skill("other-name") });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      'skills/dir-name/SKILL.md: `name` "other-name" does not match directory "dir-name"',
      "spec errors: 1",
    ]);
    expect(code).toBe(1);
  });

  it("fails a name that breaks the spec pattern", () => {
    const root = makeRepo({ "skills/Bad--Name/SKILL.md": skill("Bad--Name") });
    const { out } = lint(root);
    expect(out).toContain(
      'skills/Bad--Name/SKILL.md: `name` "Bad--Name" must be 1-64 lowercase letters, digits and single hyphens',
    );
  });

  it("fails a description over 1024 characters", () => {
    const root = makeRepo({
      "skills/long/SKILL.md": `---\nname: long\ndescription: ${"x".repeat(1025)}\n---\n`,
    });
    const { out } = lint(root);
    expect(out).toContain(
      "skills/long/SKILL.md: `description` is longer than 1024 characters",
    );
  });

  it("fails an unknown frontmatter field", () => {
    const root = makeRepo({
      "skills/odd/SKILL.md":
        "---\nname: odd\ndescription: Does a thing.\nversion: 2\n---\n",
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      "skills/odd/SKILL.md: unknown frontmatter field `version`",
      "spec errors: 1",
    ]);
    expect(code).toBe(1);
  });

  it("checks agents for name, description and known fields but not the directory", () => {
    const root = makeRepo({
      "agents/good.md":
        "---\nname: renamed\ndescription: Does a thing.\nmodel: opus\nbackground: true\n---\n",
      "agents/bad.md":
        "---\nname: bad\ndescription: Does a thing.\nlicense: MIT\n---\n",
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      "agents/bad.md: unknown frontmatter field `license`",
      "spec errors: 1",
    ]);
    expect(code).toBe(1);
  });
});

describe("link checks", () => {
  it("fails a relative link to a missing file and passes one that resolves", () => {
    const root = makeRepo({
      "skills/linker/SKILL.md": skill(
        "linker",
        "See [ok](references/there.md) and [gone](references/missing.md#top).\n",
      ),
      "skills/linker/references/there.md": "no links\n",
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual([
      'skills/linker/SKILL.md: broken link to "references/missing.md"',
      "spec errors: 1",
    ]);
    expect(code).toBe(1);
  });

  it("resolves links relative to the file that holds them", () => {
    const root = makeRepo({
      "skills/a/SKILL.md": skill("a", "[up](../b/SKILL.md)\n"),
      "skills/b/SKILL.md": skill("b"),
    });
    expect(lint(root).code).toBe(0);
  });

  it("ignores URLs, anchors, code spans and fenced code", () => {
    const root = makeRepo({
      "skills/quiet/SKILL.md": skill(
        "quiet",
        [
          "[web](https://example.com/x) [mail](mailto:a@b.c) [here](#top)",
          "`[code](nowhere.md)`",
          "```md",
          "[fenced](nowhere.md)",
          "```",
        ].join("\n"),
      ),
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual(["spec errors: 0"]);
    expect(code).toBe(0);
  });

  it("ignores links in indented fences and footnote or label lines", () => {
    const root = makeRepo({
      "skills/nest/SKILL.md": skill(
        "nest",
        [
          "1. Step",
          "",
          "   ```md",
          "   [ex](nowhere.md)",
          "   ```",
          "",
          "[^1]: Measured on M2.",
          "[Direct]: a claim",
          "[Note]: TODO",
        ].join("\n"),
      ),
    });
    const { code, out } = lint(root);
    expect(specLines(out)).toEqual(["spec errors: 0"]);
    expect(code).toBe(0);
  });

  it("checks reference-style definitions", () => {
    const root = makeRepo({
      "skills/refs/SKILL.md": skill("refs", "[x][1]\n\n[1]: gone.md\n"),
    });
    expect(lint(root).out).toContain(
      'skills/refs/SKILL.md: broken link to "gone.md"',
    );
  });
});

describe("parity report", () => {
  const files = {
    "skills/uses/SKILL.md": skill(
      "uses",
      'Spawn with `subagent_type: "general-purpose"` and `run_in_background: true`.\n',
    ),
    "skills/also/SKILL.md": skill("also", "Ask via AskUserQuestion.\n"),
    "skills/also/scripts/go.sh": "# reads ~/.claude/projects\n",
    "pi/covered.json": covers("transcripts"),
    "pi/glue.ts": "",
    "pi/glue.test.ts": "",
  };

  it("prints one row per mechanic with status, file count and examples", () => {
    const { code, out } = lint(makeRepo(files));
    const rows = out.split("\n");
    expect(rows).toContain(
      "mechanic                       pi status  files  examples",
    );
    expect(rows).toContain(
      "Agent subagent_type            full       1      skills/uses/SKILL.md",
    );
    expect(rows).toContain(
      "AskUserQuestion                partial    1      skills/also/SKILL.md",
    );
    expect(rows).toContain(
      "transcripts                    missing    1      skills/also/scripts/go.sh",
    );
    expect(rows).toContain("ScheduleWakeup                 missing    0");
    expect(code).toBe(0);
  });

  it("lists mechanics per file under --files", () => {
    const { out } = lint(makeRepo(files), "--files");
    expect(out).toContain(
      [
        "per file",
        "skills/also/SKILL.md: AskUserQuestion",
        "skills/also/scripts/go.sh: transcripts",
        "skills/uses/SKILL.md: Agent subagent_type, Agent run_in_background",
      ].join("\n"),
    );
  });

  it("detects a named model role but not the plain word", () => {
    const { out } = lint(
      makeRepo({
        "skills/roles/SKILL.md": skill(
          "roles",
          "Spawn it on the `judge` and `scout` roles.\n",
        ),
        "skills/prose/SKILL.md": skill("prose", "A judge picks the base.\n"),
      }),
    );
    expect(out.split("\n")).toContain(
      "model roles                    full       1      skills/roles/SKILL.md",
    );
  });

  it("reports a skill that uses WebSearch", () => {
    const { out } = lint(
      makeRepo({
        "skills/search/SKILL.md": skill(
          "search",
          "Use WebSearch for current facts.\n",
        ),
      }),
    );
    expect(out.split("\n")).toContain(
      "WebSearch                      partial    1      skills/search/SKILL.md",
    );
  });

  it("reports a skill that uses WebFetch", () => {
    const { out } = lint(
      makeRepo({
        "skills/fetch/SKILL.md": skill(
          "fetch",
          "Use WebFetch to read a page.\n",
        ),
      }),
    );
    expect(out.split("\n")).toContain(
      "WebFetch                       partial    1      skills/fetch/SKILL.md",
    );
  });

  it("reports a skill that uses plan mode as partial", () => {
    const { out } = lint(
      makeRepo({
        "skills/plan/SKILL.md": skill("plan", "Use EnterPlanMode first.\n"),
      }),
    );
    expect(out.split("\n")).toContain(
      "plan mode                      partial    1      skills/plan/SKILL.md",
    );
    expect(out).toContain(
      "partial: plan mode, 1 files: uses /plan, Ctrl+Alt+P, and --plan instead of Shift+Tab",
    );
  });

  it("fails when the snapshot lists a mechanic with no detector", () => {
    const root = makeRepo({
      "mechanics.json": JSON.stringify({
        source: { sha: "abc1234" },
        mechanics: [{ name: "teleport", status: "missing" }],
      }),
    });
    const { code, err } = lint(
      root,
      "--mechanics",
      join(root, "mechanics.json"),
    );
    expect(err).toContain(
      'mechanic "teleport" has no detector or unused entry',
    );
    expect(code).toBe(1);
  });
});

describe("parity gate", () => {
  const glue = { "pi/glue.ts": "", "pi/glue.test.ts": "" };
  const usesTranscripts = {
    "skills/reader/SKILL.md": skill("reader", "Read ~/.claude/projects.\n"),
  };

  function gateLines(out: string): string[] {
    return out.slice(out.indexOf("parity gate")).trimEnd().split("\n");
  }

  it("fails a file that uses a missing mechanic with no coverage", () => {
    const { code, out } = lint(makeRepo(usesTranscripts));
    expect(gateLines(out)).toEqual([
      "parity gate",
      "error: uncovered: transcripts is missing in pi and 1 files use it (skills/reader/SKILL.md). Cover it in pi/ and record it in pi/covered.json, or stop using it",
      "parity errors: 1",
    ]);
    expect(code).toBe(1);
  });

  it("passes a missing mechanic that has a coverage record", () => {
    const { code, out } = lint(
      makeRepo({
        ...usesTranscripts,
        ...glue,
        "pi/covered.json": covers("transcripts"),
      }),
    );
    expect(gateLines(out)).toEqual([
      "parity gate",
      "covered: transcripts by pi/glue.ts, test pi/glue.test.ts",
      "parity errors: 0",
    ]);
    expect(code).toBe(0);
  });

  it("fails coverage that points at a path that does not exist", () => {
    const { code, out } = lint(
      makeRepo({
        ...usesTranscripts,
        "pi/glue.ts": "",
        "pi/covered.json": covers("transcripts"),
      }),
    );
    expect(gateLines(out)).toContain(
      'error: coverage for "transcripts": test "pi/glue.test.ts" does not exist',
    );
    expect(code).toBe(1);
  });

  it("fails a stale entry for a mechanic pi now supports", () => {
    const { code, out } = lint(
      makeRepo({ ...glue, "pi/covered.json": covers("TodoWrite") }),
    );
    expect(gateLines(out)).toContain(
      'error: stale coverage: "TodoWrite" is full in pi, remove its entry',
    );
    expect(code).toBe(1);
  });

  it("fails an entry for a mechanic that is not in the snapshot", () => {
    const { code, out } = lint(
      makeRepo({ ...glue, "pi/covered.json": covers("teleport") }),
    );
    expect(gateLines(out)).toContain(
      'error: stale coverage: "teleport" is not in the mechanics snapshot',
    );
    expect(code).toBe(1);
  });

  it("fails two entries for one mechanic", () => {
    const { code, out } = lint(
      makeRepo({
        ...glue,
        "pi/covered.json": covers("transcripts", "transcripts"),
      }),
    );
    expect(gateLines(out)).toContain(
      'error: "transcripts" has more than one coverage entry',
    );
    expect(code).toBe(1);
  });

  it("lists a duplicated mechanic as covered once", () => {
    const { out } = lint(
      makeRepo({
        ...glue,
        "pi/covered.json": covers("transcripts", "transcripts"),
      }),
    );
    expect(gateLines(out).filter((l) => l.startsWith("covered:"))).toEqual([
      "covered: transcripts by pi/glue.ts, test pi/glue.test.ts",
    ]);
  });

  it("fails an explicit --covered path that does not exist", () => {
    const root = makeRepo({ "skills/a/SKILL.md": skill("a") });
    const { code, out } = lint(root, "--covered", join(root, "nope.json"));
    expect(out).toContain(`error: ${join(root, "nope.json")}: no such file`);
    expect(code).toBe(1);
  });

  it("prints a partial mechanic with its gap note and passes", () => {
    const { code, out } = lint(
      makeRepo({
        "skills/ask/SKILL.md": skill("ask", "Ask via AskUserQuestion.\n"),
      }),
    );
    expect(gateLines(out)).toEqual([
      "parity gate",
      "partial: AskUserQuestion, 1 files: returns an error in headless mode",
      "parity errors: 0",
    ]);
    expect(code).toBe(0);
  });

  it("passes a missing mechanic that no file uses", () => {
    const { code, out } = lint(makeRepo({ "skills/a/SKILL.md": skill("a") }));
    expect(gateLines(out)).toEqual(["parity gate", "parity errors: 0"]);
    expect(code).toBe(0);
  });

  it("fails a coverage file that is not valid", () => {
    const { code, out } = lint(
      makeRepo({ "pi/covered.json": '[{"mechanic":"hooks"}]' }),
    );
    expect(out).toContain("needs string fields mechanic, coveredBy and test");
    expect(code).toBe(1);
  });
});
