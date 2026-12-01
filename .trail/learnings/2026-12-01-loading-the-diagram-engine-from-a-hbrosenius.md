---
title: "Loading the diagram engine from a normal same-origin URL instead of blob: was tried and does not work"
author: HBrosenius
date: 2026-12-01
branch: perf/l2-trim-eager-graph
cost: { minutes: 17, tokens: 36787 }
id: l-50759d8c
scope: repo
status: active
src: agent
touches:
  - apps/web/src/app/lazy-panels.tsx
  - apps/web/src/features/gantt/GanttInspectors.tsx
  - scripts/check-bundle-size.mjs
  - apps/web/src/DiagramPreview.tsx
  - apps/web/src/app/DiagramDialogs.tsx
  - apps/web/src/app/DocumentDialogs.tsx
  - apps/web/src/app/lazy-diagram-dialogs.tsx
  - apps/web/src/projects/use-single-file-project.ts
  - package.json
  - apps/web/src/render/renderer-frame.ts
---

## Decided
Keep loading the engine into the sandboxed renderer frame's worker through blob: URLs.

## Tried and ruled out
Loading the engine, Graphviz and worker scripts by their hashed same-origin URLs so browsers could cache compiled code (audit item P1), tested on 2026-12-01 with a harness that mirrors the real frame, CSP and worker:
- WebKit refuses the load. The opaque-origin srcdoc frame doesn't match the inherited 'self', and the page CSP can't name the real origin at build time.
- Chromium and Firefox showed no compile-cache gain: about 125-145 ms per boot either way.
- Chromium re-downloaded the 7 MB engine on every worker boot, because the sandboxed frame can't use the HTTP cache.
- A worker can't be built from an https URL in an opaque-origin frame anyway.

## Watch out
To cut boot cost, reduce worker restarts (cancel, document switch) rather than changing how the engine is loaded. The 20-render recycle cap (audit R5) is already gone: the worker is now recycled after 500 renders and only while idle.

In the code: apps/web/src/render/renderer-frame.ts, apps/web/src/render/canonical.worker.ts (importScripts), apps/web/src/render/renderer-assets.ts.
