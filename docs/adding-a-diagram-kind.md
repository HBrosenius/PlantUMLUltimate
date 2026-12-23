# How to add a diagram kind

Written at the end of C1 ([plan](c1-diagram-kind-registry-plan.md)). A diagram kind is one of the ids in
`DIAGRAM_KIND_ORDER` (`packages/document-format/src/diagram-kinds.ts`): sequence, gantt, c4, state, mindmap, wbs,
kanban, class, usecase, activity, component and the generic `plantuml`. Per-kind behaviour lives in two registries, one per kind, and
the compiler tells you which entries are missing. Work through the steps in order and let `npm run typecheck` lead you.

The generic `plantuml` kind (no editor, rendering only) is the smallest example: copy its descriptor
(`apps/web/src/features/plantuml/descriptor.ts`, `kind-wiring.ts`, `kind-analysis.ts`) and say `"none"` where the kind has
no such UI. `wbs` (`apps/web/src/features/wbs/`) is a mid-size full editor.

`kanban` (`apps/web/src/features/kanban/`) shows a second small pattern: a kind with a start line of its own
(`@startkanban`) over another kind's lines. Its parser package sits on top of that kind's parser (the parser picks the
start and end lines by what the source says), it reuses a preview, and the renderer turns it into the other kind before
the engine sees it, adding a style (`render/board-look.ts`). A WBS or Kanban tab follows its start line while the source
is edited (`followStartLine` in `diagram-kind.ts`).

## 1. The kind id

Add the id to `DIAGRAM_KIND_ORDER` in `packages/document-format/src/diagram-kinds.ts`. The portable file validator
(`packages/document-format/src/validate.ts`), workspace backups (`apps/web/src/workspace-backup.ts`) and the lists that
`review-core` and the web app derive all read this one list, so nothing else needs the id typed out. Older files and
backups must still open: do not rename or remove an id.

## 2. KindMeta in review-core

`packages/review-core/src/diagram-kinds.ts`: add a row to `KIND_META` (a `Record<DiagramKind, KindMeta>`, so a missing
row does not compile). It holds the label and capabilities (`row("Label", { aiEdit, symbolRename, workList, classModel,
treeMarkers, personalStarter, kindDiagnostics, formatSource, ... })`), the CLI label and noun, the `@start`/`@end` tag
suffix and short text (statement keywords, theme preview, error example). Keep it plain data and keep long text out
(no module-level `Map` or `Set`; this file is in the main chunk and the CLI).

Detection: add the kind's recognition rule to `packages/review-core/src/diagram-kind.ts` (`detectDiagramKind`). Order
matters across kinds there, so place it by the existing comments and add a case to `diagram-kind.test.ts`.

Semantic review: add a reviewer (see `packages/review-core/src/kind-review.ts` for the `KindReviewer` shape and an
existing `<kind>-review.ts` for an example) and one `case` in `reviewerFor` in
`packages/review-core/src/semantic-review.ts`. That switch is exhaustive on purpose.

## 3. The parser package

A kind with its own editor gets `packages/diagram-<kind>/` (copy `packages/diagram-wbs`): `src/parser.ts` and `model.ts`
for the model, `operations.ts` for edits, `symbols.ts` for rename and references, `index.ts` as the entry. Add the package to
`apps/web/package.json` and `packages/review-core/package.json`. Tree-shaped kinds can build on `packages/diagram-tree`.
Parsers are never imported by a registry file, only from inside `import()` thunks or the slot functions below.

## 4. The web descriptor

Create `apps/web/src/features/<kind>/descriptor.ts` and register it in `apps/web/src/diagram-kinds.ts` (`KIND_UI`, a
`{ [K in DiagramKind]: KindUi }`). The descriptor must be eager-safe: it imports only types, plain data and `import()`
thunks. Every slot is either real content or an explicit `"none"` decision. The types are in `apps/web/src/kind-ui-types.ts`,
`kind-wiring-types.ts` and `kind-analysis-types.ts`.

| Slot          | What it holds                                                                                           | Type file                |
| ------------- | ------------------------------------------------------------------------------------------------------- | ------------------------ |
| `preview`     | `previewSlot(() => import("..."), "name")`, or `"eager"` (gantt only) or `"none"`                       | `kind-ui-types.ts`       |
| `dialogs`     | named lazy dialogs (`featureSlot`), `"eager"` or `"none"`                                               | `kind-ui-types.ts`       |
| `inspector`   | named lazy inspectors, `"with-dialogs"` when they live in the dialogs chunk, `"eager"` or `"none"`      | `kind-ui-types.ts`       |
| `menus`       | Add menu items, command palette entries, stage dock items, Relate dialog and settings handler id (data) | `kind-ui-types.ts`       |
| `outline`     | `extras` and `hierarchy` builders for the Outline panel                                                 | `kind-wiring-types.ts`   |
| `editor`      | `onCursor`, the reaction to the editor cursor (selection and highlight)                                 | `kind-wiring-types.ts`   |
| `selection`   | `describe` (Stage selection shape) and `restore` (reselect after a Source Lens rename)                  | `kind-wiring-types.ts`   |
| `multiSelect` | Shift-drag, Enter, paste parent and bulk-delete rules (start from `COMMON_MULTI_SELECT`)                | `kind-wiring-types.ts`   |
| `analysis`    | `language`, `diagnostics`, `symbols`, `aiRange`, `bulk` and `format`                                    | `kind-analysis-types.ts` |

