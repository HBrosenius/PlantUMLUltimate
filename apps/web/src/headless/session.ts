import { buildFontAtlas } from "../render/font-atlas";
import { mayContainIncludes, prepareIncludes } from "../render/includes";
import { pictureLayout } from "../render/kanban-picture";
import { planForPlantUmlRenderer } from "../render/plantuml-source";
import { sizeHint } from "../render/board-short";
import { loadRendererAssets, frameDocument } from "../render/renderer-assets";
import { renderSafetyError } from "../render/render-safety";
import { sanitizeSvg } from "../render/sanitize-svg";
import { mapErrorPictureToSource, mapSyntaxErrorToSource } from "../render/syntax-error";
import { rendererLayoutEngineForDiagramKind, type RendererLayoutEngine } from "../render/use-renderer";

/**
 * Renders PlantUML sources one at a time for `plantuml-ultimate report` (B6 R3), through the same pieces the app's
 * `useRenderer` hook uses: the include expander (no network, no files; only the bundled library and themes), the
 * render safety limits, the sandboxed renderer frame and its worker, the font handling, error mapping and the SVG
 * sanitiser. It is the hook's protocol without React, the editor or the debounce. Everything it loads comes from
 * the page's own origin, which the CLI serves from local files.
 */
export interface HeadlessRenderRequest {
  source: string;
  /** The diagram kind from `detectDiagramKind`; it picks the layout engine as the app does. */
  kind: string | null;
  /** Gives up on one diagram after this long (the app uses 30 s). */
  timeoutMs?: number;
  /**
   * Draw every line and sub-item of each card on a Kanban board. Without it a card shows only its title, as in the
   * app by default. The app's own browser setting is not read here: the caller says what it wants for each picture.
   */
  boardDetails?: boolean;
}

export type HeadlessRenderResult =
  | { ok: true; svg: string; durationMs: number; notes: string[] }
  | { ok: false; reason: "timeout" | "limit" | "syntax" | "engine"; error: string; notes: string[] };

interface FrameMessage {
  channel?: string;
  type?: string;
  requestId?: number;
  svg?: string;
  error?: string;
  nativeTextMetrics?: boolean;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const STARTUP_TIMEOUT_MS = 30_000;

export class HeadlessRenderer {
  private frame: HTMLIFrameElement | undefined;
  private channel = "";
  private ready: Promise<boolean> | undefined;
  private graphvizSent = false;
  private requestId = 0;
  private waiter: ((message: FrameMessage) => void) | undefined;
  private failBoot: ((error: Error) => void) | undefined;

  constructor() {
    window.addEventListener("message", (event: MessageEvent<FrameMessage>) => {
      const message = event.data;
      if (!message || message.channel !== this.channel || event.source !== this.frame?.contentWindow) return;
      if (message.type === "bootstrap-error") this.failBoot?.(new Error(String(message.error).slice(0, 2000)));
      else this.waiter?.(message);
    });
  }

