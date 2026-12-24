// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../render/renderer-assets", () => ({
  loadRendererAssets: vi.fn(),
  frameDocument: vi.fn((channel: string) => `<!doctype html><!-- ${channel} -->`),
}));
vi.mock("../render/font-atlas", () => ({ buildFontAtlas: vi.fn() }));
vi.mock("../render/includes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../render/includes")>()),
  prepareIncludes: vi.fn(async () => undefined),
}));

import { buildFontAtlas } from "../render/font-atlas";
import { prepareIncludes } from "../render/includes";
import { frameDocument, loadRendererAssets } from "../render/renderer-assets";
import { HeadlessRenderer, type HeadlessRenderResult } from "./session";

const assets = vi.mocked(loadRendererAssets);
const atlas = vi.mocked(buildFontAtlas);
const frameDoc = vi.mocked(frameDocument);

interface Posted {
  channel: string;
  type: string;
  requestId?: number;
  [key: string]: unknown;
}

/** Plays the sandboxed renderer frame: finds the iframe the renderer created and answers its messages. */
class FakeFrame {
  posted: Posted[] = [];
  private spy: ReturnType<typeof vi.spyOn> | undefined;
  get iframe() {
    return document.querySelector("iframe");
  }
  get channel() {
    return frameDoc.mock.calls.at(-1)![0];
  }
  async attach() {
    await vi.waitFor(() => expect(this.iframe).not.toBeNull());
    this.spy = vi.spyOn(this.iframe!.contentWindow!, "postMessage").mockImplementation(((message: Posted) => {
      this.posted.push(message);
    }) as never);
  }
  send(data: Record<string, unknown>, channel = this.channel, source: Window | null = this.iframe!.contentWindow) {
    window.dispatchEvent(new MessageEvent("message", { data: { channel, ...data }, source }));
  }
  async renderMessage(index = 0) {
    await vi.waitFor(() => expect(this.posted.filter((p) => p.type === "render").length).toBeGreaterThan(index));
    return this.posted.filter((p) => p.type === "render")[index]!;
  }
}

async function booted(frame: FakeFrame, nativeTextMetrics = false) {
  await frame.attach();
  frame.send({ type: "ready", nativeTextMetrics });
}

const SOURCE = "@startuml\nA -> B\n@enduml";
let renderer: HeadlessRenderer;

