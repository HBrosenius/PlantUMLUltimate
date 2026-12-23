---
title: Board cards are found in the drawing by order and only when certain; double-click and quick moves outlive a redraw
author: Henrik
date: 2026-12-23
branch: kanban-tools
id: l-a7f59d20
scope: repo
status: active
replaces: l-c94845fc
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
Items on a board are matched to the engine's boxes in drawing order, and left unmatched when two readings are possible, so a press never picks the wrong card. Title and legend boxes are excluded by being outside the span of the connecting lines. The alignment table has a size cap, so a huge board can't freeze the tab. Double-click rename remembers the first press and catches the second one anywhere on the page, because the first opens the side panel and moves the picture. Move keys pressed while the picture is redrawn step from the item's new id.

## Tried and ruled out
Matching by text alone or by best-effort alignment: repeated texts make it ambiguous. A plain dblclick handler: the second click lands on something else.

## Watch out
An open side panel takes Escape in the window capture phase before a preview's own listener; a drag must be listed in the panel's drag-in-progress selector. The guard for a stale preview blocks keys, so anything that must work during a redraw has to come before it. Running two browsers at once with several workers each made Firefox time out on this computer.

In the code: apps/web/src/features/kanban/board-svg.ts (MAX_ALIGN_CELLS), KanbanDiagramPreview.tsx (onSecondPress), apps/web/src/InspectorPanel.tsx (DRAG_IN_PROGRESS).
