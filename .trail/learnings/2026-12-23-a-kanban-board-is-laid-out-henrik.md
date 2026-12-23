---
title: "A Kanban board is laid out by moving the engine's drawing into lanes, and left alone when unsure"
author: Henrik
date: 2026-12-23
branch: kanban-layout
id: l-9982b571
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/features/kanban/KanbanPanels.tsx
  - apps/web/src/features/kanban/board-drop.ts
  - apps/web/src/features/kanban/board-targets.ts
  - apps/web/src/headless/session.ts
  - apps/web/src/render/kanban-style.ts
  - apps/web/src/render/use-renderer.ts
  - docs/kanban-board-in-app.png
  - docs/kanban-diagram-plan.md
---

## Decided
The engine draws all text, links, colours and the person's own style; the app then moves the finished pieces into equal lanes. Preview, exports, thumbnails and reports share this one step, so they get the same picture. If any piece can't be given to one card with certainty, the engine's tree picture is shown unchanged. Every piece carries its item's id, so selecting and dragging no longer guess from the text.

## Tried and ruled out
Only styling the tree: the engine always indents cards half a column under their heading. Drawing the board ourselves would lose rich text, links and the person's style. Wrapping pieces in transforms: hit areas, dark colours and exports read plain coordinates.

## Watch out
The engine's raw picture is not well-formed XML, so it must be sanitised before the layout reads it, and sanitised again afterwards. Other tools still draw a tree, also after Copy with board look. A very long word widens every lane.

In the code: apps/web/src/render/kanban-picture.ts (the shared step), apps/web/src/features/kanban/board-layout.ts and board-shapes.ts, board-targets.ts (segmentsOf). Engine pictures for tests: scripts/render-kanban-fixtures.mjs writes tests/fixtures/kanban-svg.
