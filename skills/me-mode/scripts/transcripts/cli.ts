import { parseArgs } from "node:util";

import type { Role, Runtime } from "./parse.ts";
import {
  type Env,
  listSessions,
  readSession,
  SessionNotFoundError,
} from "./sessions.ts";

const HELP = `Usage: transcripts <command> [options]

Read Claude Code and pi session transcripts through one event shape.
Output is JSON lines. Both runtimes are read unless --runtime narrows it.

Commands:
  list                  sessions, newest first
    --cwd <path>        only sessions started in this directory
    --since <when>      only sessions modified since 7d, 12h, 30m or an ISO date
    --runtime <name>    claude or pi
    --mentions-path <p> only files that name this path (not a longer path)
    --subagents         include Claude subagent logs as kind "subagent"
    --limit <n>         number of sessions (default 20)
  read <session>        events of one session, in order
                        <session> is an id, an unambiguous id prefix, or a file
    --roles <a,b>       user, assistant, tool_call, tool_result (default all)
    --offset <n>        skip the first n events (default 0)
    --limit <n>         events to print (default 200)
    --max-chars <n>     cut each text to n characters (default 2000)
                        The last line is {"summary": ...} with the totals,
                        skipped record kinds, malformed lines and nextOffset.
`;

const ROLES: readonly Role[] = [
  "user",
  "assistant",
  "tool_call",
  "tool_result",
];

class UsageError extends Error {}

function integer(name: string, value: string | undefined, fallback: number) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a number`);
  return Number(value);
}

function since(value: string | undefined, now: number): number | undefined {
  if (value === undefined) return undefined;
  const relative = /^(\d+)([dhm])$/.exec(value);
  if (relative) {
    const unit = { d: 86_400_000, h: 3_600_000, m: 60_000 }[
      relative[2] as "d" | "h" | "m"
    ];
    return now - Number(relative[1]) * unit;
  }
  const date = Date.parse(value);
  if (Number.isNaN(date))
    throw new UsageError(`--since '${value}' is not a duration or date`);
  return date;
}

function runtime(value: string | undefined): Runtime | undefined {
  if (value === undefined) return undefined;
  if (value !== "claude" && value !== "pi") {
    throw new UsageError("--runtime must be claude or pi");
  }
  return value;
}

function roles(value: string | undefined): ReadonlySet<Role> {
  if (value === undefined) return new Set(ROLES);
  const chosen = value.split(",").map((role) => role.trim());
  const bad = chosen.find(
    (role) => !(ROLES as readonly string[]).includes(role),
  );
  if (bad !== undefined)
    throw new UsageError(`--roles has unknown role '${bad}'`);
  return new Set(chosen as Role[]);
}

function cut(text: string, max: number): string {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}…[+${text.length - max} chars]`;
}

export async function main(
  argv: readonly string[],
  env: Env = process.env,
  now: number = Date.now(),
): Promise<{ code: number; out: string; err: string }> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        cwd: { type: "string" },
        since: { type: "string" },
        runtime: { type: "string" },
        "mentions-path": { type: "string" },
        subagents: { type: "boolean" },
        limit: { type: "string" },
        roles: { type: "string" },
        offset: { type: "string" },
        "max-chars": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
    const [command, ...rest] = positionals;
    if (values.help || command === undefined) {
      return {
        code: values.help ? 0 : 2,
        out: values.help ? HELP : "",
        err: values.help ? "" : HELP,
      };
    }
    if (command === "list") {
      if (rest.length > 0) throw new UsageError("list takes no arguments");
      const sinceMs = since(values.since, now);
      const runtimeName = runtime(values.runtime);
      const sessions = await listSessions(env, {
        ...(runtimeName === undefined ? {} : { runtime: runtimeName }),
        ...(values.cwd === undefined ? {} : { cwd: values.cwd }),
        ...(sinceMs === undefined ? {} : { sinceMs }),
        ...(values["mentions-path"] === undefined
          ? {}
          : { mentionsPath: values["mentions-path"] }),
        subagents: values.subagents ?? false,
        limit: integer("limit", values.limit, 20),
      });
      return { code: 0, out: lines(sessions), err: "" };
    }
    if (command === "read") {
      const [ref, ...extra] = rest;
      if (ref === undefined || extra.length > 0) {
        throw new UsageError("read takes one <session>");
      }
      const wanted = roles(values.roles);
      const offset = integer("offset", values.offset, 0);
      const limit = integer("limit", values.limit, 200);
      const max = integer("max-chars", values["max-chars"], 2000);
      const parsed = await readSession(env, ref);
      const matching = parsed.events.filter((event) => wanted.has(event.role));
      const page = matching.slice(offset, offset + limit);
      const end = offset + page.length;
      const summary = {
        runtime: parsed.info.runtime,
        session: parsed.info.id,
        file: parsed.info.file,
        total: matching.length,
        returned: page.length,
        nextOffset: end < matching.length ? end : null,
        skipped: parsed.skipped,
        malformed: parsed.malformed,
      };
      const events = page.map((event) => ({
        ...event,
        text: cut(event.text, max),
      }));
      return { code: 0, out: lines([...events, { summary }]), err: "" };
    }
    throw new UsageError(`unknown command '${command}'`);
  } catch (error) {
    const argError =
      error instanceof Error &&
      String((error as { code?: unknown }).code).startsWith("ERR_PARSE_ARGS");
    if (
      argError ||
      error instanceof UsageError ||
      error instanceof SessionNotFoundError
    ) {
      return {
        code: 2,
        out: "",
        err: `transcripts: ${error.message}\n`,
      };
    }
    throw error;
  }
}

function lines(items: readonly unknown[]): string {
  return items.map((item) => `${JSON.stringify(item)}\n`).join("");
}

if (import.meta.main) {
  const { code, out, err } = await main(process.argv.slice(2));
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = code;
}
