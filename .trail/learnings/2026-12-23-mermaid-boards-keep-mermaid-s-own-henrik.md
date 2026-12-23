---
title: "Mermaid boards keep Mermaid's own hierarchy, and write person, ticket and priority as lines on the card"
author: Henrik
date: 2026-12-23
branch: kanban-ai
id: l-f2f7a84a
scope: repo
status: active
src: agent
touches:
  - packages/mermaid-import/src/kanban.ts
  - packages/mermaid-import/src/mindmap.ts
  - packages/mermaid-import/src/mermaid-converter.ts
---

## Decided
The first item's indentation decides what is a column; everything deeper is a card, as Mermaid itself does, so no sub-items are made. The person, the ticket and the priority become further lines of the card. High and Very High also get the High label, and Very High and the lower priorities are written out so they are not lost. Tickets become links only for http and https addresses.

## Tried and ruled out
Mapping deeper indentation to sub-items: Mermaid shows those as cards of their own. Inventing a title when the board has none: the other importers don't either.

## Watch out
Imported text must not turn into a label, a limit, an alias or a preprocessor line, so such marks are written as character codes. The engine decodes a literal code twice, so a zero-width space is put into one that was typed as text. The Mindmap import probably has the same double decoding; it was not checked.

In the code: `packages/mermaid-import/src/kanban.ts` (`convertKanban`), `packages/mermaid-import/src/mindmap.ts` (`writeLines`), `packages/mermaid-import/src/mermaid-converter.ts`.
