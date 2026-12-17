---
title: "Inspectors must only take changed source fields, never replace the whole form"
author: HBrosenius
date: 2026-11-10
branch: perf/roadmap
cost: { minutes: 6, tokens: 32325 }
id: l-107b749b
scope: repo
status: active
src: agent
touches:
  - apps/web/src/UseCaseSettingsInspector.tsx
  - apps/web/src/features/wbs/WbsInspectors.tsx
  - apps/web/src/inspector-sync.test.ts
  - apps/web/src/inspector-sync.ts
  - AGENTS.md
  - tests/e2e/audit-screenshot.ts
  - tests/e2e/diagram-syntax-fixes-explanations.spec.ts
  - tests/e2e/diagram-syntax-fixes-pickers.spec.ts
  - tests/e2e/diagram-syntax-fixes-problems.spec.ts
  - tests/e2e/diagram-syntax-fixes-repairs.spec.ts
---

## Decided
When an inspector receives new values parsed from the source, it updates only the fields whose source value changed since the last sync. A field the user is still typing into keeps its local value until it is committed.

## Watch out
Committing one inspector field rewrites the source, and the re-parsed values reach the inspector a little later. An inspector that resets every field on new props wipes whatever was just typed into the next field. It looks like a flaky e2e test (a fill followed by blur, then the value is missing from the source), and it gets more frequent when rendering is faster or CI is slower. The performance work (adaptive render debounce) made it common in CI. Other inspectors with a "reset all fields from props" effect have the same latent bug.

In the code:
- `mergeChangedFields(local, previous, next)` in `apps/web/src/inspector-sync.ts`
- Used by `UseCaseSettingsInspector.tsx` and `WbsNodeInspector` in `features/wbs/WbsInspectors.tsx`
- Tests that exposed it: `editor-wbs.spec.ts` "creates and visually edits a WBS diagram", `editor-usecase.spec.ts` "edits general Use Case settings…"
