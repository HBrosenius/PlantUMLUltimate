---
title: "Renderer memory over 1500 renders: no wasm growth, recycle raised to 5000"
author: HBrosenius
date: 2026-12-18
branch: p1-renderer-memory
cost: { minutes: 342, tokens: 1564174 }
id: l-02930a7b
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/renderer-frame.ts
---

## Decided
The worker recycle in renderer-frame.ts went from 500 to 5000 renders (still idle-only, 20 s). Measured memory levels off, so the recycle is only a safety net.

## Measured (Chromium, production build via vite preview, 1500 unique renders of class/use case/component/state/activity/sequence/Gantt/mind map, sampled every 100)
- Graphviz is the only wasm. viz-global makes a fresh WebAssembly instance with a 16.25 MB memory for every Graphviz layout and drops it. No WebAssembly.Memory was alive at any sample (Runtime.queryObjects on WebAssembly.Memory.prototype in the worker, after forced GC), so wasm cannot grow across renders.
- Worker JS heap (forced GC): 26.8 MB at 100 renders, 27.9 at 500, 28.7 at 1000, 29.5 at 1500 (about 0.2 MB per 100). Page heap 15.6 to 22.4 MB, flat from 1000.
- Renderer process RSS (ps, no forced GC): 330-400 MB over the run, no trend. RSS moves by tens of MB between runs on this machine (a 3000-render run sat at 680-790 MB flat), so decide from heap and wasm numbers, not RSS.
- With a 20 s idle after renders 500 and 1000 (recycle fires): the new worker starts at 5.9 MB heap and is back at 27 MB within 100 renders; renderer RSS was higher after recycles (560-630 MB) than without. Recycling bought nothing.

## Method
benchmarks/renderer-memory.mjs (npm run bench:memory; env RENDERS, SAMPLE_EVERY, IDLE_AT). It seeds a class document (so renders request Graphviz), fills the editor with a unique source per render and waits for the frame's result message. Chromium is launched with a remote debugging port and the script talks flat-session CDP over a raw WebSocket: Playwright's CDPSession cannot address a worker. Per sample: ps RSS of the browser's process tree, then HeapProfiler.collectGarbage, Runtime.getHeapUsage for page and worker, and wasm memories via queryObjects. A hook on WebAssembly.instantiate records how many instances and how big.

## Watch out
Use a class (Graphviz) document: with a Gantt document the frame never loads Graphviz and Graphviz sources fail with a $jsException. Chromium on the dev machine can be killed by other agents' cleanup; one 3000-render run hung at render 1250.
