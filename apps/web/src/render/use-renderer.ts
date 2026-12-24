import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { RenderResult, RenderStatus } from "../model";
import { planForPlantUmlRenderer, type RenderPlan } from "./plantuml-source";
import {
  includeCacheVersion,
  includeRefreshVersion,
  mayContainIncludes,
  prepareIncludes,
  subscribeIncludeCache,
  type LineMap,
} from "./includes";
import {
  hashText,
  includeContextFor,
  includeContextSignature,
  includeEnvironmentVersion,
  subscribeIncludeEnvironment,
} from "./include-environment";
import { mapErrorPictureToSource, mapSyntaxErrorToSource } from "./syntax-error";
import { loadRendererAssets, frameDocument } from "./renderer-assets";
import { renderSafetyError } from "./render-safety";
import { boardTitlesOnly, useBoardTitlesOnly } from "./board-detail";
import { sizeHint } from "./board-short";
import { sanitizeSvg } from "./sanitize-svg";
import { pictureLayout, type PictureLayout } from "./kanban-picture";
import { measurePreviewPhase, recordPreviewDuration, recordPreviewPhase } from "./preview-performance";
import { buildFontAtlas } from "./font-atlas";
import { renderDebounceMs } from "./render-debounce";

interface PendingRender {
  requestId: number;
  source: string;
  documentId: string;
  renderSource: string;
  layoutEngine: RendererLayoutEngine;
  /** Maps lines of `renderSource` back to the files they came from; absent when nothing was expanded. */
  lineMap?: LineMap | undefined;
  /** The text the font measurements are built from, when that is less than `renderSource`. */
  atlasSource?: string | undefined;
  /** Identifies the expanded text, so an included file that changed is not served from the cache. */
  includeKey: string;
  /** Changes the finished picture; loaded while the render is prepared. */
  layout?: PictureLayout;
}
interface FrameMessage {
  channel: string;
  type: string;
  requestId?: number;
  svg?: string;
  error?: string;
  durationMs?: number;
  nativeTextMetrics?: boolean;
  timings?: Record<string, unknown>;
}
/** Where the worker's time went (see canonical.worker.ts), kept as the latest preview timing marks. */
function recordWorkerTimings(message: FrameMessage): void {
  const t = message.timings;
  if (!t || typeof t !== "object") return;
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  const durations: [string, number | undefined][] = [
    ["worker-total", number(message.durationMs)],
    ["worker-sprites", number(t.spriteMs)],
    ["worker-boxes", number(t.boxMs)],
    [
      "worker-hop",
      number(t.postedAt) === undefined ? undefined : performance.timeOrigin + performance.now() - number(t.postedAt)!,
    ],
  ];
  for (const [phase, ms] of durations) if (ms !== undefined) recordPreviewDuration(phase, Math.max(0, ms));
}
const TIMEOUT_MS = 15_000;
const RENDER_TIMEOUT_MS = 30_000;
/**
 * How long a superseded render may keep the worker before it is treated as hung and the worker is
 * replaced. A replacement costs about 130 ms (engine script load plus init), so a render that is
 * merely slow is better finished (its result is dropped and the worker stays warm) than killed; only
 * one that is still running after this long is assumed stuck, so a wedged engine cannot hold the
 * newest edit for more than this.
 */
export const SUPERSEDED_GRACE_MS = 3000;
const CACHE_BYTES = 20_000_000;
const CACHE_ENTRIES = 50;
const DOCUMENT_PREVIEWS = 20;
const cacheKey = (layoutEngine: RendererLayoutEngine, source: string, includeKey = "") =>
  JSON.stringify([layoutEngine, source, includeKey, boardTitlesOnly()]);
/**
 * Finished diagrams, shared by every preview in the page (tabs, dialogs, comparisons) and keyed by
 * what determines the picture: layout engine, source and expanded includes. A document id is not part
 * of the key; a hit is restamped for the document that asks.
 */
