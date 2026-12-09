import { afterAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The first case can wait on mise to install Vale.
setDefaultTimeout(60_000);

const STYLES = join(import.meta.dirname, "..", ".vale", "styles");
const dir = mkdtempSync(join(tmpdir(), "prose-lint-"));
const config = join(dir, ".vale.ini");
writeFileSync(
  config,
  `StylesPath = ${STYLES}\n\n[*.md]\nBasedOnStyles = Unslop, Roles\n`,
);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Alert {
  Check: string;
  Match: string;
}

function vale(markdown: string) {
  const file = join(dir, "case.md");
  writeFileSync(file, markdown);
  const result = Bun.spawnSync(
    [
      "mise",
      "x",
      "vale",
      "--",
      "vale",
      "--config",
      config,
      "--output=JSON",
      file,
    ],
    { stdout: "pipe", stderr: "pipe", cwd: join(import.meta.dirname, "..") },
  );
  if (result.exitCode > 1) throw new Error(result.stderr.toString());
  const parsed = JSON.parse(result.stdout.toString() || "{}") as Record<
    string,
    Alert[]
  >;
  return { code: result.exitCode, alerts: parsed[file] ?? [] };
}

const flagged: [string, string, string[]][] = [
  ["em dash", "This works — and then breaks.\n", ["—"]],
  ["spaced en dash", "Run the first step – then the second.\n", [" – "]],
  [
    "colon connector",
    "The tool is strict about input: it rejects every bad file.\n",
    ["The tool is strict about input: it"],
  ],
  [
    "colon connector after a parenthesis",
    "Phase 1 (the core) is done: there is more to do.\n",
    ["Phase 1 (the core) is done: there"],
  ],
  [
    "colon after exactly four words",
    "It works well here: it is fine.\n",
    ["It works well here: it"],
  ],
  [
    "capitalized pronoun after the colon",
    "The tool is strict about input: It rejects bad files.\n",
    ["The tool is strict about input: It"],
  ],
  [
    "first-person pronoun after the colon",
    "The tool is strict about input: I reject bad files.\n",
    ["The tool is strict about input: I"],
  ],
  [
    "banned words",
    "We additionally delve into the crucial enhancements of paradigms.\n",
    ["additionally", "delve", "crucial", "enhancements", "paradigms"],
  ],
  [
    "banned verb forms and phrases",
    "In order to utilize it, leveraging helps.\n",
    ["In order to", "utilize", "leveraging"],
  ],
  [
    "Claude model names, even in code",
    "Use `opus` here, or Sonnet there.\n",
    ["opus", "Sonnet"],
  ],
  [
    "Claude model name in an inline model key",
    "Spawn it with `model: haiku`.\n",
    ["haiku"],
  ],
  [
    "Claude model name after a capitalized Model label",
    "Model: Opus is fine here.\n",
    ["Opus"],
  ],
];

const clean: [string, string][] = [
  ["unspaced en dash in a range", "Pages 3–5 cover it.\n"],
  ["time", "The meeting starts at 10:30 today for everyone here.\n"],
  ["URL", "See https://example.com/a:b for the full text of it.\n"],
  [
    "colon before a list",
    "Run the following steps in this order:\n\n- one\n- two\n",
  ],
  [
    "colon before an inline list",
    "Skip these details: specific SHAs, paths, and counts.\n",
  ],
  ["colon after three words", "It works well: it is fine.\n"],
  ["label colon", "**Reply:** it is the brief, to the contract above.\n"],
  ["heading", "## Pick the mode first: it is a guide for all\n"],
  ["table cell", "| a | b |\n| - | - |\n| one two three four: it is | six |\n"],
  ["inline code", "Use `a — b in order to c: d` as the example.\n"],
  [
    "fenced code",
    "Text.\n\n```\nthis — in order to utilize it: foo bar baz qux\n```\n",
  ],
  [
    "link target",
    "Read [the page about it](https://example.com/a—b) for more.\n",
  ],
  [
    "front matter",
    '---\ndescription: "A thing — in order to use it: with more words here"\n---\n\nBody.\n',
  ],
  ["word that merely contains a banned stem", "The utilization is high.\n"],
  ["model role", "Spawn it on the `judge` role.\n"],
  ["agent frontmatter model key", "---\nname: x\nmodel: opus\n---\n\nBody.\n"],
  [
    "Claude model name inside a disabled block",
    "<!-- vale Roles.ClaudeModelNames = NO -->\n\n| `judge` | `opus` |\n| - | - |\n\n<!-- vale Roles.ClaudeModelNames = YES -->\n",
  ],
];

describe("Unslop style", () => {
  it.each(flagged)("flags %s", (_name, markdown, matches) => {
    const { code, alerts } = vale(markdown);
    expect(alerts.map((a) => a.Match)).toEqual(matches);
    expect(code).toBe(1);
  });

  it.each(clean)("passes %s", (_name, markdown) => {
    const { code, alerts } = vale(markdown);
    expect(alerts).toEqual([]);
    expect(code).toBe(0);
  });
});
