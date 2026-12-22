---
title: "Labelled flowchart links stay in Activity, and every label must be written exactly once"
author: Henrik
date: 2026-12-22
branch: flowchart-labelled-activity
id: l-7d8264d5
scope: repo
status: active
src: agent
touches:
  - apps/web/src/mermaid-import.test.ts
  - docs/improvement-audit-2026-12-19.md
  - packages/diagram-activity/src/parser.test.ts
  - packages/diagram-activity/src/parser.ts
  - packages/mermaid-import/src/flowchart-activity.ts
  - packages/mermaid-import/src/flowchart-testing.ts
  - packages/mermaid-import/src/flowchart-text.ts
  - packages/mermaid-import/src/flowchart.test.ts
  - packages/mermaid-import/src/flowchart.ts
---

## Decided
- Text on ordinary links and on the way out of a repeat loop is now written in Activity, because the editor reads `-> text;` and `repeat while (a) is (b) not (c)`. This replaces the rule in the flowchart learning that sent such charts to Component.
- The converter records each label it writes and gives up on Activity when one is missing or written twice, because several places in `walk` used to drop the last link of a sequence silently.

## Ruled out
- Reading a plain box with several labelled links as a decision: it could just as well mean parallel work, so the chart stays Component.

## Watch out
- PlantUML does not draw an arrow label at the end of a branch when the other branch of the `if` stops. The join rules never produce that; a guard falls back to Component if they ever do.
- `while (c) is (yes)` was read as one condition, because a greedy pattern took `) is (` into it. It is now split like `repeat while`.
- A chart that loops back to its first step has no single starting step and stays Component.

In the code: packages/mermaid-import/src/flowchart-activity.ts and packages/diagram-activity/src/parser.ts.