const renderCache = new Map<string, RenderResult>();
/** For tests: forgets every cached diagram. */
export function clearRenderCache() {
  renderCache.clear();
}
function rememberDocument(last: Map<string, RenderResult>, documentId: string, completed: RenderResult) {
  last.delete(documentId);
  last.set(documentId, completed);
  if (last.size > DOCUMENT_PREVIEWS) last.delete(last.keys().next().value!);
}
function rememberRender(key: string, completed: RenderResult) {
  renderCache.delete(key);
  renderCache.set(key, completed);
  let bytes = [...renderCache].reduce(
    (total, [entry, value]) => total + 2 * (entry.length + (value.svg?.length ?? 0)),
    0,
  );
  while (renderCache.size > CACHE_ENTRIES || bytes > CACHE_BYTES) {
    const oldest = renderCache.entries().next().value;
    if (!oldest) break;
    bytes -= 2 * (oldest[0].length + (oldest[1].svg?.length ?? 0));
    renderCache.delete(oldest[0]);
  }
}

/** What the last expansion of a source found: each include and what went wrong with it. */
export interface RenderIncludeInfo {
  includes: RenderPlan["includes"];
  diagnostics: RenderPlan["diagnostics"];
}

function publishIncludes(set: Dispatch<SetStateAction<RenderIncludeInfo | undefined>>, plan: RenderPlan | undefined) {
  if (!plan) return set(undefined);
  const next = { includes: plan.includes, diagnostics: plan.diagnostics };
  const key = JSON.stringify(next);
  set((previous) => (previous && JSON.stringify(previous) === key ? previous : next));
}

