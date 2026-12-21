---
title: "C1 PR 8: analysis slots live in per-kind kind-analysis.ts; formatter rules stay lazy"
author: HBrosenius
date: 2026-12-21
branch: worktree-agent-a5ff520c73d73d3cc
cost: { minutes: 406, tokens: 1291701 }
id: l-eeb8efaa
scope: repo
status: active
src: agent
touches:
  - apps/web/src/__snapshots__/kind-analysis-golden.test.tsx.snap
  - apps/web/src/kind-analysis-golden.test.tsx
  - apps/web/src/App.tsx
  - apps/web/src/app/use-project-wbs-mapping.test.tsx
  - apps/web/src/app/use-project-wbs-mapping.ts
  - docs/c2-app-split-plan.md
  - scripts/check-file-size.mjs
  - docs/k6-cli-mcp-plan.md
  - packages/cli/README.md
  - packages/cli/src/args.ts
---

## Decided
Each descriptor carries `analysis: KindAnalysis` (types in `kind-analysis-types.ts`, values in `features/<kind>/kind-analysis.ts`): `language`, `diagnostics` (or "none"), `symbols`, `aiRange`, `bulk` and `format`. The shared dispatchers (`diagram-diagnostics`, `diagram-language-extensions`, `semantic-symbol-provider`, `ai-ranges`, `diagram-bulk-operations`, `source-format`) call `kindUi(kind).analysis.<slot>`. Bulk keeps the engine (change, copy, paste) in `diagram-bulk-operations` and asks the kind for optional hooks (`changeTags`, `restyle`, `materialize`, `stereotype`, `copyWhole`, `copyPlan`, `pasteTree` ...). The formatter's regex rules (Gantt, WBS, mindmap) were already lazy because only the Format source dialog imports `source-format`, so the slot holds a `hooks` loader and `formatSource(kind, source)` reads rules cached by `formatRulesFor(kind)`; the dialog `use()`s that promise. The promise records `status`/`value` so `use()` is synchronous once loaded, which keeps the dialog tests sync after a `beforeAll` preload. `kind-analysis-golden.test.tsx` was recorded from the old code and must keep passing unchanged.

## Tried and ruled out
Putting the formatter flags and regexes straight in the descriptor: +1.7 KiB gzip in the main chunk (381.2 to 382.9) because the regexes compress badly. Keeping only flags eager and hooks lazy got it to 382.4; the rest is the per-kind slot objects themselves. Moving rows 47 (kind-specific repairs inside `diagram-terminator-repairs`, `diagram-syntax-repairs`) and the occurrence-kind switch in rename/validate: they are interleaved `kind ===` conditions inside shared regex engines, not separable per-kind functions.

## Watch out
`diagram-bulk-operations`, `diagram-diagnostics`, `semantic-symbol-provider`, `ai-ranges` and `source-format` now import the registry, so no `kind-wiring.ts`, `descriptor.ts` or `kind-analysis.ts` may import them as values (a runtime cycle fails with a TDZ error when a descriptor spreads its wiring). Import `diagram-bulk-c4`, `diagram-bulk-state` or `diagram-bulk-mindmap` directly instead. Reference package functions from a slot through an arrow (`(s) => parseWbs(s)`): tests that mock a package partly throw when a missing export is read while the descriptor module evaluates.
