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

const DETECTORS: Detector[] = [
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

interface Finding {
  file: string;
  message: string;
}

interface ParityRow {
  mechanic: string;
  status: PiStatus;
  files: string[];
  unused?: string;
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
  /^\s*\[[^\]^]+\]:\s*<?([^\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*$/gm,
];

function checkLinks(root: string, { file, text }: SourceFile): Finding[] {
  const prose = text
    .replace(/^[ \t]*(```+|~~~+)[\s\S]*?^[ \t]*\1/gm, "")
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
  return mechanics.map(({ name, status }) => {
    const detector = DETECTORS.find((d) => d.mechanic === name);
    const files = tree
      .filter(
        ({ file, text }) =>
          detector?.path?.some((p) => p.test(file)) === true ||
          detector?.content?.some((p) => p.test(text)) === true,
      )
      .map(({ file }) => file);
    const row: ParityRow = { mechanic: name, status, files };
    if (detector?.unused !== undefined) row.unused = detector.unused;
    return row;
  });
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
  const { values } = parseArgs({
    options: {
      root: { type: "string", default: dirname(import.meta.dirname) },
      mechanics: {
        type: "string",
        default: join(
          dirname(import.meta.dirname),
          "pi",
          "mechanics.snapshot.json",
        ),
      },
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
  console.log(
    `\nparity report (report only, never fails), mechanics from pi-extensions ${snapshot.source.sha.slice(0, 7)}\n`,
  );
  console.log(
    formatReport(parityReport(tree, snapshot.mechanics), values.files),
  );
  return findings.length === 0 ? 0 : 1;
}

process.exit(main());
