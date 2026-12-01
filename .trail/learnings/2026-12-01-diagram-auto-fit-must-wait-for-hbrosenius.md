---
title: Diagram auto-fit must wait for zoom animations to finish before measuring
author: HBrosenius
date: 2026-12-01
branch: ux/u2-initial-fit
cost: { minutes: 14, tokens: 67917 }
id: l-f092d4e4
scope: repo
status: active
src: agent
touches:
  - apps/web/src/initial-diagram-zoom.test.ts
  - apps/web/src/initial-diagram-zoom.ts
  - apps/web/src/useDiagramNavigation.test.tsx
  - apps/web/src/useDiagramNavigation.ts
  - tests/e2e/initial-fit.spec.ts
  - apps/web/src/ActivityDiagramPreview.tsx
  - apps/web/src/App.tsx
  - apps/web/src/C4DiagramPreview.tsx
  - apps/web/src/ClassDiagramPreview.tsx
  - apps/web/src/DiagramPreview.tsx
---

## Decided
New diagrams open at Fit's zoom but no higher than 200 %; the Fit button itself is not capped. Both the initial fit and the resize refit poll each frame while a zoom transition runs (up to ~60 frames) and only then measure.

## Tried and ruled out
Waiting for a pane resize to wake the fit after a mid-transition measurement. After a reload the restored zoom animates, nothing resizes, and the fit never ran: the diagram stuck at 96 % while Fit gave 128 % at 300 px.

## Watch out
A fit measured mid-transition divides the animated size by the target zoom and gets the wrong natural size. Exact-equality refit assertions in e2e are flaky by a few percent, because a scrollbar appearing or not shifts the pane width; compare with a tolerance.

In the code: apps/web/src/initial-diagram-zoom.ts (INITIAL_FIT_MAX_ZOOM), apps/web/src/useDiagramNavigation.ts (MAX_TRANSITION_FRAMES, initial fit and refit), tests/e2e/initial-fit.spec.ts (NARROW 300x812 so Fit stays under the cap).
