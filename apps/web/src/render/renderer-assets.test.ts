import { afterEach, expect, it, vi } from "vitest";
vi.mock("./engine-exceptions", () => ({ classicEngineScript: (source: string) => source }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it("native diagrams prepare three assets, with Graphviz fetched only when requested", async () => {
  const fetch = vi.fn(async () => new Response("/* local script */"));
  vi.stubGlobal("fetch", fetch);
  const { loadRendererAssets } = await import("./renderer-assets");
  const native = await loadRendererAssets("native");
  expect(native.graphviz).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(3);
  await loadRendererAssets("native");
  const graph = await loadRendererAssets("graphviz");
  expect(graph.engine).toBe(native.engine);
  // Blobs, so the main thread keeps no script strings; the frame turns them into its own blob: URLs.
  expect(graph.graphviz).toBeInstanceOf(Blob);
  expect(await graph.graphviz!.text()).toBe("/* local script */\n//# sourceURL=plantuml-renderer-graphviz.js");
  expect(fetch).toHaveBeenCalledTimes(4);
});
it("retries a failed asset without downloading successful assets again", async () => {
  let failed = false;
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("viz-global") && !failed) {
      failed = true;
      return new Response("", { status: 503 });
    }
    return new Response("/* local script */");
  });
  vi.stubGlobal("fetch", fetch);
  const { loadRendererAssets } = await import("./renderer-assets");
  await expect(loadRendererAssets("graphviz")).rejects.toThrow("Could not load");
  await expect(loadRendererAssets("graphviz")).resolves.toHaveProperty("graphviz");
  expect(fetch).toHaveBeenCalledTimes(5);
});
it("tells the service worker which renderer assets the page downloaded, by path, once it controls the page", async () => {
  // The paths are resolved against the page's address, which the Node test environment lacks.
  vi.stubGlobal("location", { href: "https://app.test/" });
  const { offerToServiceWorker } = await import("./renderer-assets");
  const controller = { postMessage: vi.fn() };
  offerToServiceWorker(["/assets/plantuml-abc.js", "/openiconic.js"], {
    controller: controller as unknown as ServiceWorker,
    // Never consulted while a controller exists; a pending promise avoids an unhandled rejection.
    ready: new Promise<ServiceWorkerRegistration>(() => undefined),
  });
  expect(controller.postMessage).toHaveBeenCalledWith({
    type: "CACHE_ASSETS",
    paths: ["/assets/plantuml-abc.js", "/openiconic.js"],
  });
  const active = { postMessage: vi.fn() };
  offerToServiceWorker(["/assets/canonical.worker-def.js"], {
    controller: null,
    ready: Promise.resolve({ active } as unknown as ServiceWorkerRegistration),
  });
  await Promise.resolve();
  expect(active.postMessage).toHaveBeenCalledWith({ type: "CACHE_ASSETS", paths: ["/assets/canonical.worker-def.js"] });
  expect(() => offerToServiceWorker(["/x.js"], undefined)).not.toThrow();
});
