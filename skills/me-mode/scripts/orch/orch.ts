#!/usr/bin/env bun

import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";

import {
  type Counts,
  type Frontier,
  type InboxPointer,
  NotFoundError,
  type OpenGate,
  openStore,
  parseVerdict,
  type StandingLine,
  type StatusReport,
  type Store,
  type Unit,
  UsageError,
} from "./store.ts";

const DISPLAY_LIMIT = 4;

interface Io {
  readonly stdout: (value: string) => void;
  readonly stderr: (value: string) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function positiveInteger(value: string): number {
  const parsed = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(parsed)) {
    throw new UsageError("must be a positive integer");
  }
  return parsed;
}

function prList(value: string): readonly number[] {
  const parts = value.split(",");
  if (parts.some((part) => part.length === 0)) {
    throw new UsageError("requires a comma-separated PR list");
  }
  return parts.map(positiveInteger);
}

function countLine(value: Counts): string {
  const entries = Object.entries(value);
  return entries.length === 0
    ? "none"
    : entries.map(([name, count]) => `${name}=${count}`).join(", ");
}

function unitLine(unit: Unit): string {
  return [
    unit.id,
    unit.track,
    unit.state,
    unit.branch,
    unit.pr,
    unit.sha,
    unit.brief,
  ].join("\t");
}

function pointerLine(pointer: InboxPointer): string {
  return [
    pointer.ts,
    pointer.agent,
    pointer.unit,
    pointer.status,
    pointer.report,
  ].join("\t");
}

function gateLine(gate: OpenGate): string {
  return [gate.id, gate.question, gate.options, gate.defaultAnswer].join("\t");
}

function compactRows<T>(
  rows: readonly T[],
  format: (row: T) => string,
  empty: string,
  limit: number | null = DISPLAY_LIMIT,
): string {
  if (rows.length === 0) {
    return empty;
  }
  const visible = limit === null ? rows : rows.slice(0, limit);
  const lines = visible.map(format);
  if (limit !== null && rows.length > limit) {
    lines.push(`... ${rows.length - limit} more; use --json`);
  }
  return lines.join("\n");
}

function frontierLine(value: Frontier): string {
  const prs =
    value.prs.length === 0
      ? "none"
      : value.prs
          .map((row) => `${row.branches}#${row.pr}@${row.sha}:${row.state}`)
          .join(",");
  return `generation=${value.generation} prs=${prs} lowest-unmerged=${value.lowestUnmerged ?? "none"}`;
}

function statusLines(report: StatusReport): string {
  const visible = report.summary.openGateIds.slice(0, DISPLAY_LIMIT);
  const more =
    report.summary.openGateIds.length > DISPLAY_LIMIT
      ? `,+${report.summary.openGateIds.length - DISPLAY_LIMIT} more`
      : "";
  return [
    `counts: units=${report.units.length}; states=${countLine(report.summary.unitStates)}; ledger=${countLine(report.summary.ledgerVerdicts)}`,
    `changed: ${report.changed}`,
    `gates open: ${report.summary.openGateIds.length}${
      visible.length > 0 ? `; ids=${visible.join(",")}${more}` : ""
    }`,
  ].join("\n");
}

function emit<T>(
  io: Io,
  json: boolean,
  value: T,
  compact: (result: T) => string,
  jsonValue: (result: T) => unknown = (result) => result,
): void {
  const rendered = json
    ? JSON.stringify(jsonValue(value), null, 2)
    : compact(value);
  io.stdout(rendered.endsWith("\n") ? rendered : `${rendered}\n`);
}

type Values = Record<string, string | boolean | undefined>;

interface OptionSpec {
  readonly type: "string" | "boolean";
  readonly arg?: string;
  readonly description: string;
}

