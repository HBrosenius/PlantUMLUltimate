---
title: "Firefox loses a drop when the drop marker is created mid-drag: keep the marker in place and only show it"
author: Henrik
date: 2026-12-22
branch: claude/clever-mclean-da7333
cost: { minutes: 29, tokens: 130752 }
id: l-6d23cfb3
scope: repo
status: active
src: agent
touches:
  - apps/web/src/styles/03-gantt-and-sequence-canvas.css
---

## Decided
The Sequence Reorder tray's drop markers always exist (hidden, inside the row) and a drag only shows them. The flaky Firefox reorder test was an app bug, not test timing: creating a ::before/::after during dragover most likely makes Firefox rebuild the row's box, and an event that arrives before the next layout hits the list behind the row. The row's drop handler then never runs. The spec was left unchanged.
In the code: apps/web/src/styles/03-gantt-and-sequence-canvas.css, .sequence-order-item::before / ::after.

## Tried and ruled out
- Layout shift: row and pointer coordinates were identical at dragover and at the lost drop.
- Late React state: dragover was accepted and the marker was set before every logged drop.
- Plain repeats on a fast machine: hundreds of drags without a loss. A page kept busy with 25 ms tasks lost about 1 to 2 percent.
- Blocking right after the marker, or a low layout.frame_rate, did not raise the rate.
What worked: one long drag that alternates between the row's top and bottom half, counting dragover targets. Before: 8 of 9634 missed the row. After: 0 of 8359.

## Watch out
At rest the marker must stay inside the row; bottom -4px on the last row would give the list a permanent scrollbar. Playwright's Firefox starts the drag on the first mouse move and sends no dragover until the next move or mouse up. Runs in parallel need their own --output folder or they corrupt each other's artifacts. The WebKit test "reviews and applies a confirmed Sequence change group" times out at 30 s when another run shares the CPU, with or without this change.
