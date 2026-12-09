export type Runtime = "claude" | "pi";
export type Role = "user" | "assistant" | "tool_call" | "tool_result";

export interface TranscriptEvent {
  readonly runtime: Runtime;
  readonly session: string;
  readonly cwd?: string | undefined;
  readonly timestamp?: string | undefined;
  readonly role: Role;
  readonly text: string;
  readonly tool?: string | undefined;
  readonly file: string;
  readonly line: number;
}

export interface ParseResult {
  readonly events: TranscriptEvent[];
  /** Records or content blocks that carry no conversation turn, by kind. */
  readonly skipped: Record<string, number>;
  /** 1-based numbers of lines that are not valid JSON objects. */
  readonly malformed: number[];
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function blocksOf(content: unknown): unknown[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? (content as unknown[]) : [];
}

function flatten(content: unknown): string {
  return blocksOf(content)
    .map((block) =>
      isObject(block) && block.type === "text" ? (str(block.text) ?? "") : "",
    )
    .filter((text) => text !== "")
    .join("\n");
}

function* records(
  text: string,
  result: ParseResult,
): Generator<{ line: number; record: Json }> {
  const lines = text.split("\n");
  for (const [index, raw] of lines.entries()) {
    if (raw.trim() === "") continue;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      result.malformed.push(index + 1);
      continue;
    }
    if (isObject(value)) yield { line: index + 1, record: value };
    else result.malformed.push(index + 1);
  }
}

function count(result: ParseResult, kind: string): void {
  result.skipped[kind] = (result.skipped[kind] ?? 0) + 1;
}

export function parseClaude(
  text: string,
  file: string,
  session: string,
): ParseResult {
  const result: ParseResult = { events: [], skipped: {}, malformed: [] };
  const toolNames = new Map<string, string>();
  for (const { line, record } of records(text, result)) {
    const type = str(record.type) ?? "untyped";
    if (type !== "user" && type !== "assistant") {
      count(result, type);
      continue;
    }
    const message = isObject(record.message) ? record.message : {};
    const base = {
      runtime: "claude" as const,
      session,
      cwd: str(record.cwd),
      timestamp: str(record.timestamp),
      file,
      line,
    };
    const blocks = blocksOf(message.content);
    if (blocks.length === 0) count(result, `${type}.empty`);
    for (const block of blocks) {
      const kind = isObject(block) ? str(block.type) : undefined;
      if (!isObject(block) || kind === undefined) {
        count(result, `${type}.untyped`);
      } else if (kind === "text") {
        const body = str(block.text) ?? "";
        if (body !== "")
          result.events.push({ ...base, role: type, text: body });
      } else if (kind === "tool_use") {
        const name = str(block.name) ?? "";
        const id = str(block.id);
        if (id !== undefined) toolNames.set(id, name);
        result.events.push({
          ...base,
          role: "tool_call",
          text: JSON.stringify(block.input ?? {}),
          tool: name,
        });
      } else if (kind === "tool_result") {
        const id = str(block.tool_use_id);
        const tool = id === undefined ? undefined : toolNames.get(id);
        result.events.push({
          ...base,
          role: "tool_result",
          text: flatten(block.content),
          tool,
        });
      } else {
        count(result, `${type}.${kind}`);
      }
    }
  }
  return result;
}

export function parsePi(
  text: string,
  file: string,
  session: string,
): ParseResult {
  const result: ParseResult = { events: [], skipped: {}, malformed: [] };
  let cwd: string | undefined;
  for (const { line, record } of records(text, result)) {
    const type = str(record.type) ?? "untyped";
    if (type === "session") {
      cwd = str(record.cwd);
      continue;
    }
    if (type !== "message") {
      count(result, type);
      continue;
    }
    const message = isObject(record.message) ? record.message : {};
    const role = str(message.role) ?? "untyped";
    const base = {
      runtime: "pi" as const,
      session,
      cwd,
      timestamp: str(record.timestamp),
      file,
      line,
    };
    if (role === "user") {
      const body = flatten(message.content);
      if (body !== "")
        result.events.push({ ...base, role: "user", text: body });
    } else if (role === "toolResult") {
      const tool = str(message.toolName);
      result.events.push({
        ...base,
        role: "tool_result",
        text: flatten(message.content),
        tool,
      });
    } else if (role === "assistant") {
      for (const block of blocksOf(message.content)) {
        const kind = isObject(block) ? str(block.type) : undefined;
        if (!isObject(block) || kind === undefined) {
          count(result, "assistant.untyped");
        } else if (kind === "text") {
          const body = str(block.text) ?? "";
          if (body !== "")
            result.events.push({ ...base, role: "assistant", text: body });
        } else if (kind === "toolCall") {
          result.events.push({
            ...base,
            role: "tool_call",
            text: JSON.stringify(block.arguments ?? {}),
            tool: str(block.name) ?? "",
          });
        } else {
          count(result, `assistant.${kind}`);
        }
      }
    } else {
      count(result, `message.${role}`);
    }
  }
  return result;
}
