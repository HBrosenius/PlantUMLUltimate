---
title: "Flaky e2e: fix picker shortcut, CSS zoom in Firefox, Activity drag fit"
author: Henrik
date: 2026-12-08
branch: flaky-webkit-firefox-1208
cost: { minutes: 338, tokens: 1295696 }
id: l-6453652d
scope: repo
status: active
src: agent
touches:
  - AGENTS.md
  - apps/web/src/diagram-bulk-c4.ts
  - apps/web/src/diagram-bulk-operations.ts
  - apps/web/src/diagram-bulk-shared.ts
  - apps/web/src/diagram-bulk-state.ts
  - docs/next-steps-2026-12-08.md
  - packages/diagram-c4/src/operations-plumbing.ts
  - packages/diagram-c4/src/operations.ts
  - playwright.config.ts
  - scripts/run-e2e-agent.mjs
---

## Decided
Ctrl/Cmd+. only opens source fixes once the editor has fixes for the exact current source: CodeEditor refreshes quick fixes in a transition after a keystroke and renders the picker only when it has them, so the shortcut sent straight after fillSource was ignored (and a following Enter typed a newline). The specs now call openSourceFixes (tests/e2e/editor-helpers.ts), which waits for details.source-fixes first. ui-cleanup 'doubled UI scale' used app.style.zoom = 2, which made Firefox lose its compositor framebuffer under load (press and click hung, or the inspector field kept no value); it now uses a 640x500 viewport, the same CSS-pixel width. The Activity reorder drag uses setSourceAndFit like the Gantt drags.

## Tried and ruled out
Waiting for the first render and fit before applying CSS zoom did not stop the Firefox hang (3 of 24 still failed). Remaining first-attempt failures not fixed: 75 s timeouts on 'waiting for element to be visible, enabled and stable' (help-search, command-coverage, saved-scenarios, project-wbs-links on WebKit and Chromium) - the click never sees a stable element; not reproduced locally at 2 workers.

## Watch out
Local runs with 4+ workers while other agents also run tests give 30 s timeouts that are load, not regressions; use PW_WORKERS=2 to judge a repeat run.
