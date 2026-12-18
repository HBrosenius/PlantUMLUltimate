import plantUmlEngineUrl from "@plantuml/core/plantuml.js?url";
import graphvizUrl from "@plantuml/core/viz-global.js?url";
import workerUrl from "./canonical.worker.ts?worker&url";
import { classicEngineScript } from "./engine-exceptions";
import { fetchTextWithStallTimeout } from "./stall-fetch";
import { rendererDownloadFinished, rendererDownloadProgress, rendererDownloadStarted } from "./renderer-download";

const assets = new Map<string, Promise<Blob>>();

function scriptBlob(source: string, name: string): Blob {
  // Parser exceptions capture stacks; naming the script keeps that cheap and readable. The text
  // goes straight into a Blob so the ~8 MB of engine source is not kept as JS strings on the main
  // thread; a Blob also crosses postMessage to the frame without copying its bytes, and the frame
  // turns it into a blob: URL of its own.
  return new Blob([source, `\n//# sourceURL=plantuml-renderer-${name}.js`], { type: "text/javascript" });
}

export function loadRendererAssets(layoutEngine: "native" | "graphviz" = "graphviz") {
  const urls = import.meta.env.DEV
    ? [
        "/__renderer_assets__/plantuml.js",
        "/__renderer_assets__/viz-global.js",
        "/__renderer_assets__/canonical.worker.js",
        "/openiconic.js",
      ]
    : [plantUmlEngineUrl, graphvizUrl, workerUrl, "/openiconic.js"];
  return Promise.all(
    urls.map((url, index): Promise<Blob | undefined> => {
      if (index === 1 && layoutEngine === "native") return Promise.resolve(undefined);
      const existing = assets.get(url);
      if (existing) return existing;
      const pending = (async () => {
        rendererDownloadStarted(url);
        let ok = false;
        try {
          // A slow link is fine as long as bytes keep arriving; only a stalled download fails.
          const source = await fetchTextWithStallTimeout(url, {
            maxChars: 10_000_000,
            onProgress: (loaded) => rendererDownloadProgress(url, loaded),
          });
          ok = true;
          return scriptBlob(
            index === 0 ? classicEngineScript(source) : source,
            ["engine", "graphviz", "worker", "icons"][index]!,
          );
        } finally {
          rendererDownloadFinished(url, ok);
        }
      })().catch((error) => {
        assets.delete(url);
        throw error;
      });
      assets.set(url, pending);
      return pending;
    }),
  ).then(([engine, graphviz, worker, icons]) => {
    offerToServiceWorker(urls.filter((_, index) => index !== 1 || layoutEngine !== "native"));
    return { engine: engine!, graphviz, worker: worker!, icons: icons! };
  });
}

/**
 * The service worker precaches only the app shell, so it learns here which renderer assets the page has
 * downloaded and stores them from the HTTP cache. That keeps a first visit offline-capable without a
 * second engine download. Before the first worker controls the page, `ready` resolves once it does.
 */
export function offerToServiceWorker(
  urls: readonly string[],
  serviceWorker: Pick<ServiceWorkerContainer, "controller" | "ready"> | undefined = import.meta.env.DEV
    ? undefined
    : navigator.serviceWorker,
): void {
  if (!serviceWorker) return;
  const message = { type: "CACHE_ASSETS", paths: urls.map((url) => new URL(url, location.href).pathname) };
  const send = (worker: ServiceWorker | null) => worker?.postMessage(message);
  if (serviceWorker.controller) send(serviceWorker.controller);
  else
    void serviceWorker.ready.then(
      (registration) => send(registration.active),
      () => undefined,
    );
}

export { rendererFrameDocument as frameDocument } from "./renderer-frame";
