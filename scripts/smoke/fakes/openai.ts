// A scripted OpenAI-compatible chat endpoint. pi talks to it in place of a real
// model: it reads the SMOKE marker in the first user message and answers each
// request with the next scripted tool call, so the real pi, the real extension
// and the real tools run with no model behind them.
type Message = { role: string; content?: unknown };

function chunk(delta: object, finish: string | null): string {
  const body = {
    id: "c",
    object: "chat.completion.chunk",
    created: 0,
    model: "m",
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
  return `data: ${JSON.stringify(body)}\n\n`;
}

function toolCall(name: string, args: object): string {
  const call = {
    index: 0,
    id: `call_${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
  return (
    chunk({ role: "assistant", tool_calls: [call] }, null) +
    chunk({}, "tool_calls")
  );
}

function text(content: string): string {
  return chunk({ role: "assistant", content }, null) + chunk({}, "stop");
}

const TRANSCRIPTS =
  "${CLAUDE_PLUGIN_ROOT}/skills/me-mode/scripts/transcripts/cli.ts";

function reply(marker: string, messages: Message[]): string {
  const system = JSON.stringify(
    messages.find((m) => m.role === "system")?.content,
  );
  const skillPath = /[^\s"'<>]*\/skills\/me-mode\/SKILL\.md/.exec(system)?.[0];
  const steps: Record<string, string[]> = {
    "SMOKE-SKILL-OK": [toolCall("read", { path: skillPath })],
    "SMOKE-WORKER-OK": [
      toolCall("read", { path: skillPath }),
      toolCall("Agent", {
        description: "child",
        prompt: "Reply with SMOKE-CHILD-DONE",
        model: "worker",
      }),
    ],
    "SMOKE-ROOT-OK": [
      toolCall("bash", { command: `bun ${TRANSCRIPTS} --help` }),
    ],
    "SMOKE-OWN-OK": [
      toolCall("bash", {
        command: `bun ${TRANSCRIPTS} list --cwd "$PWD" --limit 5`,
      }),
    ],
  };
  const done = messages.filter((m) => m.role === "tool").length;
  return steps[marker]?.[done] ?? text(marker);
}

export function startFakeOpenAI() {
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const { messages } = (await req.json()) as { messages: Message[] };
      const first = JSON.stringify(
        messages.find((m) => m.role === "user")?.content,
      );
      const marker = /SMOKE-[A-Z]+-OK/.exec(first)?.[0];
      const out =
        marker === undefined ? text("child done") : reply(marker, messages);
      return new Response(`${out}data: [DONE]\n\n`, {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}/v1`,
    stop: () => server.stop(true),
  };
}
