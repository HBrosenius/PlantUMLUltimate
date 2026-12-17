---
title: "Engine blob: URLs: reusing a URL gives no compile gain; ship Blobs, not strings; worker heap is flat"
author: HBrosenius
date: 2026-12-17
branch: fix-p1-engine-load
cost: { minutes: 62, tokens: 358361 }
id: l-f5a92986
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/renderer-assets.ts
  - apps/web/src/render/renderer-frame.ts
---

## Decided
The assets loader (renderer-assets.ts) now hands the frame Blobs instead of script strings. A Blob crosses postMessage without copying its bytes, and the frame builds its blob: URLs once and reuses them for every worker boot (they live in the frame's configuration). Main-thread JS heap with the engine loaded dropped from 26.8 MB to 12.8 MB after the first render (18 MB vs 32 MB after 1000 renders), GC forced, production build, Chromium.

## Measured (Chromium, production build)
- Reusing one blob: URL for repeated worker boots compiles no faster than a fresh URL: importScripts of the 7 MB engine took 124-155 ms either way over 6 boots each. V8 keeps no code cache for blob: scripts. Confirms the 2026-12-01 same-origin result; the only remaining compile saving would need a same-origin URL, which WebKit refuses here.
- Worker JS heap, GC forced, typing 1000 renders into one document: 12.6 MB after boot, 14.9 MB at 250, 15.3 MB at 1000. It plateaus, so the 500-render recycle is not needed to bound JS heap (it is harmless: idle-only, one 130 ms boot).
- One worker boot for the whole session (typing 1000 edits); first render about 1.0-1.9 s from navigation including download.

## Watch out
performance.memory does not exist in workers; measure worker heap through CDP (Target.sendMessageToTarget Runtime.getHeapUsage after HeapProfiler.collectGarbage), since Playwright's CDPSession cannot address a flat worker session.
