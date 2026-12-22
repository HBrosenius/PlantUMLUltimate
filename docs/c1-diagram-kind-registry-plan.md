# C1 plan: one descriptor per diagram kind, and a registry

Design step for audit item C1 in `docs/improvement-audit-2026-12-19.md`. No source code changes here.
Line numbers are from `origin/main` at f0f7173c. "Inferred" marks anything read from names or a quick look rather than traced.
How to add a kind now: [adding-a-diagram-kind.md](adding-a-diagram-kind.md).
Kinds today: 11 (`DiagramKind` at `packages/review-core/src/diagram-kind.ts:3`, 10 editors plus generic `plantuml`).

## 1. Inventory

D = data (a table or list keyed by kind). B = behaviour (components, handlers, parsing, a switch that calls per-kind code).

| #   | file:line                                                                  | decides                                                                | D/B |
| --- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --- |
| 1   | review-core/diagram-kind.ts:3                                              | the `DiagramKind` union                                                | D   |
| 2   | review-core/diagram-kind.ts:105, 158, 170, 184                             | detection regexes, re-detect, stored-kind reclassify, normalise        | B   |
| 3   | review-core/diagram-capabilities.ts:57, 79                                 | capability row and display order per kind                              | D   |
| 4   | document-format/types.ts:51                                                | a second copy of the kind union (portable file)                        | D   |
| 5   | document-format/validate.ts:21                                             | accepted kinds on open                                                 | D   |
| 6   | apps/web/workspace-backup.ts:15                                            | accepted kinds in a backup                                             | D   |
| 7   | cli/model.ts:103                                                           | `KIND_LABEL`, duplicates capability `label`                            | D   |
| 8   | cli/review.ts:50                                                           | class and component share one reviewer id                              | D   |
| 9   | cli/checks.ts:38                                                           | per-kind CLI checks                                                    | B   |
| 10  | review-core/semantic-review.ts:56                                          | kind to reviewer factory                                               | B   |
| 11  | review-core/hunk-reviewers.ts:35                                           | generic `lineReviewer` (K3)                                            | B   |
| 12  | web/HelpDialog.tsx:17, 77                                                  | display name table; per-kind help groups                               | D   |
| 13  | web/generated-source-validation.ts:17, 37                                  | start/end markers table; a kind if-chain                               | D   |
| 14  | web/manual-error-guidance.ts:19, 36                                        | per-kind examples; kind-specific message tests                         | D   |
| 15  | web/theme-preview-sources.ts:3                                             | sample source per kind                                                 | D   |
| 16  | web/diagram-keyword-repairs.ts:6                                           | keyword list per kind                                                  | D   |
| 17  | web/features/ai-edits/prompt.ts:37                                         | `KIND_RULES` AI prompt text (partial)                                  | D   |
| 18  | web/features/ai-edits/eval-scoring.ts:83                                   | `FRAMES` (partial)                                                     | D   |
| 19  | web/stage/stage-selection.ts:452                                           | `DIAGRAM_NOUN`                                                         | D   |
| 20  | web/diagram-tags.ts:5                                                      | `@start`/`@end` suffix per kind                                        | D   |
| 21  | web/use-workspace-documents.ts:58                                          | `starterSource(kind)` default source                                   | D   |
| 22  | web/starter-examples.ts:80                                                 | which kind each example belongs to                                     | D   |
| 23  | web/NewDocumentDialog.tsx:14                                               | chooser cards (title, description, kind)                               | D   |
| 24  | web/features/git/open-link-startup.ts:34                                   | shortcut kinds (gantt, sequence)                                       | D   |
| 25  | web/personal-starters.ts:32                                                | which kinds can be starters (duplicates the capability flag; inferred) | D   |
| 26  | web/import-source.ts:20                                                    | fallback kind `?? "sequence"`                                          | D   |
| 27  | web/app/lazy-previews.tsx:4-56                                             | one lazy preview per kind                                              | B   |
| 28  | web/app/lazy-diagram-dialogs.tsx                                           | lazy dialog chunks (kind-named, inferred)                              | B   |
| 29  | web/app/WorkspaceDiagramPane.tsx:303                                       | which preview to render, with its props                                | B   |
| 30  | web/app/DiagramInspectors.tsx:145, 171, 202                                | which inspector                                                        | B   |
| 31  | web/app/DiagramDialogs.tsx:470-476                                         | which dialog host                                                      | B   |
| 32  | web/AddMenu.tsx:164, 198, 239, 310                                         | add-menu items per kind (chain of ternaries)                           | B   |
| 33  | web/app/RibbonChrome.tsx:231, 252-275                                      | ribbon groups and `onX` handlers per kind                              | B   |
| 34  | web/app/use-app-commands.ts:180-258, 382                                   | command palette entries; settings command per kind                     | B   |
| 35  | web/app/build-stage-dock.ts:126, 165                                       | stage-dock add items and relationship action                           | B   |
| 36  | web/app/build-source-editor.tsx:239-281                                    | editor selection and highlight wiring per kind                         | B   |
| 37  | web/app/use-diagram-outline-entries.ts:93, 307                             | outline entries per kind (two switches)                                | B   |
| 38  | web/app/use-stage-selection.ts:343                                         | selection model per kind                                               | B   |
| 39  | web/app/use-active-document-model.ts:58-98                                 | which parser runs per kind                                             | B   |
| 40  | web/use-diagram-multi-selection.ts:61-146                                  | multi-select rules per kind                                            | B   |
| 41  | web/diagram-bulk-operations.ts:81                                          | bulk operations per kind                                               | B   |
| 42  | web/diagram-diagnostics.ts:32, 41, 69                                      | diagnostics and quick fixes per kind                                   | B   |
| 43  | web/diagram-language-extensions.ts:36                                      | editor completions and highlighting per kind                           | B   |
| 44  | web/semantic-symbol-provider.ts:161                                        | rename and references per kind                                         | B   |
| 45  | web/ai-ranges.ts:37, 67                                                    | AI edit range per kind                                                 | B   |
| 46  | web/source-format.ts:35-98                                                 | format rules (sequence and activity specifics)                         | B   |
| 47  | web/diagram-terminator-repairs.ts:64-146, diagram-syntax-repairs.ts:33-123 | kind-specific repairs (activity, gantt)                                | B   |
| 48  | web/App.tsx:730                                                            | `preservedSyntaxFor(kind)`                                             | B   |
| 49  | web/stage/stage-selection.ts:112, 153                                      | gantt and sequence selection shape                                     | B   |
| 50  | web/VersionHistoryDialog.tsx:747                                           | Gantt-specific history view                                            | B   |
| 51  | web/app/StatusBar.tsx:112                                                  | gantt flag                                                             | B   |
| 52  | web/use-collaboration-lifecycle.ts:284, 317                                | gantt-specific collaboration paths (inferred)                          | B   |
| 53  | web/projects/project-index.ts:82-96                                        | per-kind project index entries (inferred)                              | B   |
| 54  | web/projects/use-single-file-project.ts:325-348                            | new project per kind (inferred)                                        | B   |
| 55  | web/app/use-include-environment.ts:166                                     | `plantuml` excluded from include kind                                  | B   |