  private boot(): Promise<boolean> {
    return (this.ready ??= new Promise<boolean>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Renderer startup timed out")), STARTUP_TIMEOUT_MS);
      const settle = (fn: () => void) => {
        window.clearTimeout(timer);
        this.waiter = undefined;
        this.failBoot = undefined;
        fn();
      };
      this.failBoot = (error) => settle(() => reject(error));
      this.waiter = (message) => {
        if (message.type === "ready") settle(() => resolve(message.nativeTextMetrics === true));
      };
      loadRendererAssets("native").then(
        (assets) => {
          this.channel = `plantuml-${crypto.randomUUID()}`;
          const frame = document.createElement("iframe");
          Object.assign(frame.style, { position: "fixed", width: "1px", height: "1px", right: "0", bottom: "0" });
          frame.title = "Local PlantUML renderer";
          frame.setAttribute("sandbox", "allow-scripts");
          frame.srcdoc = frameDocument(this.channel);
          frame.onload = () =>
            frame.contentWindow?.postMessage({ channel: this.channel, type: "initialize", assets }, "*");
          this.frame = frame;
          document.body.append(frame);
        },
        (error: unknown) => settle(() => reject(error instanceof Error ? error : new Error(String(error)))),
      );
    }).catch((error: unknown) => {
      this.dispose();
      throw error;
    }));
  }

  /** Throws the frame away; the next render boots a fresh one (after a timeout or an engine failure). */
  private dispose(): void {
    const frame = this.frame;
    this.frame = undefined;
    this.ready = undefined;
    this.graphvizSent = false;
    this.waiter = undefined;
    this.failBoot = undefined;
    frame?.contentWindow?.postMessage({ channel: this.channel, type: "dispose" }, "*");
    frame?.remove();
  }

  async render(request: HeadlessRenderRequest): Promise<HeadlessRenderResult> {
    const { source, timeoutMs = DEFAULT_TIMEOUT_MS } = request;
    const titlesOnly = request.boardDetails !== true;
    const limit = renderSafetyError(source);
    if (limit) return { ok: false, reason: "limit", error: limit, notes: [] };
    // Expand includes exactly as the app does. There is no document or repository context here, so only the
    // bundled library and themes expand; a remote or file include is blocked or reported as missing.
    const expandable = mayContainIncludes(source);
    if (expandable) await prepareIncludes(source, undefined).catch(() => undefined);
    const plan = planForPlantUmlRenderer(source, undefined, titlesOnly);
    const notes = expandable ? plan.diagnostics.map((item) => item.message) : [];
    const layoutEngine: RendererLayoutEngine = rendererLayoutEngineForDiagramKind(request.kind ?? "");

    let nativeTextMetrics: boolean;
    try {
      nativeTextMetrics = await this.boot();
    } catch (error) {
      return { ok: false, reason: "engine", error: error instanceof Error ? error.message : String(error), notes };
    }
    const frame = this.frame;
    if (!frame?.contentWindow) return { ok: false, reason: "engine", error: "Renderer frame is gone", notes };
    try {
      if (layoutEngine === "graphviz" && !this.graphvizSent) {
        const { graphviz } = await loadRendererAssets("graphviz");
        this.graphvizSent = true;
        frame.contentWindow.postMessage({ channel: this.channel, type: "add-graphviz", graphviz }, "*");
      }
      const fonts =
        nativeTextMetrics && document.fonts.size === 0 ? undefined : await buildFontAtlas(plan.atlasText ?? plan.text);
      const requestId = (this.requestId += 1);
      const started = performance.now();
      const message = await new Promise<FrameMessage>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          this.waiter = undefined;
          reject(new Error("timeout"));
        }, timeoutMs);
        this.waiter = (incoming) => {
          if (incoming.type !== "result" || incoming.requestId !== requestId) return;
          window.clearTimeout(timer);
          this.waiter = undefined;
          resolve(incoming);
        };
        frame.contentWindow!.postMessage(
          {
            channel: this.channel,
            type: "render",
            requestId,
            source,
            documentId: "report",
            renderSource: plan.text,
            layoutEngine,
            fonts,
          },
          "*",
          fonts ? [fonts.metrics.buffer] : [],
        );
      });
      const durationMs = performance.now() - started;
      if (message.error) {
        const text = typeof message.error === "string" ? message.error.slice(0, 10_000) : "Invalid renderer error";
        const mapped = plan.map ? mapSyntaxErrorToSource(text, plan.map) : text;
        const hint = sizeHint(mapped, source, titlesOnly);
        return {
          ok: false,
          reason: /syntax/i.test(text) ? "syntax" : "engine",
          error: hint ? `${mapped}\n${hint}` : mapped,
          notes,
        };
      }
      if (typeof message.svg !== "string")
        return { ok: false, reason: "engine", error: "The renderer returned no diagram", notes };
      const picture = plan.map ? mapErrorPictureToSource(message.svg, plan.map) : message.svg;
      const layout = await pictureLayout(source, titlesOnly);
      return { ok: true, svg: layout(sanitizeSvg(picture)), durationMs, notes };
    } catch (error) {
      this.dispose();
      if (error instanceof Error && error.message === "timeout") {
        return {
          ok: false,
          reason: "timeout",
          error: `Rendering timed out after ${Math.round(timeoutMs / 1000)} seconds`,
          notes,
        };
      }
      return { ok: false, reason: "engine", error: error instanceof Error ? error.message : String(error), notes };
    }
  }
}