const OPTIONS = {
  store: {
    type: "string",
    arg: "<dir>",
    description: "store directory (or ORCH_STORE)",
  },
  json: { type: "boolean", description: "print complete rows as JSON" },
  force: { type: "boolean", description: "steal an existing store lock" },
  help: { type: "boolean", description: "display help" },
  track: { type: "string", arg: "<track>", description: "unit track" },
  brief: { type: "string", arg: "<path>", description: "brief path" },
  state: { type: "string", arg: "<state>", description: "unit state" },
  branch: { type: "string", arg: "<branch>", description: "branch name" },
  pr: { type: "string", arg: "<number>", description: "pull request number" },
  sha: { type: "string", arg: "<sha>", description: "commit SHA" },
  evidence: { type: "string", arg: "<path>", description: "evidence path" },
  verifier: { type: "string", arg: "<name>", description: "verifier name" },
  report: { type: "string", arg: "<path>", description: "report path" },
  peek: { type: "boolean", description: "read without draining" },
  question: { type: "string", arg: "<question>", description: "gate question" },
  options: { type: "string", arg: "<options>", description: "gate options" },
  default: { type: "string", arg: "<answer>", description: "default answer" },
  answer: { type: "string", arg: "<answer>", description: "chosen answer" },
  repo: {
    type: "string",
    arg: "<dir>",
    description: "repository directory (or ORCH_REPO)",
  },
  prs: {
    type: "string",
    arg: "<n,...>",
    description: "optional expected pull request order pin",
  },
} as const satisfies Record<string, OptionSpec>;

type OptionName = keyof typeof OPTIONS;

const GLOBAL_OPTIONS: readonly OptionName[] = ["store", "json", "force"];

interface Invocation {
  readonly io: Io;
  readonly values: Values;
  readonly args: readonly string[];
}

interface CommandSpec {
  readonly name: string;
  readonly args: readonly string[];
  readonly options: readonly OptionName[];
  readonly required: readonly OptionName[];
  readonly description: string;
  readonly run: (call: Invocation) => Promise<void>;
}

const GROUPS: Record<string, string> = {
  unit: "manage work units",
  ledger: "manage verification records",
  inbox: "manage agent pointers",
  gate: "manage decision gates",
  frontier: "manage the Graphite stack frontier",
  standing: "manage standing orders",
};

function optionFlag(name: OptionName): string {
  const spec: OptionSpec = OPTIONS[name];
  return spec.arg === undefined ? `--${name}` : `--${name} ${spec.arg}`;
}

function text(call: Invocation, name: OptionName): string | undefined {
  const value = call.values[name];
  return typeof value === "string" ? value : undefined;
}

function converted<T>(
  name: OptionName,
  value: string | undefined,
  convert: (raw: string) => T,
): T | undefined {
  if (value === undefined) {
    return undefined;
  }
  try {
    return convert(value);
  } catch (error) {
    throw new UsageError(
      `option '${optionFlag(name)}' argument '${value}' is invalid. ${message(error)}`,
    );
  }
}

function projectSlug(repo: string): string {
  return repo.replace(/[^A-Za-z0-9]/g, "-");
}

function projectKey(repo: string): string {
  const hash = createHash("sha1").update(repo).digest("hex").slice(0, 8);
  return `${projectSlug(repo)}-${hash}`;
}

