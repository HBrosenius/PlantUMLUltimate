---
title: "Browser tests must wait for the preview to be current, not just idle, before measuring or dragging"
author: HBrosenius
date: 2026-11-10
branch: perf/roadmap
cost: { minutes: 1, tokens: 13056 }
id: l-bc7908f9
scope: repo
status: active
src: agent
touches:
  - tests/e2e/editor-helpers.ts
  - tests/e2e/editor-wbs.spec.ts
---

## Decided
Before a test measures diagram elements or starts a drag after a source edit, it waits with the shared render helper, which waits for "Preview current" in the status bar, then render status idle, then zoom settle.

## Tried and ruled out
Waiting only for the preview's render status to be "idle". During the render debounce after an edit, the status still reads idle for the previous SVG, so the wait passes before the new SVG is installed. The measured box then goes stale or null when the new SVG replaces the old one, and a drag started on the old SVG is lost.

## Watch out
The adaptive debounce made this window shorter but common on slow CI machines. It shows up as a flaky drag or a null boundingBox right after an inspector edit.

In the code:
- `waitForDiagramRender(page)` in `tests/e2e/editor-helpers.ts`
- Fixed in `tests/e2e/editor-wbs.spec.ts` "creates and visually edits a WBS diagram", before measuring nodes for the drag
