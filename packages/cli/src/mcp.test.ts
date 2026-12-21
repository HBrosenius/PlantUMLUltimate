import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import { serveMcp } from "./mcp";
import { checkSource } from "./checks";
import { listKinds } from "./mcp-kinds";
import { REVIEWED_KINDS } from "./model";
import { DIAGRAM_KIND_ORDER, kindsWith, kindText } from "@plantuml-studio/review-core";
import { run } from "./run";

vi.setConfig({ testTimeout: 60_000 });

const GOOD = "@startuml\nAlice -> Bob: hello\n@enduml\n";
const BAD = "@startuml\nAlice -> Bob: hello\n";
const AFTER = "@startuml\nAlice -> Bob: hello\nBob -> Alice: hi\n@enduml\n";

type Message = Record<string, any>;
const request = (id: number, method: string, params?: unknown): Message => ({ jsonrpc: "2.0", id, method, params });
const call = (id: number, name: string, args: unknown): Message => request(id, "tools/call", { name, arguments: args });
const INITIALIZE = request(1, "initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "test", version: "0" },
});

/** Runs the server in memory over the given lines and returns every output line, parsed. */
async function session(cwd: string, lines: Array<Message | string>) {
  const written: string[] = [];
  const logged: string[] = [];
  const input = lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line)) + "\n");
  const status = await serveMcp({
    input: (async function* () {
      yield* input;
    })(),
    write: (line) => void written.push(line),
    log: (text) => void logged.push(text),
    cwd,
    version: "9.9.9",
  });
  expect(written.every((line) => line.endsWith("\n") && line.indexOf("\n") === line.length - 1)).toBe(true);
  const messages = written.map((line) => JSON.parse(line) as Message);
  const byId = (id: number) => messages.find((message) => message.id === id)!;
  return { status, messages, byId, logged };
}