function currentRepo(): string {
  const fromEnv = process.env.ORCH_REPO;
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return fromEnv;
  }
  try {
    const result = Bun.spawnSync([
      "git",
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    const common = result.stdout.toString().trim();
    if (result.exitCode === 0 && basename(common) === ".git") {
      return dirname(common);
    }
  } catch {
    // git is not installed, so fall back to the working directory.
  }
  return process.cwd();
}

function storeDirectory(values: Values): string {
  const explicit =
    typeof values.store === "string" && values.store.trim().length > 0
      ? values.store
      : process.env.ORCH_STORE;
  if (explicit !== undefined && explicit.trim().length > 0) {
    return explicit;
  }
  const data = process.env.CLAUDE_PLUGIN_DATA;
  if (data === undefined || data.trim().length === 0) {
    throw new UsageError(
      "set --store <dir> or ORCH_STORE, or export CLAUDE_PLUGIN_DATA",
    );
  }
  const key = projectKey(currentRepo());
  return join(data, "projects", key, "orchestrate", key);
}

function frontierRepo(call: Invocation): string {
  const value = text(call, "repo") ?? process.env.ORCH_REPO;
  if (value === undefined || value.trim().length === 0) {
    throw new UsageError("set --repo <dir> or ORCH_REPO");
  }
  return value;
}

async function runStore<T>(
  call: Invocation,
  operation: (store: Store) => Promise<T>,
  compact: (result: T) => string,
  jsonValue?: (result: T) => unknown,
): Promise<void> {
  const { io, values } = call;
  const store = openStore(storeDirectory(values), {
    force: values.force === true,
    onLockStolen: (holder) =>
      io.stderr(`stealing store lock held by pid ${holder}\n`),
    onStaleLock: (holder) =>
      io.stderr(`replacing stale store lock (pid ${holder} is dead)\n`),
  });
  try {
    const result = await operation(store);
    emit(io, values.json === true, result, compact, jsonValue);
  } finally {
    await store.close();
  }
}

function requireSubcommand(call: Invocation): never {
  storeDirectory(call.values);
  throw new UsageError("a valid command is required");
}

function command(
  name: string,
  description: string,
  config: {
    args?: readonly string[];
    options?: readonly OptionName[];
    required?: readonly OptionName[];
  },
  run: (call: Invocation) => Promise<void>,
): CommandSpec {
  return {
    name,
    description,
    args: config.args ?? [],
    options: config.options ?? [],
    required: config.required ?? [],
    run,
  };
}

const COMMANDS: readonly CommandSpec[] = [
  command("init", "initialize the store", {}, (call) =>
    runStore(
      call,
      (store) => store.init(),
      (result) => `initialized ${result.store}`,
    ),
  ),
  command(
    "unit add",
    "add a unit",
    { args: ["id"], options: ["track", "brief"], required: ["track"] },
    (call) =>
      runStore(
        call,
        (store) =>
          store.units.add({
            id: call.args[0],
            track: text(call, "track") as string,
            brief: text(call, "brief"),
          }),
        unitLine,
      ),
  ),
  command(
    "unit set",
    "update a unit",
    {
      args: ["id"],
      options: ["state", "branch", "pr", "sha"],
      required: ["state"],
    },
    (call) =>
      runStore(
        call,
        (store) =>
          store.units.set({
            id: call.args[0],
            state: text(call, "state") as string,
            branch: text(call, "branch"),
            pr: converted("pr", text(call, "pr"), positiveInteger),
            sha: text(call, "sha"),
          }),
        unitLine,
      ),
  ),
  command("unit get", "get a unit", { args: ["id"] }, (call) =>
    runStore(call, (store) => store.units.get(call.args[0]), unitLine),
  ),
  command("unit list", "list units", { options: ["state", "track"] }, (call) =>
    runStore(
      call,
      (store) =>
        store.units.list({
          state: text(call, "state"),
          track: text(call, "track"),
        }),
      (rows) => compactRows(rows, unitLine, "(no units)"),
    ),
  ),
  command("unit counts", "count units by state", {}, (call) =>
    runStore(call, (store) => store.units.counts(), countLine),
  ),
  command(
    "ledger record",
    "record a verification verdict",
    {
      args: ["pr", "sha", "verdict"],
      options: ["evidence", "verifier"],
      required: ["evidence"],
    },
    (call) =>
      runStore(
        call,
        (store) =>
          store.ledger.record({
            pr: positiveInteger(call.args[0]),
            sha: call.args[1],
            verdict: parseVerdict(call.args[2]),
            evidence: text(call, "evidence") as string,
            verifier: text(call, "verifier"),
          }),
        (row) => `${row.pr}\t${row.sha}\t${row.verdict}`,
      ),
  ),
  command(
    "ledger check",
    "check a verification verdict",
    { args: ["pr", "sha"] },
    (call) =>
      runStore(
        call,
        (store) =>
          store.ledger.check({
            pr: positiveInteger(call.args[0]),
            sha: call.args[1],
          }),
        (row) => row.verdict,
      ),
  ),
  command("ledger summary", "count verification verdicts", {}, (call) =>
    runStore(call, (store) => store.ledger.summary(), countLine),
  ),
  command(
    "inbox push",
    "push an inbox pointer",
    { args: ["agent", "unit", "status"], options: ["report"] },
    (call) =>
      runStore(
        call,
        (store) =>
          store.inbox.push({
            agent: call.args[0],
            unit: call.args[1],
            status: call.args[2],
            report: text(call, "report"),
          }),
        (result) =>
          `${result.pointer.unit}\t${result.pointer.status}\t${result.filename}`,
        (result) => result.pointer,
      ),
  ),
  command(
    "inbox drain",
    "drain inbox pointers",
    { options: ["peek"] },
    (call) =>
      runStore(
        call,
        (store) =>
          call.values.peek === true ? store.inbox.peek() : store.inbox.drain(),
        (rows) => compactRows(rows, pointerLine, "(empty)", null),
      ),
  ),
  command("inbox count", "count inbox pointers", {}, (call) =>
    runStore(
      call,
      (store) => store.inbox.count(),
      String,
      (count) => ({ count }),
    ),
  ),
  command(
    "gate park",
    "park a decision gate",
    {
      args: ["id"],
      options: ["question", "options", "default"],
      required: ["question", "options", "default"],
    },
    (call) =>
      runStore(
        call,
        (store) =>
          store.gates.park({
            id: call.args[0],
            question: text(call, "question") as string,
            options: text(call, "options") as string,
            defaultAnswer: text(call, "default") as string,
          }),
        (result) => `${result.id}\topen`,
      ),
  ),
  command("gate list", "list open decision gates", {}, (call) =>
    runStore(
      call,
      (store) => store.gates.list(),
      (rows) => compactRows(rows, gateLine, "(no open gates)"),
    ),
  ),
  command(
    "gate resolve",
    "resolve a decision gate",
    { args: ["id"], options: ["answer"], required: ["answer"] },
    (call) =>
      runStore(
        call,
        (store) =>
          store.gates.resolve({
            id: call.args[0],
            answer: text(call, "answer") as string,
          }),
        (result) => `${result.id}\tresolved\t${result.answer}`,
      ),
  ),
  command(
    "frontier set",
    "discover the Graphite stack and set the frontier",
    { options: ["repo", "prs"] },
    (call) =>
      runStore(
        call,
        (store) =>
          store.frontier.set({
            repo: frontierRepo(call),
            prs: converted("prs", text(call, "prs"), prList),
          }),
        frontierLine,
      ),
  ),
  command("frontier show", "show the frontier", {}, (call) =>
    runStore(call, (store) => store.frontier.show(), frontierLine),
  ),
  command("status", "render status.md and print a summary", {}, (call) =>
    runStore(call, (store) => store.status.render(), statusLines),
  ),
  command("standing show", "show standing orders", {}, (call) =>
    runStore(
      call,
      (store) => store.standing.show(),
      (rows) =>
        compactRows(
          rows,
          (item: StandingLine) => `${item.number}. ${item.line}`,
          "(no standing orders)",
        ),
    ),
  ),
  command("standing add", "add a standing order", { args: ["line"] }, (call) =>
    runStore(
      call,
      (store) => store.standing.add({ line: call.args[0] }),
      (item) => `${item.number}. ${item.line}`,
    ),
  ),
];

function optionRows(names: readonly OptionName[]): string[] {
  const flags = names.map(optionFlag);
  const width = Math.max(...flags.map((flag) => flag.length));
  return names.map(
    (name, index) =>
      `  ${flags[index].padEnd(width)}  ${OPTIONS[name].description}`,
  );
}

function commandRows(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([label]) => label.length));
  return rows.map(
    ([label, description]) => `  ${label.padEnd(width)}  ${description}`,
  );
}

