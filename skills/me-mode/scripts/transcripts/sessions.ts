import { createReadStream } from "node:fs";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createInterface } from "node:readline";

import {
  parseClaude,
  parsePi,
  type ParseResult,
  type Runtime,
} from "./parse.ts";

export type Env = Readonly<Record<string, string | undefined>>;

export interface SessionInfo {
  readonly runtime: Runtime;
  readonly id: string;
  readonly file: string;
  readonly project: string;
  readonly cwd?: string | undefined;
  readonly modified: string;
  readonly kind: "session" | "subagent";
  readonly parent?: string | undefined;
}

export interface ListOptions {
  readonly runtime?: Runtime | undefined;
  readonly cwd?: string | undefined;
  readonly sinceMs?: number | undefined;
  readonly mentionsPath?: string | undefined;
  readonly subagents?: boolean | undefined;
  readonly limit: number;
}

type Candidate = Omit<SessionInfo, "cwd" | "modified"> & {
  readonly mtimeMs: number;
};

export function roots(env: Env): Record<Runtime, string> {
  const home = env.HOME ?? homedir();
  return {
    claude: join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "projects"),
    pi: join(env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent"), "sessions"),
  };
}

export function claudeSlug(path: string): string {
  return path.replace(/[^A-Za-z0-9]/g, "-");
}

async function entries(dir: string) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function jsonlUnder(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await entries(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await jsonlUnder(path)));
    else if (entry.name.endsWith(".jsonl")) found.push(path);
  }
  return found;
}

async function candidate(
  fields: Omit<Candidate, "mtimeMs">,
): Promise<Candidate | undefined> {
  try {
    return { ...fields, mtimeMs: (await stat(fields.file)).mtimeMs };
  } catch {
    return undefined;
  }
}

async function discover(
  env: Env,
  runtime: Runtime | undefined,
  subagents: boolean,
  claudeProject?: string,
): Promise<Candidate[]> {
  const dirs = roots(env);
  const found: (Candidate | undefined)[] = [];
  for (const kind of ["claude", "pi"] as const) {
    if (runtime !== undefined && runtime !== kind) continue;
    for (const project of await entries(dirs[kind])) {
      if (!project.isDirectory()) continue;
      if (
        kind === "claude" &&
        claudeProject !== undefined &&
        project.name !== claudeProject
      )
        continue;
      const projectDir = join(dirs[kind], project.name);
      for (const entry of await entries(projectDir)) {
        const path = join(projectDir, entry.name);
        if (entry.isFile() && entry.name.endsWith(".jsonl")) {
          found.push(
            await candidate({
              runtime: kind,
              id: sessionId(kind, path),
              file: path,
              project: project.name,
              kind: "session",
            }),
          );
        } else if (kind === "claude" && subagents && entry.isDirectory()) {
          for (const file of await jsonlUnder(path)) {
            found.push(
              await candidate({
                runtime: kind,
                id: sessionId(kind, file),
                file,
                project: project.name,
                kind: "subagent",
                parent: entry.name,
              }),
            );
          }
        }
      }
    }
  }
  return found.filter((c) => c !== undefined);
}

function sessionId(runtime: Runtime, file: string): string {
  const name = basename(file, ".jsonl");
  return runtime === "pi" ? name.slice(name.indexOf("_") + 1) : name;
}

async function prefix(file: string): Promise<string> {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(65536);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function readCwd(file: string): Promise<string | undefined> {
  const stream = createReadStream(file);
  const lines = createInterface({ input: stream });
  try {
    for await (const line of lines) {
      try {
        const value: unknown = JSON.parse(line);
        const cwd = (value as { cwd?: unknown } | null)?.cwd;
        if (typeof cwd === "string") return cwd;
      } catch {
        continue;
      }
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    lines.close();
    stream.destroy();
  }
}

const PATH_TERMINATORS = ["/", '"', "\\"];

async function mentions(file: string, path: string): Promise<boolean> {
  try {
    const bytes = await readFile(file);
    return PATH_TERMINATORS.some((end) => bytes.includes(path + end));
  } catch {
    return false;
  }
}

export async function listSessions(
  env: Env,
  options: ListOptions,
): Promise<SessionInfo[]> {
  const wanted = options.cwd === undefined ? undefined : resolve(options.cwd);
  const all = await discover(
    env,
    options.runtime,
    options.subagents ?? false,
    wanted === undefined ? undefined : claudeSlug(wanted),
  );
  const recent = all
    .filter(
      (c) => options.sinceMs === undefined || c.mtimeMs >= options.sinceMs,
    )
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  const result: SessionInfo[] = [];
  for (const c of recent) {
    if (result.length >= options.limit) break;
    const cwd = await readCwd(c.file);
    // Worktree subagents log the worktree as cwd but sit in the parent's project directory.
    if (wanted !== undefined && c.kind === "session" && cwd !== wanted)
      continue;
    if (
      options.mentionsPath !== undefined &&
      !(await mentions(c.file, options.mentionsPath))
    ) {
      continue;
    }
    result.push({
      runtime: c.runtime,
      id: c.id,
      file: c.file,
      project: c.project,
      cwd,
      modified: new Date(c.mtimeMs).toISOString().replace(/\.\d+Z$/, "Z"),
      kind: c.kind,
      parent: c.parent,
    });
  }
  return result;
}

export class SessionNotFoundError extends Error {}

export async function readSession(
  env: Env,
  ref: string,
): Promise<
  ParseResult & { readonly info: Pick<SessionInfo, "runtime" | "id" | "file"> }
> {
  const target = await locate(env, ref);
  const text = await readFile(target.file, "utf8");
  const parse = target.runtime === "pi" ? parsePi : parseClaude;
  return { ...parse(text, target.file, target.id), info: target };
}

async function locate(env: Env, ref: string) {
  const isFile = await stat(ref).then(
    (s) => s.isFile(),
    () => false,
  );
  if (isFile) {
    const head = (await prefix(ref)).split("\n")[0] ?? "";
    const runtime: Runtime = /"type"\s*:\s*"session"/.test(head)
      ? "pi"
      : "claude";
    return { runtime, id: sessionId(runtime, ref), file: resolve(ref) };
  }
  const all = await discover(env, undefined, true);
  const exact = all.filter((c) => c.id === ref);
  const matches =
    exact.length > 0 ? exact : all.filter((c) => c.id.startsWith(ref));
  const [only, second] = matches;
  if (only === undefined) throw new SessionNotFoundError(`no session '${ref}'`);
  if (second !== undefined) {
    throw new SessionNotFoundError(
      `'${ref}' matches ${matches.length} sessions`,
    );
  }
  return { runtime: only.runtime, id: only.id, file: only.file };
}
