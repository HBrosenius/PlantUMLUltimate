---
title: "Class rename lookup must match the written name, not the id; Gantt divider snaps to line start"
author: HBrosenius
date: 2026-12-20
branch: fix-gantt-divider-and-class-rename
cost: { minutes: 77, tokens: 114487 }
id: l-d89840b2
scope: repo
status: active
src: agent
touches:
  - apps/web/src/features/class/use-class-actions.ts
  - packages/diagram-gantt/src/operations.ts
---

Class ids are lower-cased by the parser (normalizedId) and only keep their case when two names differ by case, so comparing a user-typed name to item.id fails for 'PurchaseOrder' and mapProjectRename was silently skipped. Match (alias ?? label) === key, the same rule the Sequence hook uses. Component shares this hook. Gantt: the first declaration range of an aliased task is the inline 'lasts' clause (inline: true) and starts mid-line, so insertDivider snaps beforeRange.from to the line start. Appending a divider at the end now writes one newline, matching moveDivider to the end. Other ai-ranges/*-ai lookups by item.id take selection ids from the model, not typed names, so they are fine.