function topHelp(): string {
  const names = new Set<string>();
  const rows: (readonly [string, string])[] = [];
  for (const spec of COMMANDS) {
    const top = spec.name.split(" ")[0];
    if (names.has(top)) {
      continue;
    }
    names.add(top);
    rows.push([top, GROUPS[top] ?? spec.description]);
  }
  return [
    "Usage: orch [--store <dir>] [--json] [--force] <command>",
    "",
    "Plain-file orchestrate bookkeeping",
    "",
    "Options:",
    ...optionRows([...GLOBAL_OPTIONS, "help"]),
    "",
    "Commands:",
    ...commandRows(rows),
    "",
  ].join("\n");
}

function groupHelp(group: string): string {
  const rows = COMMANDS.filter((spec) => spec.name.startsWith(`${group} `)).map(
    (spec): readonly [string, string] => [
      [
        spec.name.slice(group.length + 1),
        ...spec.args.map((arg) => `<${arg}>`),
      ].join(" "),
      spec.description,
    ],
  );
  return [
    `Usage: orch ${group} <command>`,
    "",
    GROUPS[group],
    "",
    "Commands:",
    ...commandRows(rows),
    "",
  ].join("\n");
}

function leafHelp(spec: CommandSpec): string {
  const usage = [spec.name, ...spec.args.map((arg) => `<${arg}>`)].join(" ");
  const lines = [`Usage: orch ${usage} [options]`, "", spec.description, ""];
  lines.push(
    "Options:",
    ...optionRows([...spec.options, ...GLOBAL_OPTIONS, "help"]),
    "",
  );
  return lines.join("\n");
}