describe("MCP server (in memory)", () => {
  let repo: FixtureRepo;
  let plain: string;
  beforeAll(() => {
    repo = createFixtureRepo();
    plain = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-mcp-"));
    writeFileSync(join(plain, "good.puml"), GOOD);
    writeFileSync(join(plain, "bad.puml"), BAD);
    mkdirSync(join(plain, "sub"));
    writeFileSync(join(plain, "sub", "inner.puml"), BAD);
    symlinkSync(dirname(plain), join(plain, "escape"));
  });
  afterAll(() => {
    repo.dispose();
    rmSync(plain, { recursive: true, force: true });
  });

  it("answers initialize, ping and tools/list, and ignores notifications", async () => {
    const { byId, messages, status } = await session(plain, [
      INITIALIZE,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      request(2, "ping"),
      request(3, "tools/list"),
    ]);
    expect(status).toBe(0);
    expect(messages).toHaveLength(3);
    expect(byId(1).result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "plantuml-studio", version: "9.9.9" },
    });
    expect(byId(2).result).toEqual({});
    const tools = byId(3).result.tools as Array<Message>;
    expect(tools.map((tool) => tool.name)).toEqual(["check", "review", "list_kinds"]);
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(tool.annotations.readOnlyHint).toBe(true);
    }
  });

  it("lists every diagram kind from the registry with list_kinds", async () => {
    const { byId } = await session(plain, [
      request(1, "tools/list"),
      call(2, "list_kinds", {}),
      call(3, "list_kinds", undefined),
      call(4, "list_kinds", { kind: "gantt" }),
    ]);
    const tool = (byId(1).result.tools as Message[]).find((item) => item.name === "list_kinds")!;
    expect(tool.inputSchema).toEqual({ type: "object", properties: {}, additionalProperties: false });
    expect(tool.inputSchema.required).toBeUndefined();
    const { structuredContent, content, isError } = byId(2).result;
    expect(isError).toBe(false);
    expect(structuredContent).toEqual(JSON.parse(JSON.stringify(listKinds())));
    const kinds = structuredContent.kinds as Array<Message>;
    expect(kinds.map((kind) => kind.id)).toEqual([...DIAGRAM_KIND_ORDER]);
    expect(kinds.filter((kind) => kind.semanticReview).map((kind) => kind.id)).toEqual(kindsWith("semanticReview"));
    expect(new Set(kinds.filter((kind) => kind.semanticReview).map((kind) => kind.id))).toEqual(REVIEWED_KINDS);
    expect(kinds.find((kind) => kind.id === "gantt")).toEqual({
      id: "gantt",
      label: "Gantt",
      markers: ["@startgantt", "@endgantt"],
      syntaxChecks: true,
      semanticReview: true,
    });
    expect(kinds.find((kind) => kind.id === "plantuml")).toMatchObject({ syntaxChecks: false, semanticReview: false });
    expect(structuredContent.extensions).toContain(".puml");
    expect(content[0].text).toContain("gantt: Gantt (@startgantt); syntax checks yes, semantic review yes");
    expect(content[0].text.split("\n")).toHaveLength(kinds.length + 1);
    expect(byId(3).result.structuredContent).toEqual(structuredContent);
    expect(byId(4).error.code).toBe(-32602);
  });

  it("reports syntaxChecks as the check command behaves on each kind's sample diagram", () => {
    for (const kind of listKinds().kinds) {
      const { diagram } = checkSource("sample.puml", kindText(kind.id).themePreview);
      expect(diagram.syntax === "checked", kind.id).toBe(kind.syntaxChecks);
    }
  });

  it("negotiates the protocol version: the client's if supported, else ours", async () => {
    const old = await session(plain, [request(1, "initialize", { protocolVersion: "2024-11-05" })]);
    expect(old.byId(1).result.protocolVersion).toBe("2024-11-05");
    const future = await session(plain, [request(1, "initialize", { protocolVersion: "2099-01-01" })]);
    expect(future.byId(1).result.protocolVersion).toBe("2025-06-18");
  });

  it("checks a clean and a broken document in `source`", async () => {
    const { byId } = await session(plain, [
      call(1, "check", { source: GOOD }),
      call(2, "check", { source: BAD, name: "scratch/new.puml" }),
      call(3, "check", { source: BAD, strict: true }),
    ]);
    expect(byId(1).result.isError).toBe(false);
    expect(byId(1).result.structuredContent).toMatchObject({ command: "check", ok: true, version: 1 });
    expect(byId(1).result.content[0].text).toContain("1 diagram checked");
    const broken = byId(2).result.structuredContent;
    expect(broken.ok).toBe(false);
    expect(broken.findings.map((f: Message) => [f.file, f.code, f.severity])).toEqual([
      ["scratch/new.puml", "missing-end", "error"],
    ]);
    expect(byId(2).result.content[0].text).toContain("scratch/new.puml:1:1: error [missing-end]");
    expect(byId(3).result.structuredContent.strict).toBe(true);
  });

  it("checks files and directories in `paths`, with or without Git", async () => {
    const outside = await session(plain, [call(1, "check", { paths: ["good.puml", "sub"] })]);
    const result = outside.byId(1).result.structuredContent;
    expect(result.files.map((f: Message) => f.path)).toEqual(["good.puml", "sub/inner.puml"]);
    expect(result.ok).toBe(false);
    const inside = await session(repo.root, [call(1, "check", { paths: ["docs/sequence.puml"] })]);
    expect(inside.byId(1).result.structuredContent.files.map((f: Message) => f.path)).toEqual(["docs/sequence.puml"]);
  });

  it("returns tool errors, not protocol errors, for bad usage", async () => {
    const { byId, status } = await session(plain, [
      call(1, "check", {}),
      call(2, "check", { source: GOOD, paths: ["good.puml"] }),
      call(3, "check", { paths: ["missing.puml"] }),
      call(4, "check", { paths: ["../outside.puml"] }),
      call(5, "check", { paths: ["escape/anything.puml"] }),
      call(6, "check", { paths: [join(dirname(plain), "x.puml")] }),
      call(7, "check", { paths: ["*.puml"] }),
      call(8, "check", { paths: ["-"] }),
      call(9, "check", { paths: ["README.md"] }),
      call(10, "check", { name: "x.puml", paths: ["good.puml"] }),
    ]);
    expect(status).toBe(0);
    for (let id = 1; id <= 10; id += 1) {
      expect(byId(id).error, `call ${id}`).toBeUndefined();
      expect(byId(id).result.isError, `call ${id}`).toBe(true);
    }
    expect(byId(3).result.content[0].text).toContain("no such file: missing.puml");
    for (const id of [4, 5, 6]) expect(byId(id).result.content[0].text).toContain("outside the working directory");
    expect(byId(7).result.content[0].text).toContain("globs are not supported");
    // The message has no terminal-only hint or prefix.
    expect(byId(3).result.content[0].text).not.toMatch(/--help|plantuml-studio:/);
  });

  it("reports an oversized source as a skipped file", async () => {
    const { byId } = await session(plain, [call(1, "check", { source: "x".repeat(1024 * 1024 + 1) })]);
    expect(byId(1).result.structuredContent.findings.map((f: Message) => f.code)).toEqual(["file-skipped"]);
  });

  it("reviews two documents, in memory and without Git", async () => {
    const { byId } = await session(plain, [
      call(1, "review", { before: GOOD, after: AFTER, name: "flow.puml" }),
      call(2, "review", { before: GOOD, after: GOOD }),
      call(3, "review", { before: GOOD, after: "@startgantt\n[A] lasts 2 days\n@endgantt\n" }),
      call(4, "review", { before: GOOD }),
      call(5, "review", { before: GOOD, after: AFTER, base: "HEAD" }),
      call(6, "review", {}),
      call(7, "review", { before: "x".repeat(1024 * 1024 + 1), after: GOOD }),
      call(8, "review", { head: "HEAD" }),
      call(9, "review", { before: GOOD, after: AFTER, name: " " }),
    ]);
    const changed = byId(1).result;
    expect(changed.isError).toBe(false);
    expect(changed.structuredContent).toMatchObject({ command: "review", ok: true, version: 1 });
    expect(changed.structuredContent.files.map((f: Message) => [f.path, f.status])).toEqual([
      ["flow.puml", "modified"],
    ]);
    expect(changed.structuredContent.summary.groups).toBeGreaterThan(0);
    expect(changed.content[0].text).toContain("flow.puml");
    expect(byId(2).result.structuredContent.files).toEqual([]);
    expect(byId(3).result.content[0].text).toContain("different kinds of diagram");
    for (const id of [3, 4, 5, 6, 7, 8, 9]) expect(byId(id).result.isError, `call ${id}`).toBe(true);
  });

  it("reviews a Git change by refs, and says so when there is no repository", async () => {
    const git = await session(repo.root, [
      call(1, "review", { base: "base", head: "HEAD" }),
      call(2, "review", { base: "no-such-ref" }),
      call(3, "review", { base: "--upload-pack=x" }),
    ]);
    expect(git.byId(1).result.isError).toBe(false);
    expect(git.byId(1).result.structuredContent.files.length).toBeGreaterThan(0);
    expect(git.byId(2).result.isError).toBe(true);
    expect(git.byId(3).result.content[0].text).toContain('must not start with "-"');
    const none = await session(plain, [call(1, "review", { base: "HEAD" })]);
    expect(none.byId(1).result).toMatchObject({ isError: true });
    expect(none.byId(1).result.content[0].text).toContain("not inside a Git working tree");
  });

  it("gives JSON-RPC errors for invalid requests and parameters", async () => {
    const { byId, messages } = await session(plain, [
      "this is not json",
      "[1,2]",
      '{"jsonrpc":"1.0","id":3,"method":"ping"}',
      { jsonrpc: "2.0", id: 4 },
      request(5, "no/such/method"),
      request(6, "tools/call", { name: "nope", arguments: {} }),
      request(7, "tools/call", {}),
      request(8, "tools/call", { name: "check", arguments: "x" }),
      call(9, "check", { source: 5 }),
      call(10, "check", { paths: "a.puml" }),
      call(11, "check", { surprise: true }),
      { jsonrpc: "2.0", id: { nested: 1 }, method: "ping" },
      { jsonrpc: "2.0", id: 13, result: {} },
      request(14, "ping"),
    ]);
    expect(messages.filter((m) => m.error?.code === -32700)).toHaveLength(1);
    expect(messages.filter((m) => m.error?.code === -32600 && m.id === null)).toHaveLength(3);
    expect(byId(4).error.code).toBe(-32600);
    expect(byId(5).error.code).toBe(-32601);
    for (const id of [6, 7, 8, 9, 10, 11]) expect(byId(id).error.code, `request ${id}`).toBe(-32602);
    expect(byId(13)).toBeUndefined();
    expect(byId(14).result).toEqual({});
  });

  it("handles messages split across chunks, and a last line without a newline", async () => {
    const written: string[] = [];
    const text = JSON.stringify(request(1, "ping")) + "\n" + JSON.stringify(request(2, "ping"));
    await serveMcp({
      input: (async function* () {
        yield text.slice(0, 10);
        yield new TextEncoder().encode(text.slice(10, 40));
        yield text.slice(40);
      })(),
      write: (line) => void written.push(line),
      log: () => {},
      cwd: plain,
      version: "1",
    });
    expect(written.map((line) => JSON.parse(line).id)).toEqual([1, 2]);
  });

  it("refuses a message over the size limit and keeps serving", async () => {
    const written: string[] = [];
    await serveMcp({
      input: (async function* () {
        yield "x".repeat(9 * 1024 * 1024);
        yield "x".repeat(1024) + "\n" + JSON.stringify(request(2, "ping")) + "\n";
      })(),
      write: (line) => void written.push(line),
      log: () => {},
      cwd: plain,
      version: "1",
    });
    const messages = written.map((line) => JSON.parse(line) as Message);
    expect(messages[0]?.error?.code).toBe(-32600);
    expect(messages.at(-1)).toMatchObject({ id: 2, result: {} });
    expect(messages).toHaveLength(2);
  });
});

