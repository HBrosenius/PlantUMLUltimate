/// <reference lib="webworker" />
import { parseHTML, DOMParser, SVGElement, Event as DOMEvent } from "linkedom";
import { atlasContext, type FontAtlas } from "./font-atlas";
import { describeSyntaxError } from "./syntax-error";
import { resetSpriteStats, spriteCanvas, spriteStats } from "./sprite-canvas";
function nativeTextContext(): ReturnType<typeof atlasContext> | undefined {
  try {
    const context = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(300, 150).getContext("2d") : null;
    if (!context) return undefined;
    const measurements = new Map<string, TextMetrics>();
    let measurementBytes = 0;
    let font = context.font;
    return {
      get font() {
        return font;
      },
      set font(value: string) {
        const size = Number(value.match(/([\d.]+)px\s+/)?.[1]);
        if (!Number.isFinite(size) || size <= 0 || size > 512 || value.length > 1000)
          throw new Error("Unsupported rendering font size");
        if (value !== font) {
          context.font = value;
          font = value;
        }
      },
      measureText(text: string) {
        if (text.length > 10_000) throw new Error("Text exceeds the supported rendering limits");
        const key = JSON.stringify([font, text]);
        let metrics = measurements.get(key);
        if (!metrics) {
          metrics = context.measureText(text);
          const bytes = key.length * 2 + 128;
          if (measurements.size < 50_000 && measurementBytes + bytes <= 4_000_000) {
            measurements.set(key, metrics);
            measurementBytes += bytes;
          }
        }
        return metrics;
      },
    };
  } catch {
    return undefined;
  }
}
// Two measuring contexts live as long as the worker (one for sprite text, one for text boxes), so
// each render reuses the canvas and its bounded measurement cache instead of building new ones.
const nativeMeasurementContext = nativeTextContext();
const nativeBoundsContext = nativeTextContext();
const nativeMetrics = Boolean(nativeMeasurementContext);

// TeaVM writes verbose parser timing to console.log. WebKit's inspector attaches
// the multi-megabyte data URL to every log record, making themed renders crawl
// when DevTools or automation is connected. Results and errors use postMessage;
// preserve console.warn/error for unexpected diagnostics.
console.log = () => {};

