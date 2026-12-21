import { invalidInput, TOOLS } from "./mcp-tools";

/**
 * A minimal MCP server over standard input and output (newline-delimited JSON-RPC 2.0): initialize, ping,
 * tools/list and tools/call. Hand-written because the official SDK doubled the bundle (docs/k6-cli-mcp-plan.md,
 * section 6.3). Nothing but protocol messages is written through `write`; diagnostics go to `log`.
 */
export interface McpIo {
  /** Input, in chunks, until the client closes it. */
  input: AsyncIterable<Uint8Array | string>;
  /** Writes one protocol message (one line, newline included). */
  write(line: string): void;
  log(text: string): void;
  cwd: string;
  version: string;
}

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
/** A longer line is refused: a diagram is at most 1 MiB per document and a call carries two. */
const MAX_LINE_BYTES = 8 * 1024 * 1024;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

type Id = string | number | null;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

async function handle(method: string, params: unknown, io: McpIo): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const requested = isObject(params) ? params.protocolVersion : undefined;
      const supported = SUPPORTED_VERSIONS.find((version) => version === requested);
      return {
        protocolVersion: supported ?? SUPPORTED_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "plantuml-studio", version: io.version },
        instructions:
          "Read-only PlantUML tools. Call `check` after editing a .puml file and `review` to see what a change means.",
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
          name,
          title,
          description,
          inputSchema,
          annotations,
        })),
      };
    case "tools/call": {
      if (!isObject(params) || typeof params.name !== "string")
        throw new RpcError(INVALID_PARAMS, "tools/call needs a tool name");
      const tool = TOOLS.find((candidate) => candidate.name === params.name);
      if (tool === undefined) throw new RpcError(INVALID_PARAMS, `unknown tool "${params.name}"`);
      const args = params.arguments ?? {};
      if (!isObject(args)) throw new RpcError(INVALID_PARAMS, "arguments must be an object");
      const problem = invalidInput(tool, args);
      if (problem !== undefined) throw new RpcError(INVALID_PARAMS, `${tool.name}: ${problem}`);
      // A failing tool is a tool error the agent can read, not a protocol error and never a crash.
      const outcome = await tool.call(args, io.cwd);
      return {
        content: [{ type: "text", text: outcome.text }],
        ...(outcome.structured === undefined ? {} : { structuredContent: outcome.structured }),
        isError: outcome.isError,
      };
    }
    default:
      throw new RpcError(METHOD_NOT_FOUND, `method not found: ${method}`);
  }
}

/** Handles one line. Returns the response line, or undefined for a notification (which gets no answer). */
async function handleLine(line: string, io: McpIo): Promise<string | undefined> {
  const reply = (id: Id, body: { result: unknown } | { error: { code: number; message: string } }) =>
    JSON.stringify({ jsonrpc: "2.0", id, ...body });
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return reply(null, { error: { code: PARSE_ERROR, message: "invalid JSON" } });
  }
  if (!isObject(message) || message.jsonrpc !== "2.0")
    return reply(null, { error: { code: INVALID_REQUEST, message: "not a JSON-RPC 2.0 message" } });
  const hasId = Object.hasOwn(message, "id");
  const id = message.id;
  if (hasId && id !== null && typeof id !== "string" && typeof id !== "number")
    return reply(null, { error: { code: INVALID_REQUEST, message: "id must be a string or a number" } });
  if (typeof message.method !== "string") {
    // A response to a request we never sent is ignored; anything else is malformed.
    if (hasId && ("result" in message || "error" in message)) return undefined;
    return reply((hasId ? id : null) as Id, { error: { code: INVALID_REQUEST, message: "missing method" } });
  }
  if (!hasId) {
    // Notifications (notifications/initialized, cancelled, ...) need no answer.
    return undefined;
  }
  try {
    return reply(id as Id, { result: await handle(message.method, message.params, io) });
  } catch (error) {
    if (error instanceof RpcError) return reply(id as Id, { error: { code: error.code, message: error.message } });
    io.log(`internal error in ${message.method}: ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    return reply(id as Id, { error: { code: INTERNAL_ERROR, message: "internal error" } });
  }
}

/** Serves until the input ends, then waits for the calls in flight. Resolves with the exit status. */
export async function serveMcp(io: McpIo): Promise<number> {
  const pending = new Set<Promise<void>>();
  const decoder = new TextDecoder();
  let buffer = "";
  let discarding = false;

  const send = (text: string) => {
    try {
      io.write(`${text}\n`);
    } catch (error) {
      io.log(`cannot write to the client: ${error instanceof Error ? error.message : error}`);
    }
  };
  const dispatch = (line: string) => {
    const task = handleLine(line, io).then((answer) => {
      if (answer !== undefined) send(answer);
    });
    const tracked = task.finally(() => pending.delete(tracked));
    pending.add(tracked);
  };
  const takeLines = () => {
    for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (discarding) discarding = false;
      else if (line !== "") dispatch(line);
    }
    if (buffer.length > MAX_LINE_BYTES) {
      // No newline within the limit: refuse the message, skip to the next line break.
      buffer = "";
      if (!discarding)
        send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: { code: INVALID_REQUEST, message: "message is too large" },
          }),
        );
      discarding = true;
    }
  };

  for await (const chunk of io.input) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    takeLines();
  }
  buffer += decoder.decode();
  if (buffer.trim() !== "" && !discarding) dispatch(buffer.trim());
  await Promise.all(pending);
  return 0;
}
