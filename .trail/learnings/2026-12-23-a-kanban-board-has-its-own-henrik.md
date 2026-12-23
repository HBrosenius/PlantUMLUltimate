---
title: "A Kanban board has its own start line, and the engine gets it as a WBS"
author: Henrik
date: 2026-12-23
branch: claude/project-thread-n23t15
id: l-7d2e4b91
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/board-look.ts
  - apps/web/src/render/plantuml-source.ts
  - apps/web/src/wbs-language.ts
  - packages/diagram-wbs/src/dialect.ts
  - packages/review-core/src/diagram-kind.ts
  - packages/diagram-kanban/fixtures/README.md
---

## Decided
A board is written between `@startkanban` and `@endkanban` (owner's decision, so boards and WBS can be told apart). The lines between are WBS lines. It replaces "A Kanban board is a WBS with a mark".

The engine does not know `@startkanban`: the renderer hands it `@startwbs` with the board look, one line for one line, so error line numbers hold. A board with no title is a plain `*` line; only the engine's text and "Copy with board look" give it `<<kanban>>`, because the engine needs something after the marker.

An old `@startwbs` board with `<<kanban>>` is an ordinary WBS. It is never converted unasked; the problem list offers it.

## Tried and ruled out
- Supporting both forms as boards: the owner chose a clean switch.
- Converting old files on open: a person's file would change unasked.

## Watch out
- Anything that sends source outside this app (the external renderer link) must send `boardAsWbs(source)`.
- `parseWbs` reads both forms and picks the dialect from the start line. A board with no start line needs `parseWbs(source, "kanban")`, or its problems talk about `@startwbs`.
- A stored kind `kanban` over an `@startwbs` source is moved to `wbs` (`reclassifyStoredKind`). Personal starters need it too: one failing entry rejects the whole library.
- A WBS that a Gantt is linked to keeps its kind whatever its start line says.
