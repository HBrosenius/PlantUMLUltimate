---
title: "Deferring App's startup hooks to cut first render (audit L1) gains nothing measurable"
author: HBrosenius
date: 2026-12-17
branch: fix-l1-deferred-first-render
cost: { minutes: 40, tokens: 90000 }
id: l-a26275ae
scope: repo
status: active
src: agent
touches:
  - apps/web/src/App.tsx
---

## Decided
Do not defer or split hooks in App's first render. Measured on the production build (Chromium, warm cache, seeded recovery session, 8 runs): .cm-content visible at about 160 ms after navigation start (DOMContentLoaded about 50 ms), first preview about 1.0 s, one 69 ms long task.

## Tried and ruled out
Instrumenting App's function body with performance.now: the first hydrated render of the hook body is about 5.5 ms and every later render is under 1 ms (useAiRangeActions about 0.1 ms). A CPU profile of load to editor (about 165 ms of main thread) shows the time in React reconcile and commit of the whole tree (about 100 ms: CodeEditor creation about 15 ms, a forced layout in useDiagramNavigation's scroll-extent layout effect about 20 ms) and bundle evaluation, not in App's hooks. Moving project, collaboration, Jira or AI hooks behind a post-paint gate could save at most a few ms, below run-to-run noise, while risking the #open=, #collaboration=, launchQueue and recovery startup paths.

## Watch out
The first-preview time is dominated by the renderer engine boot (edit-to-post about 330-450 ms waiting for the frame, worker-total about 130 ms), not by App. Look there, or at reducing the commit cost of the first tree, before touching App's hooks.
