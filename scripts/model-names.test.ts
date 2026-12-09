import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const CLAUDE_MODEL = /\b(opus|sonnet|haiku|fable)\b/i;

// ADR 0003: prose names roles. Agent frontmatter is Claude Code config, and
// me-mode's model roles table is the one place that maps roles to Claude models.
function allowed(file: string, line: string): boolean {
  if (file.startsWith("docs/adr/")) return true;
  if (file.startsWith("agents/") && /^model: /.test(line)) return true;
  return (
    file === "skills/me-mode/SKILL.md" &&
    /^\| `(judge|worker|scout)` \|/.test(line)
  );
}

it("names model roles, not Claude models, in markdown", () => {
  const hits = [
    ...new Bun.Glob("{skills,agents,docs}/**/*.md").scanSync({ cwd: ROOT }),
    "README.md",
    "GLOSSARY.md",
  ].flatMap((file) =>
    readFileSync(join(ROOT, file), "utf8")
      .split("\n")
      .map((line, i) => ({ file, line, n: i + 1 }))
      .filter(({ line }) => CLAUDE_MODEL.test(line))
      .filter(({ file, line }) => !allowed(file, line))
      .map(({ file, n, line }) => `${file}:${n}: ${line}`),
  );
  expect(hits).toEqual([]);
});