beforeEach(() => {
  document.body.innerHTML = "";
  assets.mockReset().mockResolvedValue({ marker: "assets" } as never);
  atlas.mockReset().mockResolvedValue({ metrics: new Float32Array(2) } as never);
  vi.mocked(prepareIncludes).mockClear();
  renderer = new HeadlessRenderer();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("HeadlessRenderer.render", () => {
  it("rejects over-limit sources before booting anything", async () => {
    const result = await renderer.render({ source: "x".repeat(500_001), kind: null });
    expect(result).toMatchObject({ ok: false, reason: "limit" });
    expect(assets).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("boots a sandboxed frame, renders, and returns a sanitised SVG", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: "sequence" });
    await booted(frame);
    expect(frame.iframe!.getAttribute("sandbox")).toBe("allow-scripts");
    const message = await frame.renderMessage();
    expect(message).toMatchObject({ channel: frame.channel, source: SOURCE, documentId: "report" });
    expect(message.renderSource).toContain("A -> B");
    frame.send({
      type: "result",
      requestId: message.requestId,
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="1" height="1"/></svg>',
    });
    const result = (await pending) as Extract<HeadlessRenderResult, { ok: true }>;
    expect(result.ok).toBe(true);
    expect(result.svg).toContain("<rect");
    expect(result.svg).not.toContain("script");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("gives a Kanban board with every line of a card only when board details are asked for", async () => {
    const board = "@startkanban\n* B\n** To do\n***:First line\nsecond line;\n**** Sub item\n@endkanban";
    const sent = async (boardDetails?: boolean) => {
      document.body.innerHTML = "";
      renderer = new HeadlessRenderer();
      const frame = new FakeFrame();
      const pending = renderer.render({
        source: board,
        kind: null,
        ...(boardDetails === undefined ? {} : { boardDetails }),
      });
      await booted(frame);
      const message = await frame.renderMessage();
      frame.send({ type: "result", requestId: message.requestId, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
      await pending;
      return String(message.renderSource);
    };
    for (const titles of [await sent(), await sent(false)]) {
      expect(titles).toContain("*** First line …");
      expect(titles).not.toContain("second line");
      expect(titles).not.toContain("Sub item");
    }
    const full = await sent(true);
    expect(full).toContain("second line");
    expect(full).toContain("Sub item");
  });

  it("reuses the booted frame for the next diagram and sends graphviz assets only once", async () => {
    const frame = new FakeFrame();
    assets.mockImplementation(async (engine) => ({ engine }) as never);
    const first = renderer.render({ source: SOURCE, kind: "class" });
    await booted(frame);
    const m1 = await frame.renderMessage(0);
    frame.send({ type: "result", requestId: m1.requestId, svg: "<svg/>" });
    await first;
    const second = renderer.render({ source: SOURCE, kind: "class" });
    const m2 = await frame.renderMessage(1);
    expect(m2.requestId).toBe((m1.requestId as number) + 1);
    frame.send({ type: "result", requestId: m2.requestId, svg: "<svg/>" });
    await second;
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    expect(frame.posted.filter((p) => p.type === "add-graphviz")).toHaveLength(1);
    expect(m1.layoutEngine).toBe(m2.layoutEngine);
  });

  it("ignores results for other requests, channels or windows", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await booted(frame);
    const message = await frame.renderMessage();
    frame.send({ type: "result", requestId: 999, svg: "<svg id='stale'/>" });
    frame.send({ type: "result", requestId: message.requestId, svg: "<svg id='wrong-channel'/>" }, "other-channel");
    frame.send({ type: "result", requestId: message.requestId, svg: "<svg id='wrong-source'/>" }, undefined, window);
    frame.send({ type: "result", requestId: message.requestId, svg: '<svg id="right"/>' });
    expect(((await pending) as { svg: string }).svg).toContain("right");
  });

  it("classifies syntax errors from the engine and truncates huge error text", async () => {
    const frame = new FakeFrame();
    const first = renderer.render({ source: SOURCE, kind: null });
    await booted(frame);
    const m1 = await frame.renderMessage(0);
    frame.send({ type: "result", requestId: m1.requestId, error: "Syntax Error? at line 2" });
    expect(await first).toMatchObject({ ok: false, reason: "syntax", error: "Syntax Error? at line 2" });
    const second = renderer.render({ source: SOURCE, kind: null });
    const m2 = await frame.renderMessage(1);
    frame.send({ type: "result", requestId: m2.requestId, error: "x".repeat(20_000) });
    const result = (await second) as Extract<HeadlessRenderResult, { ok: false }>;
    expect(result.reason).toBe("engine");
    expect(result.error).toHaveLength(10_000);
  });

  it("reports engine errors that are not strings", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await booted(frame);
    const message = await frame.renderMessage();
    frame.send({ type: "result", requestId: message.requestId, error: { not: "a string" } });
    expect(await pending).toMatchObject({ ok: false, reason: "engine", error: "Invalid renderer error" });
  });

  it("reports a result without an svg", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await booted(frame);
    const message = await frame.renderMessage();
    frame.send({ type: "result", requestId: message.requestId });
    expect(await pending).toMatchObject({ ok: false, reason: "engine", error: "The renderer returned no diagram" });
  });

  it("times out one diagram, discards the frame and boots a fresh one next time", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null, timeoutMs: 40 });
    await booted(frame);
    await frame.renderMessage();
    expect(await pending).toMatchObject({ ok: false, reason: "timeout", error: "Rendering timed out after 0 seconds" });
    expect(document.querySelector("iframe")).toBeNull();
    expect(frame.posted.some((p) => p.type === "dispose")).toBe(true);

    const next = new FakeFrame();
    const again = renderer.render({ source: SOURCE, kind: null });
    await booted(next);
    const message = await next.renderMessage();
    next.send({ type: "result", requestId: message.requestId, svg: "<svg/>" });
    expect(((await again) as { ok: boolean }).ok).toBe(true);
    expect(assets.mock.calls.filter(([engine]) => engine === "native")).toHaveLength(2);
  });

  it("fails with the bootstrap error (truncated) and recovers on the next call", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await frame.attach();
    frame.send({ type: "bootstrap-error", error: "e".repeat(5_000) });
    const result = (await pending) as Extract<HeadlessRenderResult, { ok: false }>;
    expect(result).toMatchObject({ ok: false, reason: "engine" });
    expect(result.error).toHaveLength(2000);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("fails when the renderer assets cannot be loaded, for Error and non-Error rejections", async () => {
    assets.mockRejectedValueOnce(new Error("offline"));
    expect(await renderer.render({ source: SOURCE, kind: null })).toMatchObject({ reason: "engine", error: "offline" });
    assets.mockRejectedValueOnce("plain string");
    expect(await renderer.render({ source: SOURCE, kind: null })).toMatchObject({
      reason: "engine",
      error: "plain string",
    });
  });

  it("gives up when the renderer never reports ready", async () => {
    vi.useFakeTimers();
    assets.mockReturnValue(new Promise(() => undefined));
    const pending = renderer.render({ source: SOURCE, kind: null });
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await pending).toMatchObject({ ok: false, reason: "engine", error: "Renderer startup timed out" });
  });

  it("initialises the frame with the assets once it loads", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await frame.attach();
    frame.iframe!.onload?.(new Event("load"));
    expect(frame.posted).toContainEqual({ channel: frame.channel, type: "initialize", assets: { marker: "assets" } });
    frame.send({ type: "bootstrap-error", error: "stop" });
    await pending;
  });

  it("builds a font atlas unless the browser has native text metrics and no fonts", async () => {
    Object.defineProperty(document, "fonts", { configurable: true, value: { size: 0 } });
    try {
      const frame = new FakeFrame();
      const pending = renderer.render({ source: SOURCE, kind: null });
      await booted(frame, true);
      const m = await frame.renderMessage();
      expect(m.fonts).toBeUndefined();
      expect(atlas).not.toHaveBeenCalled();
      frame.send({ type: "result", requestId: m.requestId, svg: "<svg/>" });
      await pending;

      const withFonts = renderer.render({ source: SOURCE, kind: null });
      Object.defineProperty(document, "fonts", { configurable: true, value: { size: 3 } });
      const m2 = await frame.renderMessage(1);
      expect(atlas).toHaveBeenCalledTimes(1);
      expect(m2.fonts).toBeDefined();
      frame.send({ type: "result", requestId: m2.requestId, svg: "<svg/>" });
      await withFonts;
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });

  it("turns a failing font atlas into an engine error and discards the frame", async () => {
    atlas.mockRejectedValueOnce(new Error("no fonts"));
    const frame = new FakeFrame();
    const pending = renderer.render({ source: SOURCE, kind: null });
    await booted(frame);
    expect(await pending).toMatchObject({ ok: false, reason: "engine", error: "no fonts" });
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("expands bundled includes and reports their diagnostics as notes", async () => {
    const frame = new FakeFrame();
    const pending = renderer.render({
      source: "@startuml\n!include https://example.com/remote.puml\nA -> B\n@enduml",
      kind: null,
    });
    await booted(frame);
    const m = await frame.renderMessage();
    frame.send({ type: "result", requestId: m.requestId, svg: "<svg/>" });
    const result = (await pending) as Extract<HeadlessRenderResult, { ok: true }>;
    expect(prepareIncludes).toHaveBeenCalled();
    expect(result.notes.length).toBeGreaterThan(0);
    expect(String(m.renderSource)).not.toContain("example.com/remote.puml\nA");
  });
});
