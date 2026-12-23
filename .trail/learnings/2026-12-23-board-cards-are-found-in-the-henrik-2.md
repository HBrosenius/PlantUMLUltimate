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
Browser tests wait for the first fit right after creating the diagram tab, and only then set their own source. A board double-click counts its half second from when the first press's result is on screen, using the times of the presses, not a timer.

## Tried and ruled out
Matching by text alone or by best-effort alignment: repeated texts make it ambiguous. A plain dblclick handler: the second click lands on something else.
Waiting for the fit after setting the source: the mark that says the fit has landed can be removed by the source change and never come back, so the wait times out. A timer for the double-click: on a slow computer it runs out while the selection is still being drawn, the second press becomes a single click on the moved picture and clears the selection.

## Watch out
An open side panel takes Escape in the window capture phase before a preview's own listener; a drag must be listed in the panel's drag-in-progress selector. The guard for a stale preview blocks keys, so anything that must work during a redraw has to come before it. Running two browsers at once with several workers each made Firefox time out on this computer.

In the code: apps/web/src/features/kanban/board-svg.ts (MAX_ALIGN_CELLS), KanbanDiagramPreview.tsx (onSecondPress), apps/web/src/InspectorPanel.tsx (DRAG_IN_PROGRESS).
A request from a menu or the picture to a lazily loaded side panel is lost unless it is held until the panel takes it.

In the code: tests/e2e/editor-kanban-tools.spec.ts (waitForInitialFit in beforeEach), apps/web/src/features/kanban/KanbanDiagramPreview.tsx (onSecondPress), kanban-bridge.ts (takeKanbanRequest).
