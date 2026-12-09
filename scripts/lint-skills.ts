#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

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

export type PiStatus = "full" | "partial" | "missing";

export interface Mechanic {
  name: string;
  status: PiStatus;
  note?: string;
}

interface Snapshot {
  source: { sha: string };
  mechanics: Mechanic[];
}

type Detector =
  | { mechanic: string; content?: RegExp[]; path?: RegExp[] }
  | { mechanic: string; unused: string };

// One entry per mechanic in pi/mechanics.snapshot.json. A mechanic with no
// reliable text signature gets `unused` with the reason, never a guess.
export const DETECTORS: Detector[] = [
  { mechanic: "Agent subagent_type", content: [/subagent_type/] },
  {
    mechanic: "Agent model",
    content: [
      /\bmodel: ?`?"?(opus|sonnet|haiku)\b/,
      /\b(opus|sonnet|haiku)`? model\b/,
    ],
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
  {
    mechanic: "model roles",
    unused:
      "skills name opus, sonnet and haiku until ADR 0003 introduces roles (M5)",
  },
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

export interface Finding {
  file: string;
  message: string;
}

export interface ParityRow {
  mechanic: string;
  status: PiStatus;
  files: string[];
  unused?: string;
}

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function listFiles(root: string, pattern: string): string[] {
  return [...new Bun.Glob(pattern).scanSync({ cwd: root })].sort();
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
  file: string,
  text: string,
  kind: "skill" | "agent",
  directory: string,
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
  } else if (kind === "skill") {
    if (name.length > 64 || !NAME_PATTERN.test(name)) {
      fail(
        `\`name\` "${name}" must be 1-64 lowercase letters, digits and single hyphens`,
      );
    }
    if (name !== directory) {
      fail(`\`name\` "${name}" does not match directory "${directory}"`);
    }
  }
  if (typeof description !== "string" || description.trim() === "") {
    fail("missing `description`");
  } else if (kind === "skill" && description.length > 1024) {
    fail("`description` is longer than 1024 characters");
  }
  const known = kind === "skill" ? SKILL_FIELDS : AGENT_FIELDS;
  for (const key of Object.keys(data)) {
    if (!known.has(key)) fail(`unknown frontmatter field \`${key}\``);
  }
  return findings;
}

const LINK_PATTERNS = [
  /!?\[[^\]]*\]\(\s*<?([^)\s>]+)/g,
  /^\s*\[[^\]]+\]:\s*<?(\S+)/gm,
];

function checkLinks(root: string, file: string): Finding[] {
  const text = readText(join(root, file))
    .replace(/^(```|~~~)[\s\S]*?^\1/gm, "")
    .replace(/`[^`\n]*`/g, "");
  const findings: Finding[] = [];
  for (const pattern of LINK_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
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

export function lintSpec(root: string): Finding[] {
  const findings: Finding[] = [];
  for (const file of listFiles(root, "skills/*/SKILL.md")) {
    const directory = file.split("/")[1] ?? "";
    findings.push(
      ...checkFrontmatter(file, readText(join(root, file)), "skill", directory),
    );
  }
  for (const file of listFiles(root, "agents/*.md")) {
    findings.push(
      ...checkFrontmatter(file, readText(join(root, file)), "agent", ""),
    );
  }
  for (const file of [
    ...listFiles(root, "skills/**/*.md"),
    ...listFiles(root, "agents/*.md"),
  ]) {
    findings.push(...checkLinks(root, file));
  }
  return findings;
}

export function loadSnapshot(path: string): Snapshot {
  return JSON.parse(readText(path)) as Snapshot;
}

export function checkDetectorCoverage(mechanics: Mechanic[]): string[] {
  const listed = new Set(mechanics.map((m) => m.name));
  const detected = new Set(DETECTORS.map((d) => d.mechanic));
  return [
    ...[...listed]
      .filter((name) => !detected.has(name))
      .map((name) => `mechanic "${name}" has no detector or unused entry`),
    ...[...detected]
      .filter((name) => !listed.has(name))
      .map((name) => `detector "${name}" is not in the mechanics snapshot`),
  ];
}

export function parityReport(root: string, mechanics: Mechanic[]): ParityRow[] {
  const files = ["skills", "agents", "hooks"]
    .flatMap((dir) => listFiles(root, `${dir}/**/*`))
    .filter((file) => !file.endsWith(".DS_Store"))
    .map((file) => ({ file, text: readText(join(root, file)) }));
  return mechanics.map(({ name, status }) => {
    const detector = DETECTORS.find((d) => d.mechanic === name);
    if (detector === undefined || "unused" in detector) {
      const row: ParityRow = { mechanic: name, status, files: [] };
      if (detector !== undefined) row.unused = detector.unused;
      return row;
    }
    const used = files
      .filter(
        ({ file, text }) =>
          detector.path?.some((p) => p.test(file)) === true ||
          detector.content?.some((p) => p.test(text)) === true,
      )
      .map(({ file }) => file);
    return { mechanic: name, status, files: used };
  });
}

export function formatReport(rows: ParityRow[], perFile: boolean): string {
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

function parseArgs(argv: string[]) {
  const options = {
    root: process.cwd(),
    mechanics: join(
      dirname(import.meta.dirname),
      "pi",
      "mechanics.snapshot.json",
    ),
    files: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--files") options.files = true;
    else if (arg === "--root") options.root = resolve(argv[++i] ?? "");
    else if (arg === "--mechanics")
      options.mechanics = resolve(argv[++i] ?? "");
    else throw new Error(`unknown argument ${String(arg)}`);
  }
  return options;
}

function main(): number {
  const options = parseArgs(process.argv.slice(2));
  const snapshot = loadSnapshot(options.mechanics);
  const coverage = checkDetectorCoverage(snapshot.mechanics);
  if (coverage.length > 0) {
    console.error(coverage.join("\n"));
    return 1;
  }
  const findings = lintSpec(options.root);
  for (const { file, message } of findings) {
    console.log(`${file}: ${message}`);
  }
  console.log(`spec errors: ${findings.length}`);
  console.log(
    `\nparity report (report only, never fails), mechanics from pi-extensions ${snapshot.source.sha.slice(0, 7)}\n`,
  );
  console.log(
    formatReport(parityReport(options.root, snapshot.mechanics), options.files),
  );
  return findings.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(main());
