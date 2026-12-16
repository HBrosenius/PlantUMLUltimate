import { describe, expect, it, vi } from "vitest";
import { serviceWorkerSource } from "../vite.config";

/** Node's Request rejects relative URLs; a service worker resolves them against its own origin. */
class FakeRequest {
  cache: string;
  constructor(
    public url: string,
    init: { cache?: string } = {},
  ) {
    this.cache = init.cache ?? "default";
  }
}

type Listener = (event: Record<string, unknown>) => void;

/** Runs the generated service worker against in-memory Cache Storage and a controllable network. */
function startWorker(files: string[], network: (url: string, init?: RequestInit) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const key = (input: string | Request) =>
    new URL(typeof input === "string" ? input : input.url, "https://app.test").pathname;
  const openCache = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      put: async (input: string | Request, response: Response) => void store.set(key(input), response),
      match: async (input: string | Request) => store.get(key(input))?.clone(),
      addAll: async (inputs: Array<string | Request>) => {
        for (const input of inputs) {
          const response = await network(typeof input === "string" ? input : input.url, {
            cache: typeof input === "string" ? "default" : input.cache,
          });
          store.set(key(input), response);
        }
      },
    };
  };
  const caches = {
    open: async (name: string) => openCache(name),
    match: async (input: string) => {
      for (const store of stores.values()) {
        const found = store.get(key(input));
        if (found) return found.clone();
      }
      return undefined;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const listeners = new Map<string, Listener>();
  const update = vi.fn(async () => undefined);
  const worker = {
    location: { origin: "https://app.test" },
    registration: { update },
    clients: { claim: async () => undefined },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  };
  const fetchSpy = vi.fn((request: Request | string) =>
    typeof request === "string" ? network(request, {}) : network(request.url, { cache: request.cache }),
  );
  new Function("self", "caches", "fetch", "Request", "URL", serviceWorkerSource(files))(
    worker,
    caches,
    fetchSpy,
    FakeRequest,
    URL,
  );
  const dispatch = async (type: string, event: Record<string, unknown> = {}) => {
    const waits: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    listeners.get(type)!({
      ...event,
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      respondWith: (promise: Promise<Response>) => (response = promise),
    });
    await Promise.all(waits);
    return response;
  };
  const navigate = (path: string) =>
    dispatch("fetch", { request: { method: "GET", mode: "navigate", url: `https://app.test${path}` } });
  return { stores, update, fetchSpy, dispatch, navigate };
}

/** The worker stores only same-origin ("basic") responses; Node's Response reports "default". */
const html = (label: string) => {
  const response = new Response(`<html>${label}</html>`);
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
};

describe("service worker navigation", () => {
  // A hashed entry chunk, which the install fetches as part of the shell.
  const files = ["/assets/index-abcd1234.js"];

  it("serves the cached shell without waiting for the network and checks for a new worker in the background", async () => {
    let calls = 0;
    const worker = startWorker(files, async (url) => {
      calls += 1;
      return html(url);
    });
    await worker.dispatch("install");
    const afterInstall = calls;
    // A network that never answers must not delay startup. The install itself fetched the shell.
    worker.fetchSpy.mockClear();
    worker.fetchSpy.mockImplementation(() => new Promise<Response>(() => undefined));
    const response = await worker.navigate("/");
    // "/index.html" is stored from the "/" response, since some hosts redirect one to the other.
    expect(await response!.text()).toBe("<html>/</html>");
    expect(worker.fetchSpy).not.toHaveBeenCalled();
    expect(calls).toBe(afterInstall);
    expect(worker.update).toHaveBeenCalledTimes(1);
  });

  it("falls back to the network and caches the shell when nothing is cached yet", async () => {
    const worker = startWorker(files, async () => html("network"));
    const response = await worker.navigate("/index.html");
    expect(await response!.text()).toBe("<html>network</html>");
    expect(worker.update).not.toHaveBeenCalled();
    const [store] = [...worker.stores.values()];
    expect(await store!.get("/index.html")!.text()).toBe("<html>network</html>");
  });

  it("leaves other pages, such as the static guide, to the network", async () => {
    const worker = startWorker(files, async () => html("x"));
    expect(await worker.navigate("/guide/")).toBeUndefined();
  });

  it("fetches the unhashed shell past the HTTP cache at install and reuses hashed assets from it", async () => {
    const modes = new Map<string, string | undefined>();
    const worker = startWorker(files, async (url, init) => {
      modes.set(new URL(url, "https://app.test").pathname, init?.cache);
      return html(url);
    });
    await worker.dispatch("install");
    expect(modes.has("/index.html")).toBe(false);
    expect(modes.get("/")).toBe("reload");
    expect(modes.get("/assets/index-abcd1234.js")).toBe("force-cache");
  });
});

describe("service worker runtime caching", () => {
  const files = ["/assets/index-abcd1234.js", "/assets/dialog-wxyz5678.js"];
  const subresource = (worker: ReturnType<typeof startWorker>, path: string) =>
    worker.dispatch("fetch", { request: { method: "GET", mode: "cors", url: `https://app.test${path}` } });

  it("stores a lazy hashed asset on first use and serves it from the cache afterwards", async () => {
    const worker = startWorker(files, async (url) => html(url));
    expect(await (await subresource(worker, "/assets/dialog-wxyz5678.js"))!.text()).toContain("dialog-wxyz5678");
    const [store] = [...worker.stores.values()];
    expect(store!.has("/assets/dialog-wxyz5678.js")).toBe(true);
    worker.fetchSpy.mockClear();
    await subresource(worker, "/assets/dialog-wxyz5678.js");
    expect(worker.fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["an API path", "/api/connection"],
    ["a guide asset", "/guide/style.css"],
    ["a hashed-looking file that is not in the build", "/assets/other-12345678.js"],
    ["a known path with a query string", "/manifest.webmanifest?x=1"],
    ["an asset with a query string", "/assets/dialog-wxyz5678.js?v=2"],
  ])("leaves %s to the network untouched", async (_name, path) => {
    const worker = startWorker(files, async (url) => html(url));
    expect(await subresource(worker, path)).toBeUndefined();
    expect([...worker.stores.values()].every((store) => !store.has(path.split("?")[0]!))).toBe(true);
  });

  it("still caches a known static path", async () => {
    const worker = startWorker(files, async (url) => html(url));
    await subresource(worker, "/openiconic.js");
    expect([...worker.stores.values()][0]!.has("/openiconic.js")).toBe(true);
  });
});
