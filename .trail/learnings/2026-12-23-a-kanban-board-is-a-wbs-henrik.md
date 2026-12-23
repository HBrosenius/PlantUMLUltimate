---
title: "A Kanban board is a WBS with a mark, and its look is added only when drawn"
author: Henrik
date: 2026-12-23
branch: kanban
id: l-69c5716f
scope: repo
status: superseded
src: agent
touches:
  - README.md
  - apps/web/package.json
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/NewDocumentDialog.tsx
  - apps/web/src/PlantUmlPreview.tsx
  - apps/web/src/__snapshots__/kind-analysis-golden.test.tsx.snap
  - apps/web/src/__snapshots__/kind-text-golden.test.ts.snap
  - apps/web/src/__snapshots__/kind-wiring-golden.test.tsx.snap
  - apps/web/src/__snapshots__/review-groups-corpus.test.ts.snap
  - apps/web/src/app/WorkspaceDiagramPane.tsx
---

## Decided
A Kanban board is an ordinary PlantUML WBS whose first node ends with `<<kanban>>`. PlantUML has no board diagram, so this keeps every file valid in other tools. The board look is added when the diagram is drawn and is never saved in the person's file.

The look goes after the last theme line above the first node. A theme that comes later overrides it, and with 14 of the bundled themes some text was then hard to read.

## Tried and ruled out
- A board start line of its own (`@startkanban`): the engine refuses it, so other tools could not open the file.
- Putting the look at the end of the file: the engine ignores it there.
- Putting it right after the start line: a theme overrides it.
- Finding the place with a simple line search: a theme line inside a comment put the look inside the comment. The same scanner that recognises a board now finds the first node.

## Watch out
- The mark counts only on the first node. In a comment, a style block, a card or a later node it means nothing.
- Adding or removing the mark changes the open tab's kind, except for a WBS that a Gantt is linked to.
- App copies from before this kind refuse a project file that contains a board. A plain board file still opens there, as a WBS.
- The tree parser is shared by WBS, Mindmap and Kanban. Its label patterns took quadratic time on long text full of `<<`; keep new ones bounded.

In the code: `firstWbsNode` and `isKanbanSource` in packages/review-core/src/diagram-kind.ts, `board()` in apps/web/src/render/plantuml-source.ts, apps/web/src/render/kanban-style.ts, packages/diagram-kanban, packages/diagram-tree/src/parse-tree.ts, docs/kanban-diagram-plan.md.
