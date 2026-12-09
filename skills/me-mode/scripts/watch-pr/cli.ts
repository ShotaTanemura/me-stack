import { setTimeout as delay } from "node:timers/promises";
import { parseArgs as parseNodeArgs } from "node:util";

import {
  discoverStack,
  GhGitHubReader,
  resolveContext,
  WatcherQueryError,
} from "./github.ts";
import {
  runQueued,
  runSimple,
  statusQueryVerdict,
  verdictFactory,
  type WatchClock,
} from "./policy.ts";
import { renderJson, renderPretty } from "./render.ts";
import type * as T from "./types.ts";
import { nonEmpty, parsePrNumber } from "./types.ts";
export interface CliOptions {
  readonly owner: string | null;
  readonly repo: string | null;
  readonly pr: T.PrNumber | null;
  readonly mode: T.WatchMode;
  readonly stackPrs: readonly T.PrNumber[];
  readonly statusOnly: boolean;
  readonly pretty: boolean;
  readonly polling: T.PollingOptions;
}
class UsageExit extends Error {
  constructor(readonly exitCode: number) {
    super(`usage exit ${exitCode}`);
  }
}
class InvalidArgumentError extends Error {}
const HELP = `Usage: watch-pr [options]

Watch one pull request, a connected stack, or an immutable queued stack.
JSON (NDJSON while polling) is the default; --pretty renders human text.

Options:
  --owner <owner>             GitHub repository owner
  --repo <repo>               GitHub repository name
  --pr <number>               pull request number
  --stack                     watch the connected open stack
  --queued-stack              watch the captured stack until all PRs merge
  --stack-prs <n,...>         frozen bottom-to-top queue (queued mode only)
  --interval <seconds>        poll interval (default: 60)
  --sweep-interval <seconds>  whole-stack sweep interval (default: 300)
  --timeout <seconds>         deadline; 0 disables it (default: 0)
  --max-query-errors <count>  consecutive query-error budget (default: 5)
  --status-only               print one status table and exit 0
  --allow-draft               do not treat a draft as a merge gate
  --pretty                    render human text instead of JSON
  -h, --help                  display help for command
`;
const VALUE_OPTIONS = {
  owner: "--owner <owner>",
  repo: "--repo <repo>",
  pr: "--pr <number>",
  "stack-prs": "--stack-prs <n,...>",
  interval: "--interval <seconds>",
  "sweep-interval": "--sweep-interval <seconds>",
  timeout: "--timeout <seconds>",
  "max-query-errors": "--max-query-errors <count>",
} as const;
function positiveNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0)
    throw new InvalidArgumentError("must be greater than zero");
  return parsed;
}
function nonNegativeNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new InvalidArgumentError("must be zero or greater");
  return parsed;
}
function positiveInteger(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0)
    throw new InvalidArgumentError("must be a positive integer");
  return parsed;
}
function prNumber(value: string): T.PrNumber {
  try {
    return parsePrNumber(Number(value.replace(/^#/, "")));
  } catch {
    throw new InvalidArgumentError("must be a positive integer");
  }
}
function stackPrList(value: string): T.NonEmpty<T.PrNumber> {
  const numbers = value.split(",").map((part) => prNumber(part.trim()));
  if (new Set(numbers).size !== numbers.length)
    throw new InvalidArgumentError("contains a duplicate PR");
  const parsed = nonEmpty(numbers);
  if (parsed === null) throw new InvalidArgumentError("cannot be empty");
  return parsed;
}
function convert<T>(
  key: keyof typeof VALUE_OPTIONS,
  value: string | undefined,
  parse: (value: string) => T,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  try {
    return parse(value);
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    throw new Error(
      `option '${VALUE_OPTIONS[key]}' argument '${value}' is invalid. ${error.message}`,
      { cause: error },
    );
  }
}
function usageError(io: Pick<CliRuntime, "stderr">, message: string): never {
  io.stderr(`error: ${message}\n`);
  throw new UsageExit(1);
}
export function parseArgs(
  argv: readonly string[],
  io: Pick<CliRuntime, "stdout" | "stderr">,
): CliOptions {
  let values: ReturnType<typeof parseNodeArgs>["values"];
  try {
    values = parseNodeArgs({
      args: [...argv],
      allowPositionals: false,
      options: {
        owner: { type: "string" },
        repo: { type: "string" },
        pr: { type: "string" },
        stack: { type: "boolean" },
        "queued-stack": { type: "boolean" },
        "stack-prs": { type: "string" },
        interval: { type: "string" },
        "sweep-interval": { type: "string" },
        timeout: { type: "string" },
        "max-query-errors": { type: "string" },
        "status-only": { type: "boolean" },
        "allow-draft": { type: "boolean" },
        pretty: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (error) {
    return usageError(io, (error as Error).message);
  }
  if (values.help) {
    io.stdout(HELP);
    throw new UsageExit(0);
  }
  const str = (key: string): string | undefined =>
    values[key] as string | undefined;
  try {
    const stack = values.stack === true;
    const queuedStack = values["queued-stack"] === true;
    if (stack && queuedStack)
      throw new Error(
        "option '--stack' cannot be used with option '--queued-stack'",
      );
    const stackPrs = convert("stack-prs", str("stack-prs"), stackPrList, null);
    if (stackPrs !== null && !queuedStack)
      throw new Error("--stack-prs requires --queued-stack");
    return {
      owner: str("owner") ?? null,
      repo: str("repo") ?? null,
      pr: convert("pr", str("pr"), prNumber, null),
      mode: queuedStack ? "queued-stack" : stack ? "stack" : "single",
      stackPrs: stackPrs ?? [],
      statusOnly: values["status-only"] === true,
      pretty: values.pretty === true,
      polling: {
        interval: convert("interval", str("interval"), positiveNumber, 60),
        sweepInterval: convert(
          "sweep-interval",
          str("sweep-interval"),
          positiveNumber,
          300,
        ),
        timeout: convert("timeout", str("timeout"), nonNegativeNumber, 0),
        maxQueryErrors: convert(
          "max-query-errors",
          str("max-query-errors"),
          positiveInteger,
          5,
        ),
        allowDraft: values["allow-draft"] === true,
      },
    };
  } catch (error) {
    return usageError(io, (error as Error).message);
  }
}
export interface CliRuntime {
  readonly reader: T.GitHubReader;
  readonly clock: WatchClock;
  readonly stdout: (value: string) => void;
  readonly stderr: (value: string) => void;
}
function realRuntime(): CliRuntime {
  return {
    reader: new GhGitHubReader(),
    clock: {
      now: () => performance.now() / 1_000,
      observedAt: () => new Date().toISOString(),
      sleep: async (seconds) => {
        await delay(seconds * 1_000);
      },
    },
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  };
}
export async function main(
  argv: readonly string[],
  runtime: CliRuntime = realRuntime(),
): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv, runtime);
  } catch (error) {
    if (!(error instanceof UsageExit)) throw error;
    return error.exitCode === 0 ? 0 : 64;
  }
  const render = options.pretty ? renderPretty : renderJson;
  const emit = (verdict: T.ProgressVerdict): void =>
    runtime.stdout(render(verdict));
  let contexts: T.NonEmpty<T.PrContext>;
  try {
    const seed = await resolveContext({
      reader: runtime.reader,
      owner: options.owner,
      repo: options.repo,
      pr: options.pr ?? options.stackPrs[0] ?? null,
    });
    contexts =
      nonEmpty(options.stackPrs.map((number) => ({ ...seed, number }))) ??
      (options.mode === "single"
        ? [seed]
        : await discoverStack(runtime.reader, seed));
  } catch (error) {
    if (!(error instanceof WatcherQueryError)) throw error;
    const verdict = statusQueryVerdict(
      verdictFactory(runtime.clock, options.mode),
      1,
      error.failure,
    );
    runtime.stdout(render(verdict));
    return verdict.exitCode;
  }
  const dependencies = { reader: runtime.reader, clock: runtime.clock, emit };
  const verdict =
    options.mode === "queued-stack" && !options.statusOnly
      ? await runQueued({ dependencies, contexts, options: options.polling })
      : await runSimple({
          dependencies,
          contexts,
          mode: options.mode,
          statusOnly: options.statusOnly,
          options: options.polling,
        });
  runtime.stdout(render(verdict));
  return verdict.exitCode;
}
