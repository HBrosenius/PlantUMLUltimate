---
title: "Arrow keys move the focus in a diagram by position on screen, never the selection"
author: Henrik
date: 2026-12-22
branch: arrow-keys
id: l-32adf827
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/diagram-arrow-keys.ts
  - apps/web/src/app/SkipLinks.tsx
  - tests/e2e/diagram-arrow-keys.spec.ts
---

## Decided
A rendered diagram is one Tab stop, and the arrow keys, Home and End move the focus between its elements by where they are drawn. Moving does not select, because selecting opens an inspector and moves the focus away. Mindmap shares the single stop but keeps its own arrows, which follow the tree. Gantt keeps its own keys.

The Tab stop is managed by watching the DOM, not by React, because the previews draw and annotate their SVG in their own effects.

Positions are measured only when a key is pressed, since measuring on each render costs a layout.

## Tried and ruled out
Letting an arrow key with nowhere to go fall through to the browser: in WebKit it moves the code editor's caret, and the focus goes with it. The key is always consumed, also in Mindmap.

## Watch out
A single CSS selector list cannot say "the Tab stop, else the preview": it returns whichever comes first in the page, which is the preview around the diagram.

In the code: `apps/web/src/render/diagram-arrow-keys.ts`, loaded by `useDiagramNavigation.ts`; `apps/web/src/app/SkipLinks.tsx`; `tests/e2e/diagram-arrow-keys.spec.ts`.
