---
title: Board cards are found in the drawing by order and only when certain; Escape and double-click have traps
author: Henrik
date: 2026-12-23
branch: kanban-tools
id: l-c94845fc
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/FileMenu.tsx
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/InspectorPanel.tsx
  - apps/web/src/__snapshots__/kind-wiring-golden.test.tsx.snap
  - apps/web/src/app/DiagramDialogs.tsx
  - apps/web/src/app/RibbonChrome.tsx
  - apps/web/src/app/WorkspaceDiagramPane.tsx
  - apps/web/src/app/lazy-diagram-dialogs.test.tsx
  - apps/web/src/app/lazy-diagram-dialogs.tsx
---

## Decided
Items on a board are matched to the engine's boxes in drawing order, and left unmatched when two readings are possible, so a press never picks the wrong card. Title, legend and footer boxes are excluded by being outside the span of the connecting lines. No double-click rename: the first click opens the side panel, which moves the picture under the second click.

## Tried and ruled out
Matching by text alone, or by best-effort alignment: repeated texts (also in a legend) make it ambiguous.

## Watch out
An open side panel takes Escape in the window capture phase before a preview's own listener; a drag must be listed in the panel's drag-in-progress selector. Running two browsers at once with several workers each made Firefox time out on this computer.

In the code: apps/web/src/features/kanban/board-svg.ts, apps/web/src/InspectorPanel.tsx (DRAG_IN_PROGRESS).
