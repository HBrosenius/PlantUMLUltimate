---
title: Hovering a bar right after fillSource hits the retained old SVG, and Firefox never re-fires the hover
author: Henrik
date: 2026-12-03
branch: worktree-agent-a96f44af3c75b6ee7
cost: { minutes: 60, tokens: 150000 }
id: l-7c1d52a9
scope: repo
status: active
src: agent
touches:
  - tests/e2e/gantt-conflict-fixes.spec.ts
  - apps/web/src/DiagramPreview.tsx
---

The preview keeps the previous SVG on screen while the next render is debounced and running. The default Gantt template already has Frontend and Backend tasks, so a test that does fillSource and then hovers `[data-task-id="frontend"] .bar` finds a visible bar straight away: the OLD one. The hover opens the task card, then the render starts, the viewport gets `stale-preview` (pointer-events none), the old element goes away, pointerout schedules the 180 ms card close, and the new SVG arrives under a stationary pointer. Firefox does not re-dispatch pointerover for it, so the card never comes back and `getByLabel('Task details for Frontend')` times out. About 40 percent of runs on Firefox with 5 workers in gantt-conflict-fixes.spec.ts.

Fix in the test, not the app: use setSource (it waits for "Preview current", idle render status and the zoom to settle) before hovering any diagram element whose id also exists in the default template. fillSource alone is only safe when the next step waits on something the new render produces. The app behaviour (no pointerover after a replaced SVG under a still pointer) is the browser's, and real users move the mouse.
