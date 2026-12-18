// Opt-in: total renderer memory (page and worker JS heap, wasm linear memory, process RSS) over a
// long run of renders in Chromium. Run against a production build:
//   npm run build && RENDERS=1500 IDLE_AT=500,1000 node benchmarks/renderer-memory.mjs
// RENDERS: renders to run (default 1500). SAMPLE_EVERY: renders between samples (default 100).
// IDLE_AT: comma list of render counts after which to idle 22 s, which lets the frame's idle recycle
// (500 renders + 20 s idle) fire; leave it empty for a continuous run in which no recycle can happen.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const port = 4177;
const cdpPort = 9337;
const origin = `http://127.0.0.1:${port}`;
const renders = Number(process.env.RENDERS ?? 1500);
const every = Number(process.env.SAMPLE_EVERY ?? 100);
const idleAt = new Set((process.env.IDLE_AT ?? "").split(",").filter(Boolean).map(Number));
const server = spawn(
  process.execPath,
  [
    join(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ],
  { cwd: fileURLToPath(new URL("../apps/web", import.meta.url)), stdio: "ignore" },
);

// The document is a class diagram so its renders request the Graphviz layout and the worker loads
// Graphviz; the sources vary in kind, as one worker serves every tab. A mix that exercises the Graphviz layout (class, use case, component, state) and the native
// layouts (sequence, gantt, activity, mind map). Every source is unique so the cache never answers.
const mix = [
  (i) =>
    `@startuml\nclass A${i} {\n+f${i}()\n}\nclass B${i}\nclass C${i}\nA${i} --> B${i}\nB${i} --> C${i}\nC${i} --> A${i}\nA${i} *-- C${i}\n@enduml`,
  (i) => `@startuml\nAlice -> Bob: hello ${i}\nBob --> Alice: back ${i}\nAlice -> Carol: more ${i}\n@enduml`,
  (i) =>
    `@startuml\nactor U${i}\nusecase "Do ${i}" as D\nusecase "Then ${i}" as T\nU${i} --> D\nD ..> T : include\n@enduml`,
  (i) =>
    `@startgantt\nProject starts 2026-09-01\n[Task ${i}] lasts ${(i % 9) + 1} days\n[Next ${i}] starts at [Task ${i}]'s end and lasts 3 days\n@endgantt`,
  (i) =>
    `@startuml\n[Web ${i}] --> [API ${i}]\n[API ${i}] --> [DB ${i}]\ncomponent X${i}\nX${i} ..> [API ${i}]\n@enduml`,
  (i) => `@startuml\nstart\n:step ${i};\nif (ok ${i}?) then (yes)\n:done;\nelse (no)\n:retry;\nendif\nstop\n@enduml`,
  (i) => `@startuml\n[*] --> S${i}\nS${i} --> T${i} : go\nT${i} --> [*]\n@enduml`,
  (i) => `@startmindmap\n* root ${i}\n** a\n** b\n*** c ${i}\n@endmindmap`,
];

const rssMb = (browserPid) => {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,command="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], rss: +m[3], command: m[4] }));
  const tree = new Set([browserPid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows)
      if (!tree.has(row.pid) && tree.has(row.ppid)) {
        tree.add(row.pid);
        grew = true;
      }
  }
  const mine = rows.filter((row) => tree.has(row.pid));
  const mb = (list) => Math.round(list.reduce((sum, row) => sum + row.rss, 0) / 1024);
  const renderers = mine.filter((row) => /--type=renderer/.test(row.command));
  return {
    totalRssMb: mb(mine),
    rendererRssMb: mb(renderers),
    rendererProcs: renderers.map((row) => Math.round(row.rss / 1024)),
  };
};

// One flat-session CDP connection to the browser, to reach the worker (Playwright cannot).
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const messageId = ++id;
      waiting.set(messageId, (message) =>
        message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result),
      );
      socket.send(JSON.stringify({ id: messageId, method, params, sessionId }));
    });
  return { send, close: () => socket.close() };
}