const { document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
const createElement = document.createElement.bind(document);
const appendHead = document.head.appendChild.bind(document.head);
document.head.appendChild = ((node: HTMLElement) => {
  if (node.tagName.toLowerCase() !== "script") return appendHead(node);
  // The engine's dynamic loader expects a DOM load event even for preloaded sprites.
  // Only bundled OpenIconic is available; arbitrary scripts never execute here.
  const src = node.getAttribute("src") ?? (node as HTMLScriptElement).src;
  const bundled = src === "openiconic.js" || src === "/openiconic.js";
  setTimeout(() => node.dispatchEvent(new DOMEvent(bundled ? "load" : "error") as unknown as Event), 0);
  return node;
}) as typeof document.head.appendChild;
let fonts: FontAtlas;
let measurementContext: ReturnType<typeof atlasContext>;
let boundsContext: ReturnType<typeof atlasContext>;
document.createElement = ((name: string) => {
  if (name.toLowerCase() === "canvas") return spriteCanvas(() => measurementContext);
  return createElement(name);
}) as typeof document.createElement;
const boxStats = { calls: 0, ms: 0 };
function boxOf(element: Element) {
  const size = Number(element.getAttribute("font-size") ?? 12);
  const context = boundsContext;
  context.font = `${size}px ${element.getAttribute("font-family") ?? "sans-serif"}`;
  const metrics = context.measureText(element.textContent ?? "");
  const ascent = metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent || size * 0.8;
  const descent = metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent || size * 0.2;
  return {
    x: -metrics.actualBoundingBoxLeft,
    y: -ascent,
    width: Math.max(metrics.width, metrics.actualBoundingBoxRight) + Math.max(0, metrics.actualBoundingBoxLeft),
    height: ascent + descent,
  };
}
Object.defineProperty(SVGElement.prototype, "getBBox", {
  value(this: Element) {
    const started = performance.now();
    try {
      return boxOf(this);
    } finally {
      boxStats.calls += 1;
      boxStats.ms += performance.now() - started;
    }
  },
});
Object.assign(globalThis, {
  window: globalThis,
  document,
  DOMParser,
  XMLSerializer: class {
    serializeToString(node: { toString(): string }) {
      return node.toString();
    }
  },
});

let renderToString:
  ((lines: string[], done: (svg: string) => void, fail: (error: unknown) => void) => void) | undefined;
let graphvizLoaded = false;
// The renderer frame hands every script over as a blob: URL it created from the bundled asset text.
// Refuse anything else so a message can never make the worker load a remote script.
function trustedScriptUrl(url: unknown): string {
  if (typeof url !== "string" || !url.startsWith("blob:")) throw new Error("Renderer scripts must be blob: URLs");
  return url;
}
// The engine looks Graphviz up when it lays out a graph, so it can be added after the engine loaded.
function loadGraphviz(url: unknown) {
  if (graphvizLoaded || !url) return;
  const script = trustedScriptUrl(url);
  Object.defineProperty(document, "currentScript", { value: { tagName: "SCRIPT", src: script }, configurable: true });
  importScripts(script);
  graphvizLoaded = true;
}
self.onmessage = async (event: MessageEvent) => {
  const request = event.data;
  if (request.type === "initialize") {
    try {
      Object.defineProperty(document, "currentScript", {
        value: { tagName: "SCRIPT", src: request.graphviz },
        configurable: true,
      });
      loadGraphviz(request.graphviz);
      importScripts(trustedScriptUrl(request.engine), trustedScriptUrl(request.icons));
      renderToString = (globalThis as typeof globalThis & { __plantumlRenderToString: typeof renderToString })
        .__plantumlRenderToString;
      self.postMessage({ type: "ready", nativeTextMetrics: nativeMetrics });
    } catch (error) {
      self.postMessage({ type: "bootstrap-error", error: String(error) });
    }
    return;
  }
  if (request.type === "load-graphviz") {
    try {
      loadGraphviz(request.graphviz);
    } catch (error) {
      self.postMessage({ type: "bootstrap-error", error: String(error) });
    }
    return;
  }
  if (request.type !== "render" || !renderToString) return;
  fonts = request.fonts;
  measurementContext = fonts ? atlasContext(fonts) : nativeMeasurementContext!;
  boundsContext = fonts ? atlasContext(fonts) : nativeBoundsContext!;
  delete (globalThis as typeof globalThis & { _measureCtx?: unknown })._measureCtx;
  resetSpriteStats();
  boxStats.calls = 0;
  boxStats.ms = 0;
  const started = performance.now();
  const send = (value: { svg?: string; error?: string; recoverable?: boolean }) =>
    self.postMessage({
      type: "result",
      requestId: request.requestId,
      durationMs: performance.now() - started,
      // Where the worker's time went, for the preview timing marks: sprite encoding, text boxes, and
      // the clock at posting so the receiver can time the hop back.
      timings: {
        spriteMs: spriteStats.ms,
        sprites: spriteStats.sprites,
        spritesCached: spriteStats.cached,
        spriteUrlChars: spriteStats.urlChars,
        boxMs: boxStats.ms,
        boxCalls: boxStats.calls,
        postedAt: performance.timeOrigin + performance.now(),
      },
      ...value,
    });
  try {
    renderToString(
      request.renderSource.split(/\r\n|\r|\n/),
      (svg) => {
        // Only parse the (possibly multi-megabyte) result when it can contain the engine's
        // rendered syntax-error text; valid diagrams skip the DOM round trip entirely.
        const syntaxError = /Syntax/i.test(svg) ? describeSyntaxError(svg, new DOMParser()) : undefined;
        // A syntax error is rendered by a healthy engine, so the frame may keep this worker.
        send(syntaxError ? { error: syntaxError, recoverable: true } : { svg });
      },
      (error) => send({ error: String(error) }),
    );
  } catch (error) {
    send({ error: String(error) });
  }
};
