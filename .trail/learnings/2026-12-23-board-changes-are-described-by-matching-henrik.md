---
title: "Board changes are described by matching cards on content, and a guess is always called probable"
author: Henrik
date: 2026-12-23
branch: kanban-words
id: l-6e23331b
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/VersionHistoryDialog.tsx
  - apps/web/src/__snapshots__/review-groups-corpus.test.ts.snap
  - apps/web/src/features/kanban/find-board-item.test.ts
  - apps/web/src/features/kanban/find-board-item.ts
  - apps/web/src/styles/06-scenarios-and-versions.css
  - apps/web/src/tree-preview/find-text-run.test.ts
  - apps/web/src/tree-preview/find-text-run.ts
  - docs/kanban-diagram-plan.md
  - package-lock.json
---

## Decided
Card and column ids follow their position, so the review matches them by content: same text first, then similar text, then the only one left in the same place. The last two are guesses and marked probable. When two readings are possible, it says removed and added. A moved card is one change to tick. In the picture, a changed item is found by the id the board layout writes on it, never by its words.

## Tried and ruled out
Finding changed items by their words: the layout replaces "(max 3)" with a count, a count can equal a card's text, and two cards can have the same text. Sharing the attribute names through a common module: it became a file of its own that every start had to load.

## Watch out
When an unrelated change lies between the two places of a move, the move is shown in parts and can't be ticked or highlighted. Module-level Set or Map constants in the review code pull it into the start-up code.

In the code: packages/review-core/src/kanban-review.ts, kanban-match.ts, hunk-reviewers.ts (joinSplitChanges), apps/web/src/features/kanban/find-board-item.ts.
