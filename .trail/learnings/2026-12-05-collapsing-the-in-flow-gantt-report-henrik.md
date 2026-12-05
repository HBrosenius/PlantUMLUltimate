---
title: Collapsing the in-flow Critical path report resizes the diagram, so tests must not hover right after it
author: Henrik
date: 2026-12-05
branch: worktree-agent-a16b616ae5f862f88
cost: { minutes: 30, tokens: 60000 }
id: l-3e8a91c4
scope: repo
status: active
src: agent
touches:
  - tests/e2e/gantt-conflict-fixes.spec.ts
---

Since the Critical path report became an in-flow flex child below the diagram (PR #220) it can no longer cover diagram elements. Two tests in gantt-conflict-fixes.spec.ts still collapsed it first (`report.locator(":scope > summary").click()`, comment "can cover the milestone"), and then hovered. Collapsing now resizes the diagram viewport, so the diagram re-fits under the stationary pointer. Firefox does not re-fire pointerover for the moved element, the task card closes after its 180 ms timer and never returns, and `getByLabel("Task details for ...")` times out. That failed on every Firefox CI run after #220 and never locally.

Hover with the report open. If a future test must change the layout (collapse, resize, toggle a panel) before hovering, wait for the diagram to settle first (as setSource does), or move the pointer away and back.