describe("plantuml-studio mcp (the bundled process)", () => {
  let dir: string;
  let bundle: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-mcp-proc-"));
    mkdirSync(join(dir, "dist"));
    bundle = join(dir, "dist", "cli.mjs");
    // The same bundle the build makes (scripts/build.mjs), written to a temporary place so the test needs no build.
    await build({
      entryPoints: [fileURLToPath(new URL("./cli.ts", import.meta.url))],
      outfile: bundle,
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      logLevel: "silent",
      external: ["playwright-core"],
    });
    writeFileSync(join(dir, "package.json"), '{"version":"1.2.3"}');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function exchange(args: string[], messages: Array<Message | string>) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [bundle, ...args], { cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => void (stdout += chunk));
      child.stderr.on("data", (chunk: Buffer) => void (stderr += chunk));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(messages.map((m) => (typeof m === "string" ? m : JSON.stringify(m)) + "\n").join(""));
    });
  }

  it("speaks only JSON-RPC on stdout and exits 0 when the client closes stdin", async () => {
    const { code, stdout, stderr } = await exchange(
      ["mcp"],
      [
        INITIALIZE,
        { jsonrpc: "2.0", method: "notifications/initialized" },
        request(2, "tools/list"),
        call(3, "check", { source: GOOD }),
        call(4, "check", { source: BAD }),
        call(5, "review", { before: GOOD, after: AFTER }),
        call(6, "review", { before: GOOD, after: "@startgantt\n@endgantt\n" }),
        call(7, "check", { paths: ["../nowhere.puml"] }),
        request(8, "nope"),
        call(9, "nope", {}),
        call(10, "list_kinds", {}),
        "not json",
      ],
    );
    expect(code).toBe(0);
    expect(stderr).toBe("");
    const lines = stdout.split("\n").filter((line) => line !== "");
    const messages = lines.map((line) => JSON.parse(line) as Message);
    for (const message of messages) expect(message.jsonrpc).toBe("2.0");
    const byId = (id: number) => messages.find((message) => message.id === id)!;
    expect(byId(1).result.serverInfo).toEqual({ name: "plantuml-studio", version: "1.2.3" });
    expect((byId(2).result.tools as Message[]).map((tool) => tool.name)).toEqual(["check", "review", "list_kinds"]);
    expect(byId(3).result.structuredContent.ok).toBe(true);
    expect(byId(4).result.structuredContent.findings[0].code).toBe("missing-end");
    expect(byId(5).result.structuredContent.command).toBe("review");
    expect(byId(6).result.isError).toBe(true);
    expect(byId(7).result.isError).toBe(true);
    expect(byId(8).error.code).toBe(-32601);
    expect(byId(9).error.code).toBe(-32602);
    expect(byId(10).result.structuredContent.kinds.map((kind: Message) => kind.id)).toEqual([...DIAGRAM_KIND_ORDER]);
    expect(messages.filter((m) => m.error?.code === -32700)).toHaveLength(1);
  });

  it("prints usage and exits 2 for mcp with arguments, and exits 0 for mcp --help", async () => {
    const extra = await exchange(["mcp", "--port", "1"], []);
    expect(extra.code).toBe(2);
    expect(extra.stdout).toBe("");
    expect(extra.stderr).toContain("mcp takes no arguments");
    const help = await exchange(["mcp", "--help"], []);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("plantuml-studio mcp");
  });
});

describe("run() with the mcp command", () => {
  it("hands over to serveMcp and returns its status", async () => {
    expect(await run(["mcp"], { cwd: ".", stdout: () => {}, stderr: () => {}, serveMcp: async () => 7 })).toBe(7);
  });
  it("exits 2 when no server is wired in", async () => {
    let stderr = "";
    expect(await run(["mcp"], { cwd: ".", stdout: () => {}, stderr: (text) => void (stderr += text) })).toBe(2);
    expect(stderr).toContain("not available");
  });
});