export type RendererLayoutEngine = "native" | "graphviz";
export function rendererLayoutEngineForDiagramKind(kind: string): RendererLayoutEngine {
  return ["gantt", "sequence", "wbs", "kanban", "mindmap"].includes(kind) ? "native" : "graphviz";
}
export function useRenderer(
  source: string,
  enabled = true,
  layoutEngine: RendererLayoutEngine = "graphviz",
  documentId = "default",
  options: { prewarm?: boolean } = {},
) {
  // A board is drawn again when the person switches between titles only and everything.
  const titlesOnly = useBoardTitlesOnly();
  const pending = useRef<PendingRender | undefined>(undefined);
  const latest = useRef({ source, documentId });
  latest.current = { source, documentId };
  // The renderer outlives tabs, view modes and layout engines: it starts the first time a preview is
  // wanted and then stays warm until the hook unmounts. Hiding the preview only stops requests.
  const [started, setStarted] = useState(enabled);
  if (enabled && !started) setStarted(true);
  // With `prewarm`, fetch and boot the engine as soon as the page is idle, before any preview is
  // wanted (the new-document chooser and Code view do not need one yet), so the first diagram only
  // pays for rendering.
  const prewarm = options.prewarm === true;
  useEffect(() => {
    if (!prewarm || started) return;
    const start = () => setStarted(true);
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(start, { timeout: 150 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(start, 50);
    return () => window.clearTimeout(timer);
  }, [prewarm, started]);
  // The document that is active when the app starts needs Graphviz (about 590 KiB gzip) for its first
  // preview, and `ensureGraphviz` would only start that download once the engine is up. Starting it now
  // runs both downloads together; the assets are shared by URL, so nothing is fetched twice. Kinds that
  // lay out natively never download it here.
  useEffect(() => {
    if (!prewarm || !started || layoutEngine !== "graphviz") return;
    void loadRendererAssets("graphviz").catch(() => undefined);
  }, [prewarm, started, layoutEngine]);
  const wanted = useRef(enabled);
  wanted.current = enabled;
  const requestId = useRef(0);
  const flush = useRef<(() => void) | undefined>(undefined);
  const supersede = useRef<(() => void) | undefined>(undefined);
  const busy = useRef<(() => boolean) | undefined>(undefined);
  const lastRenderMs = useRef<number | undefined>(undefined);
  const lastEditAt = useRef<number | undefined>(undefined);
  // The newest picture each document of this preview has shown, so a tab switch keeps something to dim.
  const lastByDocument = useRef(new Map<string, RenderResult>());
  const [status, setStatus] = useState<RenderStatus>("idle");
  const [result, setResult] = useState<RenderResult | undefined>();
  const [restart, setRestart] = useState(0);
  const [includeInfo, setIncludeInfo] = useState<RenderIncludeInfo>();
  const includeKeyRef = useRef("");
  // Includes read other diagrams of the document and files loaded from a repository or folder; either
  // changing means the same source may need a new render.
  // Loads only matter to a preview that is waiting for one; otherwise every theme or file that finishes
  // loading would restart every other preview. A refresh request always matters.
  const waitingForLoads = useRef(false);
  const includeVersion =
    useSyncExternalStore(subscribeIncludeCache, () => (waitingForLoads.current ? includeCacheVersion() : 0)) +
    useSyncExternalStore(subscribeIncludeCache, includeRefreshVersion) +
    useSyncExternalStore(subscribeIncludeEnvironment, includeEnvironmentVersion);
  const expandable = mayContainIncludes(source);
  const includeSignature = expandable ? includeContextSignature(includeContextFor(documentId)) : "";

  useEffect(() => {
    if (!started) return;
    let disposed = false;
    let frame: HTMLIFrameElement | undefined;
    let channel = "";
    let ready = false;
    let nativeTextMetrics = false;
    let booting = false;
    let graphvizSent = false;
    let inFlight: PendingRender | undefined;
    let timeout: number | undefined;
    let obsoleteTimer: number | undefined;
    let startupTimeout: number | undefined;
    let recoveryTimer: number | undefined;
    let recoveryAttempted = false;
    let bootVersion = 0;
    const isCurrent = (request: PendingRender) =>
      request.requestId === requestId.current &&
      request.source === latest.current.source &&
      request.documentId === latest.current.documentId;
    const removeFrame = () => {
      ready = false;
      booting = false;
      graphvizSent = false;
      const retired = frame;
      if (retired) {
        const owner = retired.contentWindow;
        const retiredChannel = channel;
        const finish = () => {
          window.clearTimeout(deadline);
          window.removeEventListener("message", disposed);
          retired.remove();
        };
        const disposed = (event: MessageEvent) => {
          if (event.source === owner && event.data?.channel === retiredChannel && event.data.type === "disposed")
            finish();
        };
        const deadline = window.setTimeout(finish, 100);
        window.addEventListener("message", disposed);
        owner?.postMessage({ channel: retiredChannel, type: "dispose" }, "*");
      }
      frame = undefined;
      window.clearTimeout(timeout);
      window.clearTimeout(obsoleteTimer);
      obsoleteTimer = undefined;
      window.clearTimeout(startupTimeout);
    };
    const fail = (error: string, request = inFlight ?? pending.current) => {
      if (disposed || (request && !isCurrent(request))) return;
      // A warm-up that fails while no preview is wanted stays silent; the next request boots again.
      if (!request && !wanted.current) return;
      setStatus("error");
      setResult((previous) => ({
        requestId: requestId.current,
        source: latest.current.source,
        documentId: latest.current.documentId,
        durationMs: 0,
        error,
        ...(previous?.documentId === latest.current.documentId && previous.svg
          ? { svg: previous.svg, source: previous.source }
          : {}),
      }));
    };
    const sendPending = () => {
      if (!ready || inFlight || !pending.current || !frame?.contentWindow) return;
      const request = pending.current;
      pending.current = undefined;
      if (!isCurrent(request)) return;
      inFlight = request;
      const abandoned = () => disposed || inFlight !== request || !isCurrent(request);
      const armRenderTimeout = () => {
        window.clearTimeout(timeout);
        timeout = window.setTimeout(() => {
          if (inFlight !== request) return;
          fail("Rendering timed out. Reduce the diagram size or check its source and try again.", request);
          inFlight = undefined;
          removeFrame();
          if (pending.current) void boot();
        }, RENDER_TIMEOUT_MS);
      };
      // Graphviz joins the running worker the first time a diagram needs it; downloading it has its own
      // stall timeout, so the render timeout only starts once it is in place.
      const preparation = Promise.all([ensureGraphviz(request), pictureLayout(request.source)]).then(([, layout]) => {
        request.layout = layout;
        if (abandoned()) return undefined;
        armRenderTimeout();
        if (nativeTextMetrics && document.fonts.size === 0) return undefined;
        const atlasStart = performance.now();
        return buildFontAtlas(request.atlasSource ?? request.renderSource, abandoned).finally(() =>
          recordPreviewPhase("font-atlas", atlasStart),
        );
      });
      void preparation.then(
        (fonts) => {
          if (disposed || inFlight !== request) return;
          if (!isCurrent(request)) {
            inFlight = undefined;
            window.clearTimeout(timeout);
            window.clearTimeout(obsoleteTimer);
            obsoleteTimer = undefined;
            sendPending();
            return;
          }
          if (lastEditAt.current !== undefined) recordPreviewPhase("edit-to-post", lastEditAt.current);
          const { lineMap: _lineMap, includeKey: _includeKey, atlasSource: _atlas, layout: _layout, ...wire } = request;
          frame?.contentWindow?.postMessage(
            { channel, type: "render", ...wire, fonts },
            "*",
            fonts ? [fonts.metrics.buffer] : [],
          );
        },
        (error) => {
          if (disposed || inFlight !== request) return;
          fail(error instanceof Error ? error.message : "Could not prepare diagram text", request);
          inFlight = undefined;
          window.clearTimeout(timeout);
          window.clearTimeout(obsoleteTimer);
          obsoleteTimer = undefined;
          sendPending();
        },
      );
    };
    const ensureGraphviz = async (request: PendingRender) => {
      if (request.layoutEngine !== "graphviz" || graphvizSent) return;
      const { graphviz } = await loadRendererAssets("graphviz");
      if (disposed || graphvizSent || !frame?.contentWindow) return;
      graphvizSent = true;
      frame.contentWindow.postMessage({ channel, type: "add-graphviz", graphviz }, "*");
    };
    supersede.current = () => {
      const obsolete = inFlight;
      if (!obsolete || isCurrent(obsolete) || obsoleteTimer !== undefined) return;
      // Let short renders finish normally, but don't block a newer edit behind expensive work.
      obsoleteTimer = window.setTimeout(() => {
        obsoleteTimer = undefined;
        if (disposed || inFlight !== obsolete || isCurrent(obsolete)) return;
        frame?.contentWindow?.postMessage({ channel, type: "cancel", requestId: obsolete.requestId }, "*");
        inFlight = undefined;
        window.clearTimeout(timeout);
        sendPending();
      }, SUPERSEDED_GRACE_MS);
    };
    busy.current = () => inFlight !== undefined;
    flush.current = () => {
      if (!frame && !booting) void boot();
      else sendPending();
    };
    const startupFailed = (error: string) => {
      if (inFlight && isCurrent(inFlight) && !pending.current) pending.current = inFlight;
      removeFrame();
      inFlight = undefined;
      if (!recoveryAttempted) {
        recoveryAttempted = true;
        recoveryTimer = window.setTimeout(() => void boot(), 100);
      } else
        fail(
          `The local PlantUML renderer could not start after an automatic retry. Browser security settings or blocked asset loading may be preventing it. ${error}`,
        );
    };
    const boot = async () => {
      removeFrame();
      window.clearTimeout(recoveryTimer);
      booting = true;
      const version = ++bootVersion;
      try {
        // Downloading has its own stall timeout; the startup timer covers only the frame and worker.
        const assets = await loadRendererAssets("native");
        if (disposed || version !== bootVersion) return;
        startupTimeout = window.setTimeout(() => {
          bootVersion += 1;
          startupFailed("Renderer startup timed out");
        }, TIMEOUT_MS);
        channel = `plantuml-${crypto.randomUUID()}`;
        frame = document.createElement("iframe");
        // Keep a layout box so browser callbacks are not deferred solely because the frame is display:none.
        Object.assign(frame.style, {
          position: "fixed",
          width: "1px",
          height: "1px",
          right: "0",
          bottom: "0",
          pointerEvents: "none",
          border: "0",
        });
        frame.tabIndex = -1;
        frame.title = "Local PlantUML renderer";
        frame.setAttribute("aria-hidden", "true");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("data-renderer-channel", channel);
        frame.srcdoc = frameDocument(channel);
        frame.onload = () => {
          if (!disposed && version === bootVersion)
            frame?.contentWindow?.postMessage({ channel, type: "initialize", assets }, "*");
        };
        document.body.append(frame);
      } catch (error) {
        if (!disposed && version === bootVersion) startupFailed(error instanceof Error ? error.message : String(error));
      }
    };
    const receive = (event: MessageEvent<FrameMessage>) => {
      const message = event.data;
      if (!message || message.channel !== channel || event.source !== frame?.contentWindow) return;
      if (message.type === "ready") {
        nativeTextMetrics = message.nativeTextMetrics === true;
        window.clearTimeout(startupTimeout);
        booting = false;
        ready = true;
        sendPending();
        return;
      }
      if (message.type === "bootstrap-error") {
        startupFailed(typeof message.error === "string" ? message.error.slice(0, 10_000) : "Unknown startup error");
        return;
      }
      if (message.type !== "result" || !inFlight || message.requestId !== inFlight.requestId) return;
      recordWorkerTimings(message);
      const request = inFlight;
      inFlight = undefined;
      window.clearTimeout(timeout);
      window.clearTimeout(obsoleteTimer);
      obsoleteTimer = undefined;
      // Stale SVGs can be very large. Drop them before parsing, sanitizing, or caching them.
      if (!isCurrent(request)) {
        sendPending();
        return;
      }
      const completed: RenderResult = {
        requestId: request.requestId,
        source: request.source,
        documentId: request.documentId,
        durationMs:
          typeof message.durationMs === "number" && Number.isFinite(message.durationMs) && message.durationMs >= 0
            ? message.durationMs
            : 0,
      };
      try {
        if (message.error) {
          completed.error =
            typeof message.error === "string"
              ? message.error.slice(0, 10_000)
              : "The renderer returned an invalid error";
          // The engine counted lines in the expanded text; report the file and line the author wrote.
          if (request.lineMap) completed.error = mapSyntaxErrorToSource(completed.error, request.lineMap);
          const hint = sizeHint(completed.error, request.source, boardTitlesOnly());
          if (hint) completed.error = `${completed.error}\n${hint}`;
        } else if (typeof message.svg === "string") {
          const svg = request.lineMap ? mapErrorPictureToSource(message.svg, request.lineMap) : message.svg;
          completed.svg = measurePreviewPhase("sanitize-incoming", () => sanitizeSvg(svg));
          if (request.layout) completed.svg = request.layout(completed.svg);
        } else completed.error = "The renderer returned no diagram";
      } catch (error) {
        completed.error = error instanceof Error ? error.message : "Invalid SVG";
      }
      if (!completed.error) lastRenderMs.current = completed.durationMs;
      if (completed.svg) {
        rememberRender(cacheKey(request.layoutEngine, request.source, request.includeKey), completed);
        rememberDocument(lastByDocument.current, request.documentId, completed);
      }
      if (isCurrent(request)) {
        if (completed.error) fail(completed.error, request);
        else {
          setResult(completed);
          setStatus("idle");
        }
      }
      sendPending();
    };
    window.addEventListener("message", receive);
    void boot();
    return () => {
      disposed = true;
      bootVersion += 1;
      window.removeEventListener("message", receive);
      window.clearTimeout(recoveryTimer);
      removeFrame();
      flush.current = undefined;
      supersede.current = undefined;
      busy.current = undefined;
    };
  }, [started, restart]);

  useEffect(() => {
    const id = ++requestId.current;
    pending.current = undefined;
    supersede.current?.();
    const now = performance.now();
    const sinceLastEditMs = lastEditAt.current === undefined ? undefined : now - lastEditAt.current;
    lastEditAt.current = now;
    if (!enabled) {
      setStatus("idle");
      return;
    }
    const context = includeContextFor(documentId);
    const initialPlan = expandable ? planForPlantUmlRenderer(source, context) : undefined;
    const includeKey = initialPlan ? hashText(initialPlan.text) : "";
    includeKeyRef.current = includeKey;
    waitingForLoads.current = Boolean(initialPlan && initialPlan.pending.length > 0);
    publishIncludes(setIncludeInfo, initialPlan);
    // A preview already rendered for this exact source needs no debounce and no renderer.
    const cached = renderCache.get(cacheKey(layoutEngine, source, includeKey));
    if (cached) {
      const hit = { ...cached, documentId, requestId: id };
      rememberDocument(lastByDocument.current, documentId, hit);
      setResult(hit);
      setStatus("idle");
      return;
    }
    // After a tab switch, keep showing the newest preview this document already has (dimmed by the
    // stale-preview styling, as for an edit in the same document) instead of an empty pane.
    setResult((previous) => {
      if (previous?.documentId === documentId) return previous;
      const newest = lastByDocument.current.get(documentId);
      return newest ? { ...newest, requestId: id } : previous;
    });
    setStatus("rendering");
    const delay = renderDebounceMs({
      busy: busy.current?.() ?? false,
      lastRenderMs: lastRenderMs.current,
      sinceLastEditMs,
    });
    const timer = window.setTimeout(() => {
      const error = renderSafetyError(source);
      if (error) {
        setStatus("error");
        setResult((previous) => ({
          requestId: id,
          source,
          documentId,
          durationMs: 0,
          error,
          ...(previous?.documentId === documentId && previous.svg
            ? { svg: previous.svg, source: previous.source }
            : {}),
        }));
        return;
      }
      const queue = () => {
        if (cancelled || requestId.current !== id) return;
        // Expanded again now that everything it needed is loaded.
        const plan = measurePreviewPhase("source-plan", () => planForPlantUmlRenderer(source, context));
        const key = expandable ? hashText(plan.text) : "";
        includeKeyRef.current = key;
        publishIncludes(setIncludeInfo, expandable ? plan : undefined);
        pending.current = {
          requestId: id,
          source,
          documentId,
          renderSource: plan.text,
          layoutEngine,
          lineMap: plan.map,
          includeKey: key,
          atlasSource: plan.atlasText,
        };
        flush.current?.();
      };
      // Bundled themes, the bundled C4 library and files from a repository or folder load on demand;
      // sources without includes keep the synchronous path.
      if (initialPlan && initialPlan.pending.length > 0) void prepareIncludes(source, context).then(queue, queue);
      else queue();
    }, delay);
    let cancelled = false;
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // `expandable` follows `source`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, source, documentId, layoutEngine, restart, includeSignature, includeVersion, titlesOnly]);

  // Stable until the source or engine changes, so a memoised consumer does not re-render on every App render.
  const retry = useCallback(() => {
    renderCache.delete(cacheKey(layoutEngine, source, includeKeyRef.current));
    setRestart((value) => value + 1);
  }, [layoutEngine, source]);
  return {
    status,
    result: result?.documentId === documentId ? result : undefined,
    retry,
    includes: expandable ? includeInfo : undefined,
  };
}