function resolve(positionals: readonly string[]): {
  readonly spec?: CommandSpec;
  readonly group?: string;
  readonly rest: readonly string[];
} {
  const [first, second] = positionals;
  if (first === undefined) {
    return { rest: [] };
  }
  const direct = COMMANDS.find((spec) => spec.name === first);
  if (direct !== undefined) {
    return { spec: direct, rest: positionals.slice(1) };
  }
  if (GROUPS[first] === undefined) {
    throw new UsageError(`unknown command '${first}'`);
  }
  if (second === undefined) {
    return { group: first, rest: [] };
  }
  const nested = COMMANDS.find((spec) => spec.name === `${first} ${second}`);
  if (nested === undefined) {
    throw new UsageError(`unknown command '${second}'`);
  }
  return { spec: nested, rest: positionals.slice(2) };
}

function handleError(
  error: unknown,
  io: Io,
  json: boolean,
  help: string,
): number {
  if (error instanceof NotFoundError) {
    const output = error.output;
    if (output === undefined) {
      io.stderr(`error: ${error.message}\n`);
    } else {
      emit(io, json, output.json, () => output.compact);
    }
    return 2;
  }
  io.stderr(`error: ${message(error)}\n`);
  if (error instanceof UsageError) {
    io.stderr(help);
  }
  return 1;
}

export async function main(
  argv: readonly string[],
  io: Io = {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  },
): Promise<number> {
  let json = argv.includes("--json");
  let help = topHelp();
  try {
    const parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: Object.fromEntries(
        Object.entries(OPTIONS).map(([name, spec]) => [
          name,
          name === "help"
            ? { type: spec.type, short: "h" }
            : { type: spec.type },
        ]),
      ),
    });
    const values: Values = parsed.values;
    json = values.json === true;
    const { spec, group, rest } = resolve(parsed.positionals);
    if (spec !== undefined) {
      help = leafHelp(spec);
    } else if (group !== undefined) {
      help = groupHelp(group);
    }
    if (values.help === true) {
      io.stdout(help);
      return 0;
    }
    const call: Invocation = { io, values, args: rest };
    if (spec === undefined) {
      requireSubcommand(call);
    }
    const allowed = new Set<string>([
      ...spec.options,
      ...GLOBAL_OPTIONS,
      "help",
    ]);
    for (const name of Object.keys(values)) {
      if (!allowed.has(name)) {
        throw new UsageError(`unknown option '--${name}'`);
      }
    }
    for (const name of spec.required) {
      if (values[name] === undefined) {
        throw new UsageError(
          `required option '${optionFlag(name)}' not specified`,
        );
      }
    }
    if (rest.length < spec.args.length) {
      throw new UsageError(
        `missing required argument '${spec.args[rest.length]}'`,
      );
    }
    if (rest.length > spec.args.length) {
      throw new UsageError(`too many arguments for '${spec.name}'`);
    }
    await spec.run(call);
    return 0;
  } catch (error) {
    return handleError(error, io, json, help);
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