Totals: 55 sites in about 50 files outside the per-kind packages (approximate: some rows name two files). 22 are data and 33 are behaviour. The audit's "about 25" is the file count for a state-kind change, so it undercounts: K3 (#331) changed 36 non-test source files, and counting test and doc files it touched 49. A raw grep counts about 145 `diagramKind ===` comparisons (audit) plus 17 kind `switch` statements in the cross-kind files (counted here). Per-kind package internals (`packages/diagram-*`) are excluded because they are not cross-kind.

K3 diff as a check: the files it had to touch were rows 1-6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 20, 21, 25, 26, 29, 32, 34, 42-45, 46, 50, 52, 54, 55 plus `PlantUmlPreview`, `check-file-size.mjs`, and tests. Nothing in the diff is outside the inventory.

## 2. Target design

Two descriptors per kind, because `review-core` has no React and must stay lazy-safe.

**`packages/review-core/src/diagram-kinds.ts` (pure data, eager, no imports of per-kind packages).** One entry per kind in a `Record<DiagramKind, KindMeta>` built by plain object literals or functions (no module-level `Map` or `Set`, per the 6 December learning, which moved 6.8 KiB gzip into the main chunk). `KindMeta` absorbs: `label`, `noun`, `tagSuffix`, `startMarker`/`endMarker`, `capabilities` (today's table, row 3), `keywords`, `shortcut`, a `chooser` card or `undefined` (generic kind has none), `portable` (accepted in files and backups). `DIAGRAM_KIND_ORDER` becomes the keys. `DiagramKind` is derived from the entries (`keyof typeof`), removing the duplicate unions in rows 4-6. Detection regexes stay in `diagram-kind.ts` because they are order-dependent across kinds (see the 19 December learning); the descriptor only names the kind.

**`apps/web/src/diagram-kinds.ts` plus `features/<kind>/descriptor.ts` (UI, lazy).** The registry file is a `switch` or object literal mapping each kind to a descriptor loader. A descriptor holds only functions and loaders:

- `loadPreview: () => import("./Preview")` (replaces rows 27 and 29)
- `loadDialogs`, `loadInspector` (rows 28, 30, 31)
- `addMenu(ctx): AddItem[]`, `ribbon(ctx)`, `commands(ctx)`, `stageDock(ctx)` (rows 32-35). These return data items (id, label, action), not JSX.
- `outline(ctx)`, `selection`, `multiSelect`, `bulkOps`, `analysis` (diagnostics, language extension, symbol provider, AI range, format; rows 37-47).

What stays shared: detection, `workspace` state, App-level handlers that take a `ctx`, the shared preview shell, the K3 rule that `plantuml` is "none for everything".

**Staying lazy.** The registry file imports nothing but types and `import()` thunks. Only descriptors that return plain data (`addMenu`, `ribbon`, `commands`) sit in a small eager `descriptor.ts`; anything that imports a parser, a preview or a dialog sits behind `loadX()`. The eager descriptors must not import a kind package. Enforce it with the existing `check:bundle-size` (385 KiB gzip, about 379 now, so 6 KiB headroom) and a lint rule or a unit test that fails if `diagram-kinds.ts` reaches a parser (inferred as feasible: `dependency-cruiser` is not confirmed in the repo, so a test that reads the built chunk graph or greps imports is the fallback). Several current hooks (`use-active-document-model.ts:94-98`) already import parsers eagerly; moving them behind the registry should shrink the main chunk, not grow it. Measure each PR.

**review-core and web split.** `KindMeta` (pure data) lives in `review-core`, so `cli`, `document-format` and `web` all read one table. UI descriptors live only in `apps/web`. The reviewer factory in `semantic-review.ts:56` gets a lazy `loadReviewer` in `KindMeta` (it already ships in a lazy chunk, so keep it a function returning `import()`).

**Exhaustiveness.** `Record<DiagramKind, KindMeta>` fails to compile for a missing row, as `DIAGRAM_CAPABILITIES` does today. The UI registry is `{ [K in DiagramKind]: KindUi }` with each optional slot typed `KindUi["x"] | "none"`, so a missing slot needs an explicit decision (K3's "every table needs a none row"). Add a unit test that the UI registry keys equal `DIAGRAM_KIND_ORDER` and that every `chooser` kind is portable.

## 3. Migration plan

Each PR keeps behaviour identical and merges alone. Each starts by capturing the old output for all 11 kinds as a golden test, then replaces the source of the data.

1. **Meta registry and pure tables (smallest).** Add `review-core/diagram-kinds.ts` with `label`, `noun`, `tagSuffix`, markers; fold `DIAGRAM_CAPABILITIES` in (re-export the old names). Point rows 7, 12 (names), 13 (markers), 19, 20 at it. Files: about 8. Proof: new `diagram-kinds.test.ts` comparing against inline copies of the old tables for all kinds, `diagram-capabilities.test.ts`, `npm run validate`, bundle check. Risk: low. Eager data is small, but check the chunk.
2. **One kind list.** Derive `document-format` types and validate, `workspace-backup`, `NEW_DOCUMENT_SHORTCUT_KINDS`, `personal-starters` from the meta. Proof: `document-format.test.ts`, backup round-trip test, a test that older fixtures still open. Risk: low to medium. Open question 2 (package direction). Files: about 6.
3. **Text tables.** Move keywords (16), theme previews (15), error examples (14), AI `KIND_RULES` and `FRAMES` (17, 18), starter source and chooser cards (21-23) into the meta or a lazily loaded `kind-text` module. Proof: the same golden comparison; `ai-edits` eval scoring tests; `NewDocumentDialog` tests. Risk: medium for bundle size, since some of these are long strings: put prompt text behind `import()`. Files: about 10.
4. **UI registry, preview slot only.** Add `apps/web/src/diagram-kinds.ts` with `loadPreview`; replace `lazy-previews.tsx` and the `WorkspaceDiagramPane.tsx:303` switch. Proof: existing e2e for all 10 kinds on 3 browsers, `test:e2e:preview` for the production chunk path, `check:bundle-size`. Risk: medium (props differ by kind; keep per-kind wrappers). Files: about 4.
5. **Dialogs and inspectors slots** (rows 28, 30, 31). Same proof. Risk: medium. **Done (PR 5):** each descriptor now carries `dialogs` and `inspector` slots (named lazy loaders, `"eager"` for gantt, `"none"` for `plantuml`, `"with-dialogs"` for the C4, state and mindmap panels that hold their own inspectors); `lazy-diagram-dialogs.tsx` and `DiagramInspectors.tsx` build their lazy wrappers from the slots, so the chunk names, loaders and `silent` flags live with the kind. Not moved: the `workspace.diagramKind === ...` conditions and per-kind props at the call sites in `DiagramDialogs.tsx` (row 31) and `DiagramInspectors.tsx` (row 30) stay, because each kind passes different props built from App-level state; they go with the ctx-based handlers in steps 6-7 and C2 step 5.
6. **Add menu, ribbon, commands, stage dock as data** (rows 32-35). Start with `AddMenu` then `RibbonChrome`, as the audit proposed. Proof: the existing menu and command e2e specs, plus a unit test snapshotting item ids per kind from old and new code. Risk: medium to high: these are the most-changed files, so rebase conflicts. **Done (PR 6):** each descriptor has a `menus` slot (`KindMenus` in `kind-ui-types.ts`) holding the Add menu items, the command palette's per-kind commands (`lead`, `plan`, `creation`), the stage dock's add items and Relate dialog, and the ribbon and palette "Diagram settings" handler id, all as data (ids, labels, Alt+letter keys, a dialog payload or a named action id, small `enabled`/`when` functions). `AddMenu`, `RibbonChrome` (Insert group and Diagram settings button), `use-app-commands` and `build-stage-dock` render from `kindUi(kind).menus`; handler bodies did not move (surfaces map action ids to the handlers they already had). Proof: `kind-menus-golden.test.tsx`, recorded from the old switch code before the move. Left as is: the Gantt-only Plan and Diagram options groups in `RibbonChrome` and `stateHasComposite` (needs a parse), which go with the ctx-based handlers in steps 7 and C2.
7. **Outline, selection, editor wiring** (rows 36-40, 49). Coupled to `App` state, so schedule after C2 steps 1-2. Risk: high. **Done (PR 7):** each descriptor carries four more slots, defined in `kind-wiring-types.ts` and supplied by `features/<kind>/kind-wiring.ts`: `outline` (`extras` and `hierarchy` builders over an `OutlineContext` of the parsed documents; replaces both switches in `use-diagram-outline-entries`), `editor.onCursor` (the per-kind selection and highlight reaction to the editor cursor; replaces the `if` chain in `build-source-editor`), `selection` (`describe` for the Gantt and Sequence shapes in `stage-selection.ts`, and `restore` for re-selecting after a Source Lens rename in `use-stage-selection`) and `multiSelect` (flags for WBS/mindmap Shift-drag, mindmap Enter and nearest-label hits, the paste parent, mindmap box and side commands, and a bulk-delete plan for C4, state and mindmap; replaces the kind literals in `use-diagram-multi-selection`). The functions import only what the old hooks already imported eagerly, so the main chunk grew 0.3 KiB gzip (380.9 to 381.2). Proof: `kind-wiring-golden.test.tsx`, recorded from the old code. Not moved: the controllers keep owning selection state (hook order is unchanged), so the `items` assembly in the `useStageSelection` memo, `useOutlineReveal` (a switch on target type and symbol kind, not on `diagramKind`, bound to App setters) and `use-kind-selections` stay; the generic `plantuml` kind keeps the old fall-through to the WBS cursor handler, which does nothing against an empty WBS document.
8. **Analysis slot** (rows 41-47): diagnostics, language extensions, symbol provider, AI ranges, bulk ops, format. Mostly pure functions, so good unit coverage exists (inferred from test names). Risk: medium. **Done (PR 8):** each descriptor carries an `analysis` slot (`KindAnalysis` in `kind-analysis-types.ts`, supplied by `features/<kind>/kind-analysis.ts`): `language` (mode, highlight style, completions; replaces `languageSupport` in `diagram-language-extensions`), `diagnostics` (`diagnostics` and `quickFixes` for the kind, `"none"` for `plantuml`; the shared repairs, statement checks and the `consistentItems` coherence pass stay in `diagram-diagnostics`), `symbols` (the occurrence collector in `semantic-symbol-provider`), `aiRange` (`selected` and `symbol`; `ai-ranges.ts` is now two lookups), `bulk` (`items`, `occurrences`, and optional hooks `changeTags`, `restyle`, `materialize`, `stereotype`, `copyGuard`, `copyWhole`, `copyPlan`, `pasteGuard`, `pasteTree`; `diagram-bulk-operations` keeps the engine and calls the hooks, the mindmap helpers moved to `diagram-bulk-mindmap.ts`) and `format` (`KindFormatFlags` for block and brace syntax, plus an optional `hooks` loader for the regex line rules of Gantt, WBS and mindmap in `kind-format.ts`; activity and the generic kind say `unavailable`). The formatter rules were already lazy (they shipped with the Format source dialog), so they stay behind `import()`: `formatSource(kind, source)` reads rules cached by `formatRulesFor(kind)`, which the dialog `use()`s inside its lazy boundary. Everything else was already in the main chunk, which grew 1.2 KiB gzip (381.2 to 382.4). Proof: `kind-analysis-golden.test.tsx`, recorded from the old code (diagnostics and quick fixes, the language name, token shape and linter output through a real editor view, symbols and rename, AI ranges, every bulk operation, and the formatter, for a valid and a broken fixture of each kind) and `kind-analysis.test.ts`. The `kind-wiring.ts` files now import `deleteC4Items`, `deleteStateItems` and `deleteMindmapItems` from their own `diagram-bulk-*` modules, because `diagram-bulk-operations` now imports the registry and a re-export would be a runtime cycle. Not moved: the rename, validate and apply code in `semantic-symbol-provider` (it switches on the occurrence kind, not on `diagramKind`) and the kind-specific repairs in `diagram-terminator-repairs`, `diagram-syntax-repairs`, `diagram-keyword-repairs` and `diagram-statement-issues` (row 47): they are interleaved `kind === ...` conditions inside shared regex engines, not separable functions, so moving them needs a rewrite of those engines rather than a slot.
9. **Guard and doc.** A test that fails when a kind literal switch appears outside the registry (grep-based ratchet like the existing file-size check), and a "how to add a kind" section. Risk: low. **Done (PR 9):** `scripts/check-kind-switches.mjs` (`npm run check:kind-switches`, part of `npm run validate`) counts kind-literal comparisons and `case` labels of a diagram-kind switch per file and compares them with the ratchet table `KIND_SWITCH_BUDGETS` (up or a new file fails, down asks to lower the entry, like `check-file-size.mjs`). The ids are read from `DIAGRAM_KIND_ORDER`; the registry files, tests and the per-kind packages are exempt, and element and occurrence kinds (`item.kind`, `occurrence.kind`) are not counted. Seeded with the counts on main (277 across 67 files), grouped by why they remain. Matcher tests are in `scripts/check-kind-switches.test.mjs`. The guide is [docs/adding-a-diagram-kind.md](adding-a-diagram-kind.md).

PRs 1-3 can run in parallel with C2. PRs 4-8 each shrink `App` and the shared components, so lower their budgets in `check-file-size.mjs` as part of each.

## 4. What it unlocks

- **C4 (shared preview handlers):** once each kind exposes `loadPreview` and a `selection` slot through one interface, the four duplicated click-to-select, context-menu and hit-test sets can be diffed and replaced by one hook behind the same interface. Without the registry the hook would have to be wired into four call sites.
- **C8 (per-kind folders):** `features/<kind>/descriptor.ts` is the destination for each move; a move becomes `git mv` plus rewriting only the descriptor's imports, since nothing shared names the files any more. `features/` already has 9 kind folders (no `component`); `gantt-*` has 47 top-level files.
- **Rest of K2** (importers: SQL to ER, YAML to Component, traces to Sequence): needs a new kind or the generic kind with a descriptor, so the cost drops to a descriptor plus the importer.
- **Next kind (e.g. a full Timing or Object editor).** Today about 36 files (K3 measured the generic case at 36 non-test files; a full editor adds roughly the state kind's 25 shared files plus its own folder). After PRs 1-8: one `KindMeta` row, one `descriptor.ts`, one detection rule, one per-kind package, and the kind's own preview, dialogs and tests, so about 5 shared files plus the new folder. The estimate assumes the slots land as described; it is not measured.

## 5. Risks and open questions

Risks:

- Bundle budget has about 6 KiB left. A descriptor that imports a parser eagerly breaks it. Guard in PR 4, measure in every PR.
- PRs 6-7 collide with feature work in `AddMenu`, `RibbonChrome`, `App` (the most-changed files, audit C-section). Keep them small, merge fast.
- Detection order is global (19 December learning); do not try to make it per-kind.
- Portable files now contain `plantuml` (K3 gotcha); deriving `validate.ts` from the registry must not change what older readers accept.

Open questions, decided by the owner:

1. **Registry location.** One `KindMeta` registry lives in `review-core`, and the CLI uses it too (the CLI already depends on review-core). PR 1 added `packages/review-core/src/diagram-kinds.ts`; the CLI labels read from it.
2. **Kind list and package direction.** The bare list of kind ids (`DIAGRAM_KIND_ORDER` and the `DiagramKind` union) lives in `@plantuml-studio/document-format`, which has no package dependencies, and `review-core` imports it. `document-format` must NOT depend on `review-core`, because review-core depends on all ten diagram packages. PR 1 did not need this: `diagram-kinds.ts` imports only the `DiagramKind` type, so PR 2 can move the union and the order list without touching the registry's shape.
3. **Guard.** A count ratchet that can only go down, like `scripts/check-file-size.mjs`, counts kind switches outside the registry. That is PR 9.
4. **`component`** stays with `class` (no `features/component/` folder).
5. **PR 7** waits for C2.
6. **The generic `plantuml` kind** is a full registry member with explicit "none" slots.
