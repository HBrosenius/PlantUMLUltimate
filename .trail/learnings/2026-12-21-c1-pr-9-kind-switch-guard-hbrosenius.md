---
title: "C1 PR 9: kind-switch guard counts diagram-kind comparisons only, as a per-file ratchet"
author: HBrosenius
date: 2026-12-21
branch: c1-pr9-guard-and-doc
cost: { minutes: 464, tokens: 1600216 }
id: l-207b7a2d
scope: repo
status: active
src: agent
touches:
  - apps/web/src/FormatSourceDialog.test.tsx
  - apps/web/src/FormatSourceDialog.tsx
  - apps/web/src/__snapshots__/kind-analysis-golden.test.tsx.snap
  - apps/web/src/ai-ranges.ts
  - apps/web/src/diagram-bulk-mindmap.ts
  - apps/web/src/diagram-bulk-operations.ts
  - apps/web/src/diagram-bulk-shared.ts
  - apps/web/src/diagram-diagnostics.ts
  - apps/web/src/diagram-language-extensions.ts
  - apps/web/src/features/activity/descriptor.ts
---

## Decided
`scripts/check-kind-switches.mjs` is a count ratchet (table `KIND_SWITCH_BUDGETS`, up or a new file fails, down asks to lower), like check-file-size. It masks comments and strings first, then counts `X === "kind"` (either order) and `case "kind":` at depth 1 of a `switch (X)` where X ends in `diagramKind`, `activeKind` or `detectedKind`, or is a bare `kind` in a file that mentions `DiagramKind`. Kind ids come from `DIAGRAM_KIND_ORDER` in document-format, read as text. Registry files, tests and `packages/diagram-<kind>` are exempt.

## Tried and ruled out
Counting every `kind === "state"`: `item.kind`, `selection.kind` and `occurrence.kind` are element or occurrence kinds (semantic-symbol-provider, stage selection) and would bury the signal. A bare `kind` in files without `DiagramKind` (MobileWorkList, state-forms) is also an element kind, so it is skipped.

## Watch out
Bare `kind` in a file that mentions `DiagramKind` can still be an element kind (a few false positives sit in the budgets). When a PR removes a switch, lower the number in the same commit or the guard fails.