Put the slot values in `features/<kind>/kind-wiring.ts` and `features/<kind>/kind-analysis.ts` (the descriptor spreads
the wiring and names the analysis), the preview, dialogs and inspectors in the same folder. Handlers that need App state
are not in the descriptor: menu items name a `KindActionId` or a dialog, and the surface maps the id to its handler (add
the id to `KindActionId` and map it in `AddMenu`, `RibbonChrome` and `use-app-commands`).

Rules that keep it working:

- Reference package functions from a slot through an arrow, `(s) => parseWbs(s)`, not by passing the function: tests that
  mock a package partly fail when a missing export is read while the descriptor module evaluates.
- `kind-wiring.ts`, `kind-analysis.ts` and `descriptor.ts` must not import `diagram-bulk-operations`, `diagram-diagnostics`,
  `semantic-symbol-provider`, `ai-ranges` or `source-format` as values: those import the registry, so it is a runtime
  cycle. Import the kind's own helper module (`diagram-bulk-c4`, `diagram-bulk-state`, `diagram-bulk-mindmap`).
- A slot that holds long text or regexes should load lazily (`format.hooks` is the model).
- Measure the main chunk with `npm run build && npm run check:bundle-size`; a descriptor that pulls a parser in eagerly
  breaks the budget.

## 5. The places that are still lists

Some shared code still names kinds. These are the entries in the budget table of the guard (step 7). For a new kind, add
to each of these, using the existing kinds as the pattern:

- `apps/web/src/NewDocumentDialog.tsx`: the chooser card (`OPTIONS`) and the starter source choice;
  `apps/web/src/starter-examples.ts`, `c4-starters.ts` and `use-workspace-documents.ts` (`starterSource`).
- `apps/web/src/features/ai-edits/prompt.ts`: `KIND_RULES` (AI prompt rules) when `aiEdit` is on, and
  `proposal-checks.ts` and `eval-scoring.ts` for the checks.
- `apps/web/src/app/WorkspaceDiagramPane.tsx`, `DiagramDialogs.tsx`, `DiagramInspectors.tsx`: the per-kind props the
  call sites pass (the loaders themselves come from the slots).
- A kind controller (`features/<kind>/use-<kind>-controller.ts`) and its hook-up in `app/use-active-document-model.ts`.
- `apps/web/src/projects/project-index.ts` and `use-workspace-documents.ts` for project and new-document behaviour.
- `packages/cli/src/checks.ts`: the syntax diagnostics for `check` and the reviewable kinds.

Run `node scripts/check-kind-switches.mjs --print` to see every file that still compares against a kind.

## 6. Tests

- `apps/web/src/diagram-kinds.test.ts` checks the UI registry has one entry per kind with every slot decided.
- The golden tests were recorded from the old per-kind code and are the behaviour contract: extend them with the new
  kind rather than loosening them. `apps/web/src/kind-tables.golden.test.ts` and `kind-lists.golden.test.ts` (capabilities and
  lists), `kind-text-golden.test.ts` (keywords, theme previews, error examples), `kind-menus-golden.test.tsx` (Add menu,
  commands, dock), `kind-wiring-golden.test.tsx` (outline, cursor, selection, multi-select) and
  `kind-analysis-golden.test.tsx` (diagnostics, language, symbols, AI ranges, bulk operations, format; a valid and a
  broken fixture per kind). Update snapshots with `-u` only for the new kind's rows.
- `packages/review-core/src/diagram-kinds.test.ts` and `diagram-kind.test.ts`: the meta row and detection.
- Parser package unit tests next to the code (`packages/diagram-<kind>/src/*.test.ts`).
- One e2e spec for the editor, following `tests/e2e/editor-wbs.spec.ts`; run it on chromium, firefox and webkit.
- If the kind is portable, add it to a `.pumlu` round-trip and backup test; older fixtures must still open.

## 7. What the guard expects

`npm run validate` runs `scripts/check-kind-switches.mjs` (`npm run check:kind-switches`). It counts comparisons of a diagram
kind with a kind literal (`diagramKind === "gantt"`, `"gantt" !== kind`, `case "gantt":` in a `switch (diagramKind)`)
in each source file outside the registry and compares the count with the table `KIND_SWITCH_BUDGETS` in the script:

- A count above its budget fails, and so does a file that is not in the table and has a switch. Fix it by adding a slot
  to the descriptors, not by raising the budget.
- A count below its budget also fails, until you lower the entry (and remove it at zero), like `check-file-size.mjs`.
  When your change removes a switch, lower the number in the same commit.
- The kind ids are read from `DIAGRAM_KIND_ORDER`, so a new kind is covered without editing the script.
- Exempt: tests, `packages/diagram-<kind>` (where `kind` means an element kind), `diagram-kind.ts`, `diagram-kinds.ts`,
  `kind-*types.ts`, `kind-review.ts`, `features/*/descriptor.ts` and `features/*/kind-*.ts`.
- A bare `kind` counts only in a file that mentions `DiagramKind`; comparisons of `item.kind`, `selection.kind` and
  similar (element or occurrence kinds) are not counted. This is a heuristic: a file about element kinds that also
  names `DiagramKind` can count a few false positives, and they are in the budget like the rest.

## Checklist

1. Id in `DIAGRAM_KIND_ORDER`; row in `KIND_META`; detection rule and test.
2. Reviewer and the `reviewerFor` case.
3. `packages/diagram-<kind>` (if it has an editor).
4. `features/<kind>/descriptor.ts`, `kind-wiring.ts`, `kind-analysis.ts`; entry in `KIND_UI`.
5. The shared lists in step 5.
6. Golden and unit tests, one e2e spec on three browsers.
7. `npm run validate`, with the bundle budget and the kind-switch guard green.
