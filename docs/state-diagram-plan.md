# State diagrams: visual editing like the other diagram types — plan

Status: planned 2026-11-30; S0 (SVG ids spike) done 2026-11-30, see [the spike result](state-svg-ids-spike.md): direct ids for most shapes, a geometry fallback for bare shapes, global name scoping. S1 (`packages/diagram-state`: model, parser, symbols, operations, corpus audit) done 2026-11-30; S2 (the `state` kind, source-only: detection, chooser, CodeMirror, diagnostics, outline, render-only preview) done 2026-11-30; S3 (select, inspect and add: `features/state/`, Insert ribbon, canvas and outline selection, properties panel, diagram settings) done 2026-11-30; S4 (canvas gestures and Stage) is next. This is B5 in [next steps](next-steps-2026-11-20.md#b5-state-diagram-support--value-medium-effort-ml), and follows the template of the [C4 editing plan](c4-editing-plan.md) (C0–C4, #170–#177) and the [mindmap plan](mindmap-plan.md).

## 0. Why

After Mindmap and C4, state diagrams are the most common PlantUML type the app doesn't support. Today a state diagram isn't even recognised: `detectDiagramKind` (`apps/web/src/diagram-kind.ts`) has no state rule, `A --> B` matches the sequence message pattern, so a state diagram usually opens as a broken Sequence diagram, and one with only `state X` lines falls back to Gantt. Training lesson 15 (`docs/training/lessons/15.json`) uses a state diagram as its example of preserved, source-only syntax.

**Goal:** `"state"` becomes its own kind that can be built and changed without code (Insert ribbon, dialogs, properties panel, canvas select / rename / connect / reconnect / move into a composite) with the parity features the other types have (rename, references, bulk edits, diagnostics, palette, Stage, semantic review). Every edit is a minimal source edit; lines an edit doesn't need stay exactly as written.

## 1. What exists to reuse

- **Source edit package shape:** `packages/diagram-usecase/src/` (`model.ts`, `parser.ts`, `operations.ts`, `symbols.ts`, `index.ts`; `package.json` like `packages/diagram-c4`). Reuse the cached `parseUseCase` wrapper, `findUseCaseObjectAt`, `replaceRanges`, `declareImplicit` (declare an element only used in relationships), `moveUseCaseElementToPackage`, `reorderUseCaseElement`, `collectUseCaseSymbolOccurrences`, and model types with `sourceRange` / `openRange` / `closeRange` plus `unknown` and `diagnostics`. From Activity, the node / arrow / note split; from WBS and mindmap, CRLF-safe insert and move (#152).
- **SVG back to source:** `UseCaseDiagramPreview.tsx` (`g.entity[data-qualified-name]`, `g.cluster`, `g[data-entity-1][data-entity-2]`, `normalizeRenderedId`), and the cleaner `apps/web/src/c4-rendered-ids.ts` (`c4RenderedTarget`, `c4RenderedShapes`, `c4SourceRelationship`; shapes built once per render, links sorted by `lnkN`, endpoints matched as an unordered pair), wrapped by `features/c4/c4-canvas.ts`. The [C4 spike](c4-svg-ids-spike.md) records what engine 1.2026.6 writes, that `Rel_U`/`Rel_L` are stored reversed, and that `sanitizeSvg` keeps `id`, `class` and `data-*`.
- **Feature folder pattern:** `apps/web/src/features/c4/` (`use-c4-controller.ts`, `use-c4-editor.ts`, `use-c4-actions.ts`, `C4Dialogs.tsx`, `C4Inspectors.tsx`, `C4Panels.tsx`, `c4-forms.ts`, `c4-canvas.ts`, with tests) and `C4DiagramPreview.tsx`.
- **Fixtures and corpus, no network in tests:** `scripts/render-mindmap-fixtures.mjs` (pinned `@plantuml/core` in headless Chromium served from 127.0.0.1), `scripts/refresh-official-plantuml-examples.py` (developer-run; tests read committed `tests/fixtures/official-plantuml/<kind>.json`), and `apps/web/src/official-plantuml-audit.test.ts`.
- **Where a kind is wired in** (found from the C4 and mindmap PRs; line numbers approximate):
  - _Compiler-checked_ (exhaustive switches, `Record<DiagramKind, …>`): `diagram-diagnostics.ts`, `diagram-language-extensions.ts`, `diagram-tags.ts`, `diagram-keyword-repairs.ts`, `generated-source-validation.ts`, `manual-error-guidance.ts`, `HelpDialog.tsx`, `theme-preview-sources.ts`, `stage/stage-selection.ts` (`DIAGRAM_NOUN`), `semantic-symbol-provider.ts`, `use-workspace-documents.ts` (`starterSource`, `diagramKindDisplayName`), `features/ai-edits/prompt.ts`.
  - _Kind lists:_ `model.ts`, `diagram-kind.ts`, `packages/document-format/src/types.ts` and `validate.ts`, `projects/ProjectNavigator.tsx`.
  - _If/ternary chains to update by hand:_ `NewDocumentDialog.tsx`, `starter-examples.ts`, `app/StatusBar.tsx`, `app/WorkspaceDiagramPane.tsx`, `app/lazy-previews.tsx`, `app/lazy-diagram-dialogs.tsx`, `app/DiagramDialogs.tsx`, `app/DiagramInspectors.tsx`, `app/RibbonChrome.tsx`, `AddMenu.tsx`, `use-app-dialog.ts`, `app/use-app-commands.ts`, `app/build-stage-dock.ts`, `app/use-stage-selection.ts`, `app/use-diagram-outline-entries.ts`, `diagram-outline.ts`, `stage/stage-selection.ts`, `app/diagram-focus.ts`, `app/use-outline-mode-effects.ts`, `app/use-focus-restoration.ts`, `app/use-symbol-navigation.ts`, `app/build-apply-semantic-rename.ts`, `App.tsx` (imports, selection, inspector-trigger selector list, outline, editor, AI range, rename), `WorkspaceHint.tsx`, `inline-label-rename.ts`, `diagram-bulk-operations.ts`, `use-diagram-multi-selection.ts`, `diagram-brace-issues.ts`, `diagram-statement-issues.ts`, `diagram-quote-issues.ts`, `features/ai-edits/use-ai-edit-launcher.ts` (`AI_EDIT_KINDS`), `features/ai-edits/proposal-checks.ts`, `semantic-review.ts` (`buildReviewGroups`), `VersionHistoryDialog.tsx`, `projects/project-change-review.ts`, `presentation-review.ts`. `render/use-renderer.ts` sends non-native kinds to Graphviz, which is right for state.
  - _CSS:_ a new chunk `apps/web/src/styles/19-state-editing.css`, imported **last** in `styles.css` (18 is the icon picker).
  - _E2E specs that loop over kinds:_ `tests/e2e/command-coverage.spec.ts`, `tests/e2e/outline-navigation.spec.ts`.

## 2. Syntax scope

**Visually editable in the first editing slices (S3, S4):**

| Construct               | Example                                                                                       | Notes                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Simple state            | `state Idle`, `state "Waiting for review" as Waiting`, or implicit (only used in transitions) | Editing an implicit state's label adds a declaration before its first use.                                       |
| Description lines       | `Idle : waits for input`, `state Idle : text`                                                 | One multi-line field: the first description line is rewritten in place, the others removed.                      |
| Initial and final       | `[*] --> A`, `A --> [*]`                                                                      | One synthetic node per scope (top level or composite), id from scope plus `start` / `end`.                       |
| Transition              | `A --> B : evt [guard] / action`, `A -> B`, `A -left-> B`, `A -[#red,dashed]-> B`             | Label kept as text; the arrow token is preserved and only the changed part (direction, colour, style) rewritten. |
| Composite state         | `state A {` … `}`                                                                             | Open and close ranges; add a state inside; move a state in or out (S4).                                          |
| Choice, fork, join, end | `state c <<choice>>`, `<<fork>>`, `<<join>>`, `<<end>>`                                       | Added from the Insert ribbon; kind changeable in the panel.                                                      |
| Attached note           | `note left of A : text`, `note right of A` … `end note`                                       | Same model as use case notes.                                                                                    |
| Settings                | `left to right direction`, `hide empty description`, `title`                                  | Diagram settings panel.                                                                                          |

**Parsed, selectable and kept as written, but not structurally edited until S7:** concurrent regions (`--`, `||`; children get a `regionIndex`; label and description edits work; inserts go into the last region; a move across a separator is refused with a message); history `[H]`, `[H*]`, `Comp[H]` (transitions to it edit as transitions; not on the Insert ribbon); `<<entryPoint>>`, `<<exitPoint>>`, `<<inputPin>>`, `<<outputPin>>`, `<<expansionInput>>`, `<<expansionOutput>>`, `<<sdlreceive>>` (recognised, read-only).

**Preserved as written (in `unknown` or opaque, never touched):** `note on link`; floating notes (`note "x" as N1`) and `N1 .. A`; `json X { … }` states; `<style>` blocks, `skinparam` (including blocks), `!` preprocessor lines and procedures; comments; `scale`, `header`, `footer`, `legend`; per-state colour and line style (kept on update, not edited at first). Edits inside `!if`, `!procedure` or an include are refused, as for C4.

## 3. Source edit model: `packages/diagram-state`

**`model.ts`.** `StateNodeKind = "state" | "initial" | "final" | "choice" | "fork" | "join" | "end" | "history" | "deepHistory" | "entryPoint" | "exitPoint" | "pin" | "other"`.

- `StateNode`: `id`, `name`, `label?`, `alias?`, `kind`; `parentId?`, `regionIndex?`, `composite`, `implicit`; `descriptions: {text, range}[]`, `stereotype?`, `style?`; `declarationRange?`, `openRange?`, `closeRange?`, `sourceRange`.
- `StateTransition`: `id`, `from`, `to`, `fromRange`, `toRange`; `arrow` (raw token), `direction?`, `color?`, `lineStyle?`; `label?`, `labelRange?`; `scopeId?`, `index` (source order), `sourceRange`.
- `StateNote`: `id`, `text`, `placement`, `targetId`, `block`, `sourceRange`.
- `StateRegion`: `parentId`, `index`, `separator: "--" | "||"`, `range`.
- `StateDocument`: `states`, `transitions`, `notes`, `regions`, `settings {direction?, hideEmptyDescription?, title?}`, `unknown`, `diagnostics`.

**`parser.ts`.** One pass, line by line, with a one-entry cache. A scope stack for `{`/`}`; opaque blocks skipped (`<style>`, skinparam `{}`, `json {}`, `note … end note`, comments). Arrows are found by a small scanner that locates `->` / `<-` and walks back over `-`, `.` and `[…]`, never by regexes such as `[^\n]*-[^\n]*>` or `-+>` (CodeQL flags them and they are quadratic on long dash runs). Every regex is anchored and has no nested quantifiers. A name in a transition resolves to the declared state with that name anywhere in the diagram, else a new implicit node in the current scope (S0 confirmed: names are global, there is no shadowing; see the [spike](state-svg-ids-spike.md#scoping-the-answer-to-plan-section-5-item-2)). `[*]` resolves to the current scope's initial or final node by side. Diagnostics: missing `@startuml`/`@enduml`, unclosed `{`, `[*]` on both sides of one line, duplicate alias, `<<fork>>` with no outgoing transition (warning).

**`operations.ts`.** Pure `(source, document, target, input) => string` functions using `replaceRanges`, CRLF-safe, refusing with an `Error` inside preprocessor-controlled regions: `insertState`, `updateState` (only the changed declaration tokens; colours and style kept), `setStateDescription`, `deleteState(withTransitions)` (a composite with children refused unless `withContents`), `makeComposite`, `moveStateToScope` (declares an implicit state first; refuses across regions), `insertTransition` (writes `-->` in the deepest scope containing both ends, `[*]` for initial / final), `updateTransition`, `reverseTransition`, `deleteTransition`, `insertNote`, `updateNote`, `deleteNote`, `setStateSettings`, `renameState` (via `symbols.ts`). Names must match `^[\p{L}_][\p{L}\p{N}_]*$` (no dots, since SVG paths split on `.`); labels with `"` are rejected.

**`symbols.ts`.** `collectStateSymbolOccurrences(source, document)`: declaration name and alias, every transition endpoint, note targets and description-line prefixes, each with a role. Rename, find references and inline rename build on it.

## 4. Editing without code

- **New diagram:** a "State diagram" card in `NewDocumentDialog`; starter and one example in `starter-examples.ts`; blank source `@startuml\n[*] --> Idle\n@enduml`.
- **Insert ribbon and AddMenu:** State…, Composite state…, Initial state, Final state, Choice…, Fork/Join…, Transition…, Note…; dialogs in `features/state/StateDialogs.tsx` with dialog kinds `add-state-node`, `add-state-transition`, `add-state-note`; each with a "Place in" select (top level or a composite).
- **Properties panel** (`features/state/StateInspectors.tsx`): state (name, label, kind, description, parent), transition (from, to, label, direction, line style), note (text, placement), diagram settings (direction, hide empty description, title) from the Diagram settings button.
- **Canvas** (`StateDiagramPreview.tsx`, `features/state/state-canvas.ts`, `apps/web/src/state-rendered-ids.ts`): click and keyboard selection with hit layers, F2 inline rename, drag to connect, drag a transition end to reconnect, drag into or out of a composite, delete, outline and canvas selection in sync.
- **Stage:** dock items and Relate (`build-stage-dock.ts`); `state-node`, `state-transition`, `state-note` selection kinds.
- **Smaller places:** status bar "State", Help topic and shortcuts, `WorkspaceHint`, palette `edit.add-state-*`, outline entries, the inspector-trigger selector list in `App.tsx`, diagram focus and focus restoration, navigator option, theme preview source.

## 5. Unknowns and the S0 spike

The canvas needs every drawn shape to point back to a source item. State diagrams are laid out by Graphviz through the same path as use case diagrams, so `g.entity`, `g.cluster` and `g.link` are likely, but unverified. S0 renders about 25 sources with the pinned engine (no network) to `tests/fixtures/state-svg/*.{puml,svg}` and records:

1. **Simple states:** is `data-qualified-name` the name or the alias for `state "Long" as L`? Is case kept? Unicode names?
2. **Composites:** is a composite a `g.cluster`? Are children qualified (`Parent.Child`) or global? Can a child be referenced from outside its composite? (Decides the parser's name resolution.)
3. **`[*]` per scope:** generated names, and are they distinct per composite?
4. **Transitions:** `g.link` with `data-entity-1/2` (an endpoint may be a cluster); is `lnkN` order source order; are `-up->`/`-left->` stored reversed; self-transitions and parallel transitions.
5. **`data-source-line`:** does it give the user's line for links, entities and notes with no includes? 1-based? Shifted by preprocessor lines? If reliable, it beats pair order as a key.
6. **Concurrent regions:** how `--` and `||` appear.
7. **Pseudo-states:** choice, fork, join, end, history, entry and exit points, pins: class and name of each.
8. **Notes:** attached, block, floating, on link: entities, and with what names?
9. **Display options:** `hide empty description`, `left to right direction`, `!theme`, `<style>` must not change ids.
10. **Sanitiser:** the attributes survive `sanitizeSvg`.
11. **Real samples:** the official corpus (`tests/fixtures/official-plantuml/state.json`) renders, and how many shapes map.

**Outcome:** direct ids (following `c4-rendered-ids.ts`), or a fallback for shapes that lack them: `data-source-line` if item 5 holds, else text inside a `g.entity`. Written up in `docs/state-svg-ids-spike.md`, with a gate for S3.

## 6. Slices

S ≈ days, M ≈ 1–3 weeks. One PR each.

| Slice                                                | Delivers                                                                                                                                                                                                                                                    | Size | Acceptance                                                                                                                                                                                       |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **S0. Spike** (done 2026-11-30)                      | Fixtures, `state-rendered-ids.ts` with a unit test, the spike doc, `state.json` corpus                                                                                                                                                                      | S    | Every state, composite, pseudo-state, transition and note in the fixtures maps to a source item (unit). An e2e test clicks a real shape and gets its name, on all three browsers.                |
| **S1. Source edit package** (done 2026-11-30)        | `packages/diagram-state` (model, parser, symbols, operations) with unit tests; a corpus audit test                                                                                                                                                          | M    | Every corpus example parses with zero errors, its `unknown` list snapshotted. Each operation's fixture edits change only the expected lines, CRLF included. Parse and reprint is byte-identical. |
| **S2. Kind plumbing, source-only** (done 2026-11-30) | `"state"` in `DiagramKind`, document format and detection; chooser, starter, example, CodeMirror mode and completions, diagnostics and quick fixes, status bar, Help, theme preview, outline, render-only `StateDiagramPreview`; training lesson 15 updated | M    | A pasted state diagram opens as State, never as Sequence or Gantt. Detection over every other official corpus is unchanged (new test). `tests/e2e/state-source.spec.ts` passes.                  |
| **S3. Select, inspect, add** (done 2026-11-30)       | `features/state/` controller, actions, forms, dialogs, inspectors; Insert ribbon and AddMenu; canvas click and keyboard selection; outline sync; settings panel; CSS chunk                                                                                  | M    | A user builds the starter without typing source; `tests/e2e/editor-state.spec.ts` checks the exact source after each step and that undo restores it.                                             |
| **S4. Canvas gestures and Stage**                    | Connect, reconnect, move into and out of a composite, F2 rename, delete, Stage dock and selection                                                                                                                                                           | M    | E2E: each gesture changes only the expected lines; Stage selects and relates; all three browsers.                                                                                                |
| **S5. Editor parity**                                | Rename and references, inline label rename, bulk operations, quote / brace / statement issues, AI edit checks, palette, workspace hint, focus restoration, navigator filter, coverage specs                                                                 | M    | `editor-state-parity.spec.ts` passes; `command-coverage` and `outline-navigation` include State.                                                                                                 |
| **S6. Semantic review**                              | `state-review.ts`, the `state` branch of `buildReviewGroups`, version history defaulting to the semantic view                                                                                                                                               | S–M  | Known fixture edits give the expected groups; `state-semantic-review.spec.ts` passes.                                                                                                            |
| **S7. Regions and history**                          | Add or remove a concurrent region, move between regions, add history, entry and exit points                                                                                                                                                                 | M    | Region fixtures keep their separators; e2e adds a state to region 2 and moves it.                                                                                                                |

S1 notes: the package has no print step, so "parse and reprint is byte-identical" is tested as "every no-op operation returns the source unchanged" (LF and CRLF, over all 36 fixtures); the 45 corpus examples parse with zero errors. A one-dash arrow (`->`) refuses a direction or style change, because attaching one would add a dash and change the length (decision Q4). Moves out of a composite that has concurrent regions are refused until S7. Declarations written as `state A.X` are parsed (corpus example 5) but cannot be moved.

S2 notes: detection is `hasStateTransitionSignal` (a line scan: `[*]` at the start of a line followed by an arrow character, or after text that ends in `>`, `-` or `.`) and, weaker, a case-insensitive `state <name>` line when no class, component or use case declaration matches. Q1 is `reclassifyStoredKind` in `diagram-kind.ts`, used by `normalizeDiagramKind` (session restore), by opening a `.pumlu` file and by embedded project members: a stored `sequence` or `gantt` becomes `state` only when the strong signal is present. All 45 state corpus examples detect as State and no example of the other eight corpora does. State is source-only: Insert shows one disabled item, Diagram settings is hidden, there are no palette commands, the outline reveals source lines (target `state-object`), and the preview only zooms and fits. `kind-loop` e2e specs (`command-coverage`, `outline-navigation`) have no per-kind loop to join, so State is covered by `state-source.spec.ts` instead. `workspace-backup.ts` now accepts `c4` and `state` documents.

S3 notes: a state diagram is edited through `features/state/` (a copy of the C4 folder's shape: controller, actions, forms, dialogs, inspectors, `state-canvas.ts`), with the shared inspector fields moved to `apps/web/src/InspectorFields.tsx`. Selection keys are `state:ID`, `transition:ID` (the parser's `transition-N`), `note:ID` and `shape:N` for a shape the source doesn't match; they are the value of `data-state-object-id` on the hit layers and the id of the outline entries (`state-object` targets). The canvas maps drawn shapes to source items once per render, in the order the spike set: the qualified name (checked against the composites the parser put the state in) for ASCII names, else the source line; transitions and notes by `data-source-line` (counted from the `@startuml` line; a block note is one line below its statement); `[*]` by scope and region; bare states under `hide empty description` by their drawn text, then by order. Fork and join bars, history, entry and exit points and pins are drawn without a handle, so they are selectable but read-only (an explanation panel); the transitions to and from them are fully editable. If the drawn links and the parser's transitions differ in number (`!include`, `!procedure`), every transition is read-only. Insert has State…, Composite state…, Initial state, Final state, Choice…, Fork/Join…, Transition… and Note…; Initial and Final open the transition dialog with `[*]` preselected. The "Place in" select of the node dialog names the composite to write the state in; on the transition and note dialogs it narrows the choosable ends to one scope (the line is always written in the deepest scope that holds both ends). The initial and final states have no declaration, so they are shown as read-only selections. Palette commands are `edit.add-state-*`; Diagram settings edits direction, `hide empty description` and title. Not in S3: drag to connect or reconnect, drag into a composite, F2 rename, delete by key, Stage (S4), rename and references, bulk edits, issues checks and AI (S5, later).

**Order:** S0 → S1 → S2. S3 needs S0 and S1. S4 and S5 can run in parallel (they share only `App.tsx` wiring). S6 any time after S1. S7 last and optional.

## 7. Decisions recommended, and open questions

1. **Kind id `"state"`, display name "State".**
2. **A package shaped like `diagram-usecase` / `diagram-c4`**, not a `DiagramAdapter` like mindmap: the operations are graph edits, not tree edits.
3. **Detection order: C4, then state, then activity**, with two anchored, line-scanned rules: a strong signal (a transition with `[*]` on either side) and a weaker one (`state <name>` declarations, accepted only when no class, component or use case declaration matches, so a class field such as `state : String` doesn't count).
4. **Drawn transitions are written `-->` with no direction keyword**; layout stays the engine's (as C4 decision 3). Direction is an explicit field.
5. **Descriptions edit as one field**; scattered `X : text` lines merge at the first one, and the panel says so.
6. **Moves across concurrent regions are refused** until S7.
7. **Training lesson 15 gets another preserved-syntax example** in S2.

**Open questions for the owner:**

- **Q1. Reclassify saved documents?** State diagrams saved earlier were stored as `sequence` or `gantt`, and the stored kind wins. Reclassify on load when the strong `[*]` signal is present? _Recommended: yes, only for that signal._
- **Q2. AI edits:** add `"state"` to `AI_EDIT_KINDS` in S5, or a later PR as C4 did (#177)? _Recommended: a later PR._
- **Q3. Wait for user signals (M5)?** If so, S0 and S1 can still land; they add no UI.
- **Q4. Arrow length (`->` vs `-->`) editable?** It changes the layout rank. _Recommended: no, keep the arrow as written._

**Owner decisions, 2026-11-30:**

- **Q1: yes.** Reclassify saved documents on load only when the `[*]` transition signal is present.
- **Q2:** AI edits for State come in a later PR, as C4 did (#177), not in S5.
- **Q3:** build now rather than waiting for user signals (M5).
- **Q4:** arrow length is not editable; arrows are kept as written and only the changed part (direction, colour, style) is rewritten.

## 8. Out of scope

Timing diagrams; SDL-only shapes beyond read-only display; `json` state editing; `note on link` editing; layout hints or hidden links for drags; generating state diagrams from code or other diagrams; editing inside `!procedure`, `!if` or included files; any change to the renderer, sandbox, CSP, sanitiser or include blocking.

## 9. How to know it works

- Each official state example opens as State, renders, and every shape with a source item can be selected.
- The starter can be rebuilt from a blank state diagram using only the ribbon, dialogs, canvas and properties panel.
- Every e2e edit asserts the exact source; undo restores it byte for byte.
- No other kind's detection changes (corpus regression test).
- The kind-loop coverage specs include State and pass on Chromium, Firefox and WebKit.
- CodeQL is clean, and no test touches the network.
