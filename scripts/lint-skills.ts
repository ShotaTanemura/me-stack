#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const SKILL_FIELDS = new Set([
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
  "disable-model-invocation",
  "argument-hint",
]);

// Claude Code subagent frontmatter, https://code.claude.com/docs/en/sub-agents
const AGENT_FIELDS = new Set([
  "name",
  "description",
  "tools",
  "disallowedTools",
  "model",
  "permissionMode",
  "maxTurns",
  "skills",
  "mcpServers",
  "hooks",
  "memory",
  "background",
  "effort",
  "isolation",
  "color",
  "initialPrompt",
]);

const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type PiStatus = "full" | "partial" | "missing";

interface Mechanic {
  name: string;
  status: PiStatus;
  note?: string;
}

interface Coverage {
  mechanic: string;
  coveredBy: string;
  test: string;
}

interface Snapshot {
  source: { sha: string };
  mechanics: Mechanic[];
}

interface Detector {
  mechanic: string;
  content?: RegExp[];
  path?: RegExp[];
  unused?: string;
}

const ROLE_NAME = /`(judge|worker|scout)`/;

const DETECTORS: Detector[] = [
  { mechanic: "Agent subagent_type", content: [/subagent_type/] },
  {
    mechanic: "Agent model",
    content: [/\bmodel: ?`?"?(opus|sonnet|haiku|fable)\b/, ROLE_NAME],
  },
  { mechanic: "Agent run_in_background", content: [/run_in_background/] },
  {
    mechanic: "Agent isolation worktree",
    content: [/isolation: ?"worktree"/],
  },
  {
    mechanic: "Agent resume and SendMessage",
    content: [/SendMessage/, /\bresume (an? )?(existing )?(sub)?agent/i],
  },
  {
    mechanic: "nested agents",
    unused:
      "no text signature separates a subagent that spawns subagents from prose about them",
  },
  { mechanic: "plugin agents discovery", path: [/^agents\/[^/]+\.md$/] },
  { mechanic: "AskUserQuestion", content: [/AskUserQuestion/] },
  { mechanic: "TodoWrite", content: [/TodoWrite/] },
  { mechanic: "Skill tool", content: [/\bSkill tool\b/] },
  {
    mechanic: "disable-model-invocation",
    content: [/^disable-model-invocation:/m],
  },
  { mechanic: "argument-hint", content: [/^argument-hint:/m] },
  { mechanic: "$ARGUMENTS", content: [/\$ARGUMENTS/] },
  {
    mechanic: "plan mode",
    content: [/\bplan mode\b/i, /\b(Enter|Exit)PlanMode\b/],
  },
  { mechanic: "model roles", content: [ROLE_NAME] },
  {
    mechanic: "hooks",
    content: [/hooks\.json/, /\bUserPromptSubmit\b/],
    path: [/^hooks\//],
  },
  { mechanic: "CLAUDE_PLUGIN_ROOT", content: [/CLAUDE_PLUGIN_ROOT/] },
  { mechanic: "CLAUDE_PLUGIN_OPTION", content: [/CLAUDE_PLUGIN_OPTION/] },
  {
    mechanic: "transcripts",
    content: [/~\/\.claude\/projects/, /\$HOME\/\.claude\/projects/],
  },
  { mechanic: "Monitor", content: [/\bMonitor tool\b/, /`Monitor`/] },
  { mechanic: "ScheduleWakeup", content: [/ScheduleWakeup/] },
  {
    mechanic: "background Bash notifications",
    content: [/background Bash/i, /Bash\b.{0,40}run_in_background/],
  },
];

interface Finding {
  file: string;
  message: string;
}

interface ParityRow {
  mechanic: string;
  status: PiStatus;
  files: string[];
  unused?: string;
  note?: string;
}

interface SourceFile {
  file: string;
  text: string;
}

function readTree(root: string): SourceFile[] {
  return [...new Bun.Glob("{skills,agents,hooks}/**/*").scanSync({ cwd: root })]
    .sort()
    .map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }));
}

function parseFrontmatter(text: string): Record<string, unknown> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (match === null) throw new Error("no frontmatter block");
  const parsed: unknown = Bun.YAML.parse(match[1] ?? "");
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("frontmatter is not a mapping");
  }
  return parsed as Record<string, unknown>;
}

function checkFrontmatter(
  { file, text }: SourceFile,
  fields: Set<string>,
  skillDirectory?: string,
): Finding[] {
  let data: Record<string, unknown>;
  try {
    data = parseFrontmatter(text);
  } catch (error) {
    return [{ file, message: `frontmatter: ${(error as Error).message}` }];
  }
  const findings: Finding[] = [];
  const fail = (message: string) => findings.push({ file, message });
  const { name, description } = data;

  if (typeof name !== "string" || name === "") {
    fail("missing `name`");
  } else if (skillDirectory !== undefined) {
    if (name.length > 64 || !NAME_PATTERN.test(name)) {
      fail(
        `\`name\` "${name}" must be 1-64 lowercase letters, digits and single hyphens`,
      );
    }
    if (name !== skillDirectory) {
      fail(`\`name\` "${name}" does not match directory "${skillDirectory}"`);
    }
  }
  if (typeof description !== "string" || description.trim() === "") {
    fail("missing `description`");
  } else if (skillDirectory !== undefined && description.length > 1024) {
    fail("`description` is longer than 1024 characters");
  }
  for (const key of Object.keys(data)) {
    if (!fields.has(key)) fail(`unknown frontmatter field \`${key}\``);
  }
  return findings;
}