async function workerMemory(cdp, retries = 5) {
  const { targetInfos } = await cdp.send("Target.getTargets");
  const worker = targetInfos.find((info) => info.type === "worker" && info.url.startsWith("blob:"));
  if (!worker) {
    if (retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return workerMemory(cdp, retries - 1);
    }
    return { worker: "none", types: targetInfos.map((info) => `${info.type}:${info.url.slice(0, 12)}`) };
  }
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
  try {
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("HeapProfiler.enable", {}, sessionId).catch(() => {});
    await cdp.send("HeapProfiler.collectGarbage", {}, sessionId).catch(() => {});
    const heap = await cdp.send("Runtime.getHeapUsage", {}, sessionId);
    const proto = await cdp.send("Runtime.evaluate", { expression: "WebAssembly.Memory.prototype" }, sessionId);
    const objects = await cdp.send("Runtime.queryObjects", { prototypeObjectId: proto.result.objectId }, sessionId);
    const sizes = await cdp.send(
      "Runtime.callFunctionOn",
      {
        objectId: objects.objects.objectId,
        functionDeclaration: "function(){return this.map((m)=>m.buffer.byteLength)}",
        returnByValue: true,
      },
      sessionId,
    );
    const count = async (name) => {
      const prototype = await cdp.send("Runtime.evaluate", { expression: `WebAssembly.${name}.prototype` }, sessionId);
      const found = await cdp.send("Runtime.queryObjects", { prototypeObjectId: prototype.result.objectId }, sessionId);
      const length = await cdp.send(
        "Runtime.callFunctionOn",
        {
          objectId: found.objects.objectId,
          functionDeclaration: "function(){return this.length}",
          returnByValue: true,
        },
        sessionId,
      );
      return length.result.value;
    };
    // Graphviz makes a fresh wasm instance per layout, so also record each instance's memory size
    // (the hook is installed at the first sample, after boot) and whether any instance survives GC.
    await cdp.send(
      "Runtime.evaluate",
      {
        expression: `(()=>{if(globalThis.__wasm)return;const w=globalThis.__wasm={instances:0,maxBytes:0,totalBytes:0};const o=WebAssembly.instantiate;WebAssembly.instantiate=function(...a){return o.apply(this,a).then((r)=>{const i=r.instance||r;w.instances++;const m=Object.values(i.exports).find((v)=>v instanceof WebAssembly.Memory);if(m){const n=m.buffer.byteLength;w.maxBytes=Math.max(w.maxBytes,n);w.totalBytes+=n}return r})}})()`,
      },
      sessionId,
    );
    const hookInfo = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify(globalThis.__wasm)", returnByValue: true },
      sessionId,
    );
    const wasmInstances = await count("Instance");
    const wasmModules = await count("Module");
    return {
      wasmCreated: JSON.parse(hookInfo.result.value),
      wasmInstances,
      wasmModules,
      worker: worker.targetId.slice(0, 6),
      workerHeapMb: +(heap.usedSize / 1048576).toFixed(1),
      wasmMb: +(sizes.result.value.reduce((sum, size) => sum + size, 0) / 1048576).toFixed(1),
      wasmMemories: sizes.result.value.length,
    };
  } finally {
    await cdp.send("Target.detachFromTarget", { sessionId }).catch(() => {});
  }
}

let browser;
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview server exited; build first and check port ${port}.`);
    try {
      if ((await fetch(origin)).ok) break;
    } catch {
      /* Starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ args: [`--remote-debugging-port=${cdpPort}`] });
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  const cdp = await connect(version.webSocketDebuggerUrl);
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const browserPid = processInfo.find((info) => info.type === "browser").id;
  const page = await browser.newPage();
  const pageCdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    globalThis.renderCount = 0;
    globalThis.addEventListener("message", (event) => {
      const frame = globalThis.document.querySelector('iframe[title="Local PlantUML renderer"]');
      if (event.source === frame?.contentWindow && event.data?.type === "result") {
        globalThis.renderCount += 1;
        if (event.data.error) (globalThis.renderErrors ??= []).push(String(event.data.error).slice(0, 120));
      }
    });
  });
  const session = {
    version: 8,
    onboarded: true,
    activeDocumentId: "mem-0",
    viewMode: "split",
    splitPercent: 50,
    theme: "light",
    advancedMode: true,
    defaultDiagramTheme: "",
    documents: [
      {
        id: "mem-0",
        historyId: "bench-mem",
        diagramKind: "class",
        fileName: "Memory.pumlu",
        source: mix[0](0),
        dirty: true,
        zoom: 1,
        zoomInitialized: true,
        cursor: { line: 1, column: 1 },
      },
    ],
  };
  await page.addInitScript(({ key, session }) => globalThis.localStorage.setItem(key, JSON.stringify(session)), {
    key: "plantuml-studio.workspace.recovery.v6",
    session,
  });
  await page.goto(origin);
  await page.locator(".diagram svg").waitFor({ timeout: 60000 });
  const editor = page.locator(".cm-content");
  const sample = async (done, extra = {}) => {
    const rss = rssMb(browserPid);
    await pageCdp.send("HeapProfiler.collectGarbage").catch(() => {});
    const pageHeap = await pageCdp.send("Runtime.getHeapUsage");
    const row = {
      renders: done,
      ...(await workerMemory(cdp)),
      pageHeapMb: +(pageHeap.usedSize / 1048576).toFixed(1),
      ...rss,
      ...extra,
    };
    row.errors = await page.evaluate(() => (globalThis.renderErrors ?? []).length);
    if (row.errors) row.lastError = await page.evaluate(() => globalThis.renderErrors.at(-1));
    console.log(JSON.stringify(row));
  };
  const started = Date.now();
  await sample(0);
  const base = await page.evaluate(() => globalThis.renderCount);
  for (let done = 1; done <= renders; done++) {
    const source = mix[done % mix.length](done);
    await editor.fill(source);
    await page.waitForFunction((n) => globalThis.renderCount >= n, base + done, { timeout: 60000 });
    if (done % every === 0) await sample(done);
    if (idleAt.has(done)) {
      await page.waitForTimeout(22000);
      await sample(done, { afterIdle: true });
    }
  }
  console.log(JSON.stringify({ done: true, seconds: Math.round((Date.now() - started) / 1000) }));
  cdp.close();
} finally {
  await browser?.close();
  server.kill();
}
