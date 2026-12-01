---
title: Panels that open on a click and handle keys themselves must not be lazy-loaded
author: HBrosenius
date: 2026-12-01
branch: perf/l2-trim-eager-graph
cost: { minutes: 18, tokens: 45937 }
id: l-b36f5619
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
  - apps/web/src/InspectorPanel.tsx
---

## Decided
The task inspector stays in the main chunk. Only panels gated by something slower (a forecast, an open project, a dialog flag) are lazy.

## Tried and ruled out
Lazy-loading the task inspector to trim the first load. On the first selection in a session its chunk is still loading when the user presses Escape, and the inspector is what closes on Escape, so the task stays selected. It only gained ~3 KiB gz.

## Watch out
Before making any inspector or panel lazy, check whether it owns keyboard handling (Escape, arrows, Delete) or appears right after a click. If it does, keep it eager. The Jira-linked task e2e caught this on chromium and firefox, not webkit.

In the code: apps/web/src/app/lazy-panels.tsx (comment explains), apps/web/src/InspectorPanel.tsx (Escape handling), tests/e2e/jira.spec.ts "a Jira-linked task selects on any click…".