const LINK_PATTERNS = [
  /!?\[[^\]]*\]\(\s*<?([^)\s>]+)/g,
  /^\s*\[[^\]^]+\]:\s*<?([^\s>]*[./][^\s>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*$/gm,
];

function checkLinks(root: string, { file, text }: SourceFile): Finding[] {
  const prose = text
    .replace(/^[ \t]*(```+|~~~+)[\s\S]*?^[ \t]*\1[`~]*[ \t]*$/gm, "")
    .replace(/`[^`\n]*`/g, "");
  const findings: Finding[] = [];
  for (const pattern of LINK_PATTERNS) {
    for (const match of prose.matchAll(pattern)) {
      const target = (match[1] ?? "").split(/[#?]/)[0] ?? "";
      if (target === "" || /^([a-z][a-z0-9+.-]*:|\/|~|\$)/i.test(target)) {
        continue;
      }
      if (!existsSync(resolve(root, dirname(file), target))) {
        findings.push({ file, message: `broken link to "${target}"` });
      }
    }
  }
  return findings;
}

function lintSpec(root: string, tree: SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const source of tree) {
    const skill = /^skills\/([^/]+)\/SKILL\.md$/.exec(source.file);
    if (skill !== null) {
      findings.push(...checkFrontmatter(source, SKILL_FIELDS, skill[1]));
    } else if (/^agents\/[^/]+\.md$/.test(source.file)) {
      findings.push(...checkFrontmatter(source, AGENT_FIELDS));
    }
    if (/^(skills|agents)\/.*\.md$/.test(source.file)) {
      findings.push(...checkLinks(root, source));
    }
  }
  return findings;
}

function checkDetectorCoverage(mechanics: Mechanic[]): string[] {
  return [
    ...mechanics
      .filter((m) => !DETECTORS.some((d) => d.mechanic === m.name))
      .map((m) => `mechanic "${m.name}" has no detector or unused entry`),
    ...DETECTORS.filter(
      (d) => !mechanics.some((m) => m.name === d.mechanic),
    ).map((d) => `detector "${d.mechanic}" is not in the mechanics snapshot`),
  ];
}

function parityReport(tree: SourceFile[], mechanics: Mechanic[]): ParityRow[] {
  return mechanics.map(({ name, status, note }) => {
    const detector = DETECTORS.find((d) => d.mechanic === name);
    const files = tree
      .filter(
        ({ file, text }) =>
          detector?.path?.some((p) => p.test(file)) === true ||
          detector?.content?.some((p) => p.test(text)) === true,
      )
      .map(({ file }) => file);
    const row: ParityRow = { mechanic: name, status, files };
    if (note !== undefined) row.note = note;
    if (detector?.unused !== undefined) row.unused = detector.unused;
    return row;
  });
}

function parseCoverage(text: string): Coverage[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error("expected an array of entries");
  return parsed.map((entry: unknown, index) => {
    const { mechanic, coveredBy, test } = (entry ?? {}) as Partial<Coverage>;
    if (
      typeof mechanic !== "string" ||
      typeof coveredBy !== "string" ||
      typeof test !== "string"
    ) {
      throw new Error(
        `entry ${index} needs string fields mechanic, coveredBy and test`,
      );
    }
    return { mechanic, coveredBy, test };
  });
}

// A stale entry is an error, not a warning. When a pi-extensions bump moves a
// mechanic to partial or full, a warning would sit unread while the claim goes
// out of date, so the failure forces the entry out in the same PR as the bump.
function parityGate(
  root: string,
  rows: ParityRow[],
  coverage: Coverage[],
): { lines: string[]; errors: string[] } {
  const errors: string[] = [];
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const { mechanic, coveredBy, test } of coverage) {
    const row = rows.find((r) => r.mechanic === mechanic);
    if (seen.has(mechanic)) {
      errors.push(`"${mechanic}" has more than one coverage entry`);
      continue;
    }
    if (row === undefined) {
      errors.push(
        `stale coverage: "${mechanic}" is not in the mechanics snapshot`,
      );
    } else if (row.status !== "missing") {
      errors.push(
        `stale coverage: "${mechanic}" is ${row.status} in pi, remove its entry`,
      );
    }
    seen.add(mechanic);
    for (const [label, path] of [
      ["coveredBy", coveredBy],
      ["test", test],
    ] as const) {
      if (!existsSync(resolve(root, path))) {
        errors.push(
          `coverage for "${mechanic}": ${label} "${path}" does not exist`,
        );
      }
    }
    if (row?.status === "missing") {
      lines.push(`covered: ${mechanic} by ${coveredBy}, test ${test}`);
    }
  }
  for (const row of rows) {
    if (row.files.length === 0) continue;
    if (row.status === "partial") {
      lines.push(
        `partial: ${row.mechanic}, ${row.files.length} files: ${row.note ?? "no gap note"}`,
      );
    } else if (
      row.status === "missing" &&
      !coverage.some((c) => c.mechanic === row.mechanic)
    ) {
      errors.push(
        `uncovered: ${row.mechanic} is missing in pi and ${row.files.length} files use it (${row.files.slice(0, 3).join(", ")}). Cover it in pi/ and record it in pi/covered.json, or stop using it`,
      );
    }
  }
  return { lines, errors };
}

function formatReport(rows: ParityRow[], perFile: boolean): string {
  const header = ["mechanic", "pi status", "files", "examples"];
  const body = rows.map((row) => [
    row.mechanic,
    row.status,
    String(row.files.length),
    row.unused !== undefined
      ? `unused: ${row.unused}`
      : row.files.slice(0, 3).join(", "),
  ]);
  const widths = header.map((_, i) =>
    Math.max(...[header, ...body].map((r) => (r[i] ?? "").length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, i) => cell.padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd();
  const out = [
    line(header),
    line(widths.map((w) => "-".repeat(w))),
    ...body.map(line),
  ];
  if (perFile) {
    const byFile = new Map<string, string[]>();
    for (const row of rows) {
      for (const file of row.files) {
        byFile.set(file, [...(byFile.get(file) ?? []), row.mechanic]);
      }
    }
    out.push("", "per file");
    for (const file of [...byFile.keys()].sort()) {
      out.push(`${file}: ${(byFile.get(file) ?? []).join(", ")}`);
    }
  }
  return out.join("\n");
}

function main(): number {
  const repo = dirname(import.meta.dirname);
  const { values } = parseArgs({
    options: {
      root: { type: "string", default: repo },
      mechanics: {
        type: "string",
        default: join(repo, "pi", "mechanics.snapshot.json"),
      },
      covered: { type: "string" },
      files: { type: "boolean", default: false },
    },
    strict: true,
  });
  const root = resolve(values.root);
  const snapshot = JSON.parse(
    readFileSync(resolve(values.mechanics), "utf8"),
  ) as Snapshot;
  const coverage = checkDetectorCoverage(snapshot.mechanics);
  if (coverage.length > 0) {
    console.error(coverage.join("\n"));
    return 1;
  }
  const tree = readTree(root);
  const findings = lintSpec(root, tree);
  for (const { file, message } of findings) {
    console.log(`${file}: ${message}`);
  }
  console.log(`spec errors: ${findings.length}`);
  const rows = parityReport(tree, snapshot.mechanics);
  console.log(
    `\nparity report, mechanics from pi-extensions ${snapshot.source.sha.slice(0, 7)}\n`,
  );
  console.log(formatReport(rows, values.files));
  const coveredPath = resolve(
    values.covered ?? join(root, "pi", "covered.json"),
  );
  let covered: Coverage[] = [];
  try {
    if (existsSync(coveredPath)) {
      covered = parseCoverage(readFileSync(coveredPath, "utf8"));
    } else if (values.covered !== undefined) {
      throw new Error("no such file");
    }
  } catch (error) {
    console.log(`error: ${coveredPath}: ${(error as Error).message}`);
    return 1;
  }
  const gate = parityGate(root, rows, covered);
  console.log("\nparity gate");
  for (const line of gate.lines) console.log(line);
  for (const error of gate.errors) console.log(`error: ${error}`);
  console.log(`parity errors: ${gate.errors.length}`);
  return findings.length === 0 && gate.errors.length === 0 ? 0 : 1;
}

process.exit(main());
