---
title: "A moved card is one choice to tick, and changes that depend on each other are tied together"
author: Henrik
date: 2026-12-23
branch: ai-boards-pr
id: l-08e65feb
scope: repo
status: active
src: agent
touches:
  - apps/web/src/VersionHistoryDialog.tsx
  - apps/web/src/__snapshots__/review-groups-corpus.test.ts.snap
  - apps/web/src/features/ai-edits/added-links.test.ts
  - apps/web/src/features/ai-edits/added-links.ts
  - apps/web/src/features/ai-edits/proposal-checks.kanban.test.ts
  - apps/web/src/features/ai-edits/proposal-checks.ts
  - apps/web/src/wbs-language.ts
  - docs/kanban-diagram-plan.md
  - packages/diagram-kanban/fixtures/cases/end-line-in-long-text.json
  - packages/diagram-kanban/src/operations.ts
---

## Decided
A move on a board is one change with two places in the source, so it can be ticked alone while a change between the two places keeps its own tick. Changes are tied into one choice when some combination of ticks would put a card, sub-item or text line under the wrong item. An unclosed text on a board is an error on the line that opens it, and the change review and the editing operations treat such a board as unreadable.

## Tried and ruled out
Joining everything between the two places into the move: it swallowed unrelated changes, so the parts were left unticked instead. Always sorting the regions before applying them: it broke Gantt, where several changes can start on the same line, so they are sorted only when a ticked change has more than one place.

## Watch out
Anything that reads the lines of a change must read all its places, or an added link in the second place goes unflagged. With many moves on one board, most end up tied into a few choices. A WBS reports an unclosed text differently, as a missing end line. The main bundle has only 86 bytes left.

In the code: `packages/review-core/src/kanban-depends.ts` (`tieDependencies`), `packages/review-core/src/kind-review.ts` (`hunksOf`), `packages/review-core/src/semantic-review.ts` (`applyReviewGroups`), `packages/diagram-tree/src/parse-tree.ts` (`unclosed-text`), `scripts/check-bundle-size.mjs`.
