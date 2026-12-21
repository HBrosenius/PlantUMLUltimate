---
title: "C1 PR 7: outline, cursor, Stage selection and multi-select live in per-kind kind-wiring.ts"
author: HBrosenius
date: 2026-12-21
branch: c1-pr7-outline-selection-editor
cost: { minutes: 337, tokens: 1207908 }
id: l-3e724275
scope: repo
status: active
src: agent
touches:
  - apps/web/src/diagram-kinds.test.ts
  - apps/web/src/kind-wiring-golden.test.tsx
  - docs/c1-diagram-kind-registry-plan.md
  - apps/web/src/app/build-source-editor.tsx
  - apps/web/src/app/use-diagram-outline-entries.ts
  - apps/web/src/app/use-stage-selection.ts
  - apps/web/src/features/activity/descriptor.ts
  - apps/web/src/features/activity/kind-wiring.ts
  - apps/web/src/features/c4/descriptor.ts
  - apps/web/src/features/c4/kind-wiring.ts
---

## Decided
Each descriptor spreads a `KindWiring` from `features/<kind>/kind-wiring.ts` (types in `kind-wiring-types.ts`): `outline` (extras and hierarchy over an OutlineContext), `editor.onCursor`, `selection` (`describe` for Gantt and Sequence, `restore` after a lens rename) and `multiSelect` (flags and a bulk-delete plan). The hooks call `kindUi(kind).<slot>`; controllers still own the state and are passed in through a context object. Stage helpers (`cssEscape`, `unionRange`, `rangeOf`) moved to `stage/stage-shape.ts` so `stage-selection.ts` can import the registry without a runtime cycle. `kind-wiring-golden.test.tsx` was recorded from the old code and must keep passing unchanged.

## Tried and ruled out
Moving `useOutlineReveal` and the `items` assembly in `useStageSelection`: they switch on outline target type or symbol kind and are bound to App setters declared late, so moving them would reorder hooks. The generic `plantuml` kind used the WBS branch of the old cursor `if` chain (a final `else`); it keeps `wbsWiring.editor` to stay identical.

## Watch out
Descriptors now import `diagram-bulk-operations`, `c4-outline`, `state-outline` and the kind packages' `findXAt`. Those were already eager through App, so the main chunk grew 0.3 KiB gzip; do not import anything lazy from a `kind-wiring.ts`.
