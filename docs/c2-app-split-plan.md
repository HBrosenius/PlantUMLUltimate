# C2 plan: splitting `App`

Design step for audit item C2 in `docs/improvement-audit-2026-12-19.md`, plus the first extraction (step 1, done in this PR).
Line numbers are from `apps/web/src/App.tsx` after step 1 (2,745 lines; it was 2,782 on main at 0e42f5c3, so the audit's "2,627" is out of date).
"Inferred" marks anything read from names rather than traced.

## 1. What `App` holds today

The component body is lines 158-2745. The hook calls run to line 1988 (the `if (!hydrated)` early return), then `buildSourceEditor` and the JSX.

Counts in the file: 46 `useState`, 7 `useRef(`, 19 `useEffect`, 30 `useCallback`, 12 `useMemo`, about 87 `const x = useY(...)` calls (the audit's 52 and 22 were before the D5 slices).

| Region                    | Lines (about) | What is there                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Imports, lazy features    | 1-157         | 157 lines of imports and `lazyFeature` declarations                                                                                                                                                                                                                                                   |
| Dialog and panel flags    | 159-185       | 8 open flags for Git/open dialogs, `openLink`, presentation, starter draft, closed-day focus, 5 outline `useState`s with a `matchMedia` effect                                                                                                                                                        |
| View mode, tasks, mobile  | 190-218       | now `useViewModeState` (step 1)                                                                                                                                                                                                                                                                       |
| Selection and controllers | 219-300       | `useDiagramSelection`, `useGanttController`, `useAppDialog`, then 12 source-editor `useState`s (symbol, rename, menus, repair request, selection request, stage flags, repair filter plus its effect, repair host)                                                                                    |
| Settings, tab, file refs  | 300-400       | settings and project-navigator flags, 3 file-handle `Map` refs, focus refs, `useWorkspaceLayout`, `usePwa`, collaboration refs                                                                                                                                                                        |
| Document model            | 400-615       | `useActiveDocumentModel`, `useSymbolNavigation`, WBS controller and selection, Mindmap/State selection, WBS-Gantt sync                                                                                                                                                                                |
| Per-kind controllers      | 616-760       | Activity, Class, Sequence, Use case controllers, `preservedSyntaxFor`, diagnostics memos, `useGanttWorkspaceModel`                                                                                                                                                                                    |
| Reports, tabs, inspectors | 760-1045      | reports flags, inspector settings, include and byte memos, 5 effects, `useDocumentTabs`, `dismiss*Inspectors`, `openTasksView`, one big outside-click effect (about 40 lines)                                                                                                                         |
| Commands and project      | 1045-1400     | outline entries, `update`, `useSourceCommands`, Gantt schedule commit, reset selection, project state, include environment, WBS project rename (about 60 lines), snapshot flag, export actions                                                                                                        |
| Per-kind workspace hooks  | 1397-1550     | `useWbsWorkspace`, `useMindmapEditor`, `useStateEditor`, `useUseCaseWorkspace`, `useClassWorkspace`, `useActivityWorkspace`, `useSequenceWorkspace`, `useGanttWorkspace`; outline reveal                                                                                                              |
| AI, commands, shortcuts   | 1550-1730     | `useAiRangeActions`, `useAppCommands` (about 65 lines of args), `useGlobalShortcuts`, `useFocusRestoration` (about 90 lines with Git-link helpers)                                                                                                                                                    |
| Late state                | 1730-1990     | `useDialogKinds`, multi-select, inline rename, stage selection, preview SVG, linked-diagram summary, outline-mode effects, presentation data                                                                                                                                                          |
| `buildSourceEditor` call  | 1991-2100     | about 110 lines of argument plumbing; reads about 50 `App` values (the cause of the audit's "WorkspaceMain unmemoised")                                                                                                                                                                               |
| JSX                       | 2101-2745     | `InspectorWorkspace` wrapping `RibbonChrome` (2170), `NavigationChrome` (2252), `WorkspaceMain` (2297), `StatusBar` (2392), `DiagramDialogs` (2434), `DocumentDialogs` (2533), `DiagramInspectors` (2609), `GanttSideInspectors` (2631), `AppOverlays` (2671). About 645 lines, nearly all prop lists |

Two constraints from `.trail/learnings` bound every step:

- 10 Nov: code that closes over values declared later (`update`, `commitGeneratedSource`) cannot move into an early hook without reordering declarations, and reordering changes effect order. Move only groups whose inputs are declared above them, or move the group together with its consumers.
- 17 Dec: App's first-render hooks cost about 5 ms; do not defer or gate them. This is about structure, not speed.

## 2. Proposed extractions

| #   | Extraction                                                                                                                                                                                       | Files                                                                                        | Risk                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | `useViewModeState`: view mode, Gantt task view, task table, phone work list (done here, about 37 lines out)                                                                                      | `app/use-view-mode-state.ts`                                                                 | Low. All inputs are declared before it. Hook order is unchanged.                                                                                                |
| B   | `useSourceEditorState`: symbol, rename, symbol and class-member menus, reference symbol, repair request, selection request, repair filter and host (about 45 lines of state, 1 effect)           | `app/use-source-editor-state.ts`; consumers `use-symbol-navigation`, `build-source-editor`   | Medium. 12 setters are used in many handlers. Return one memoised object so `buildSourceEditor` and `WorkspaceMain` get stable props.                           |
| C   | `useDialogFlags`: the 8 Git/open flags, `openLink`, presentation (with its return-focus ref), settings flags, reports flags, snapshot flag, jira-link task id; returns flags plus stable openers | `app/use-dialog-flags.ts`; consumers `DiagramDialogs`, `DocumentDialogs`, `use-app-commands` | Low to medium. Many scattered `useState`s, some declared far apart (reports at 783, snapshot at 1386); gather them without moving earlier than their first use. |
| D   | `useOutlineState`: outline mode, wide-screen query, matches, reveal, and the `OutlineReveal` wiring (1559-1585)                                                                                  | `app/use-outline-state.ts`; `use-outline-mode-effects`, `use-diagram-outline-entries`        | Medium. The reveal hook consumes `update` and selection setters declared late, so it may have to stay.                                                          |
| E   | `useInspectorDismissal`: `dismissPropertyInspectors`, `dismissAllInspectors`, `prepareUtilityPanel`, `openTasksView` and the outside-click effect (about 190 lines, 871-1060)                    | `app/use-inspector-dismissal.ts`                                                             | Medium. It reads about 25 flags from many kinds; wait for B and C so the inputs shrink to a few objects.                                                        |
| F   | Move `mapWbsProjectEdit` / `mapProjectRename` and `openProjectWbsNode` into `use-project-state` or a sibling hook (about 90 lines)                                                               | `app/use-project-state.ts`                                                                   | Medium. Touches Project WBS links; the e2e specs for them exist.                                                                                                |
| G   | Make `buildSourceEditor` take the grouped objects from B plus per-kind workspace values (D5 pattern), and memoise `WorkspaceMain`                                                                | `build-source-editor.tsx`, `WorkspaceMain.tsx`                                               | High. This is the audit's main goal. Needs B first and a re-render test.                                                                                        |
| H   | Split the JSX props: build each chrome's prop object in a `buildXProps` helper next to the component (RibbonChrome, DiagramDialogs, DocumentDialogs), as D5 did for the per-kind values          | `app/*` chrome components                                                                    | Low per piece, large in total (about 600 lines of JSX props can drop to under 200).                                                                             |

Not proposed: `<Kind>Workspace` components (ruled out in the audit) and lazy-loading the task inspector (ruled out 1 December).

## 3. PR sequence

Each PR keeps behaviour identical, lowers the `App` budget in `scripts/check-file-size.mjs`, and gets `npm run validate` plus the specs that touch what moved on all 3 browsers.

1. Step A: `useViewModeState` (this PR). 2,782 to 2,745.
2. Step B: `useSourceEditorState`, returning one memoised value. Target about 2,700.
3. Step C: `useDialogFlags`. Target about 2,650.
4. Step G part 1: `buildSourceEditor` reads the B object; `WorkspaceMain` gets `React.memo` once its props are stable. Check re-renders with a unit test that counts renders on cursor movement.
5. Step E: `useInspectorDismissal` (done). `app/use-inspector-dismissal.ts` exports `useInspectorDismissal` (dismiss, `prepareUtilityPanel`, `openTasksView`) and `useInspectorOutsideClick` (`dismissAllInspectors` plus the click listener; split because the project-inspector setter comes from `useSidePanelState`, which needs `prepareUtilityPanel`). `App` 2,684 to 2,606 lines.
   5b. Kind selection state (done). `app/use-kind-selections.ts` derives `open` (memoised `KindOpenState` for the outside-click listener) and `propertySelection` from the per-kind controllers; `useInspectorOutsideClick` takes it instead of 17 loose values. It does not own the state: each setter lives in its controller, bound to document parsing and reveal callbacks. `App` 2,606 to 2576 lines.
   5b. Kind selection state (done). `app/use-kind-selections.ts` derives `open` (a memoised `KindOpenState` for the outside-click listener) and `propertySelection` from the per-kind controllers; `useInspectorOutsideClick` takes it instead of 17 loose values. It does not own the state: each setter lives in its controller, bound to document parsing and reveal callbacks. `App` 2,606 to 2,575 lines.
6. Step F: project WBS mapping out of `App` (done). `app/use-project-wbs-mapping.ts` owns `mapProjectRename`, `mapWbsProjectEdit` and `openProjectWbsNode` (all `useCallback`, so `mapWbsProjectEdit` is now stable too). `App` 2,575 to 2,510 lines; the 2,350 target was optimistic because the call still needs 11 lines of grouped inputs.
7. Step D: outline state (only if the ordering constraint allows it).
8. Step H in three PRs, one per chrome component. Target about 1,800, the audit's goal.
   8a. Step H part 1: `DocumentDialogs` props (done). `app/document-dialogs-props.ts` exports `buildDocumentDialogsProps`, a pure function that takes the whole return values of `useDocumentVersions`, `useDocumentFiles`, `useCollaborationLifecycle`, `useProjectState` and `useDialogFlags` plus four small literal groups, and returns the 74 props member by member (identities kept, so `memoStable` skips as before). `App` 2,510 to 2,449 lines (about 30 from the JSX, 30 from loose destructured names that only the dialogs used); the saving is small because the literal groups still name 25 values.
   8b. Step H part 2: `DiagramDialogs` props (done). `app/diagram-dialogs-props.ts` exports `buildDiagramDialogsProps`, a pure function over the whole return values of `useDocumentFiles`, `useCollaborationLifecycle`, `useProjectState`, `useDialogFlags` and `useDialogKinds` plus literal groups for the editors, outline and linked-document values; it returns the 77 props member by member (identities kept for `memoStable`; only the two settings shortcuts are created there). `App` 2,449 to 2,408 lines. Part 3 (8c) is the remaining chrome component, `RibbonChrome`.
   8c. Step H part 3: `RibbonChrome` props (done). `app/ribbon-chrome-props.ts` exports `buildRibbonChromeProps`, a pure function over the whole return values of `useExportActions`, `useDocumentVersions`, `useDocumentFiles`, `useCollaborationLifecycle`, `useProjectState` and `useDialogFlags`, a small `git` group and the three kind selections; it returns the 80 props member by member and creates nothing itself, so every identity is the one `App` has. `RibbonChrome` is not memoised (it re-renders with `App`, as before); the menus inside it keep their own `useStableHandlers`. `App` 2,408 to 2,373 lines; naming the `useExportActions` result added one line, and five destructured names that only the ribbon used went away.

## 4. What C1 PR 7 needs

C1 PR 7 (outline, selection, editor wiring; inventory rows 36-40 and 49) edits `build-source-editor.tsx:239-281`, `use-diagram-outline-entries.ts`, `use-stage-selection.ts` and the `App` plumbing for them. It needs:

- **Step B** (`useSourceEditorState`), so the per-kind editor wiring in `build-source-editor` reads one state object instead of 12 loose values. This is the blocker.
- **Step 4 (G part 1)**, so the kind descriptor's `editorWiring(ctx)` receives the same memoised object and `WorkspaceMain` can stay memoised.
- Step D is helpful (the outline switch would move behind the registry from a smaller call site) but not required.

Steps A, C, E, F and H are independent of C1 and can run in parallel with PRs 1-6 of C1. Steps 2 and 4 of the sequence above should be merged before C1 PR 7 starts, and the budget lowering in `check-file-size.mjs` will conflict across PRs, so land them one at a time.

## 5. Decisions (owner, 20 December 2026)

1. One memoised object per state group (B, G). Move to a `useSyncExternalStore` store only if the render-count test in step 4 shows `App` re-rendering too often for editor-state changes.
2. The project WBS mapping (F) gets its own hook file. `use-project-state` does not grow.
3. Under 1,800 lines stays the target. Measure progress per step, since about 650 lines are JSX props that only step H removes.
4. This plan runs in parallel with C1 PR 2. A conflict on adjacent budget lines in `scripts/check-file-size.mjs` is resolved at merge time.

## 6. Re-measure (22 December 2026)

`App.tsx` is 2,373 lines after step 8c (the budget in `scripts/check-file-size.mjs` is 2,373). `trail skeleton` was stale for this file (it indexed an older `App`), so the ranges below come from a scan of the current file. `function App` runs L157 to L2373.

| Block                                                                                        | Lines                      | Size          |
| -------------------------------------------------------------------------------------------- | -------------------------- | ------------- |
| `return (` JSX, the whole render                                                             | L1833-2373                 | 541           |
| of which `WorkspaceMain` props                                                               | L1997-2091                 | 95            |
| `AppOverlays` props                                                                          | L2299-2373                 | 75            |
| `DiagramDialogs` (builder call, mostly the literal groups)                                   | L2134-2196                 | 63            |
| `RibbonChrome` (builder call)                                                                | L1902-1951                 | 50            |
| `NavigationChrome` props                                                                     | L1952-1996                 | 45            |
| `StatusBar` props                                                                            | L2092-2133                 | 42            |
| `DocumentDialogs` (builder call), `GanttSideInspectors` props                                | L2197-2236, 2259-2298      | 40 each       |
| `useAppCommands` plus the Git openers above it                                               | L1369-1459                 | 91            |
| `useStageSelection` call                                                                     | L1589-1648                 | 60            |
| `useAiRangeActions` call                                                                     | L1313-1358                 | 46            |
| `useSourceEditorRenderer` call, `stageDockActions` / `stageAddItems`                         | L1726-1768, 1788-1832      | 43, 45        |
| `useLinkedDiagramSummary` call                                                               | L1660-1691                 | 32            |
| Destructures of `useViewModeState`, `useSourceAnalysis` (parse state), `useSymbolNavigation` | L185-215, 363-395, 521-552 | about 30 each |

About 540 lines are the render. The other 1,675 or so (L157-1832) are hook calls, callbacks and effects, mostly small (35 `useCallback`/`useMemo` blocks and 15 top-level effects at 3 to 25 lines each).

Proposed next extractions, in the order I would take them (saving is an estimate of lines removed from `App`; the target stays under 1,800, so about 575 lines are needed):

1. `buildWorkspaceMainProps` (same pattern as H): group the per-kind editors, the file, project, collaboration and dialog-flag hook results into the builder's inputs. About 95 lines of props become about 45. Saves about 50. Risk: low to medium. `WorkspaceMain` is the audit's main goal (step G); do the props builder first, since it makes the later memoisation a one-file change, and add the render-count test from section 5 decision 1 with it.
2. `buildAppOverlaysProps`, `buildNavigationChromeProps` and `buildStatusBarProps` (three small builders in one PR). 75, 45 and 42 lines of props shrink by about 40% each, so about 65 lines. Risk: low. `AppOverlays` has the most per-kind values; keep identities as in H.
3. Move the three Git open/propose callbacks into `useDialogFlags` (they are `useCallback(() => setX(true), [])` and only wrap setters it owns), and fold `useAppCommands`' 65-line argument list into grouped inputs (`files`, `export`, `flags`, `selections`, like the builders). Saves about 45 lines, and removes the missing-dependency lint warnings at the Git callbacks. Risk: low; the command-coverage spec guards it.
4. Step E, `useInspectorDismissal` (dismiss functions and the outside-click effect, now about 190 lines between L871 and L1060 by the plan's numbering, re-measure before starting). Saves about 150 if it moves whole. Risk: medium. It reads about 25 flags from many kinds, so do it after items 1 to 3 and pass `useKindSelections`' `open` object and `useDialogFlags` whole. This is the single biggest remaining hook block.
5. Gather the stage code (`useStageSelection` 60 lines, `stageDockActions` / `stageAddItems` 45, and the stage props in `WorkspaceMain`) into one `useStageChrome` hook that returns the selection, dock actions, add items and lens focus ref. Saves about 100 lines. Risk: medium: the stage specs (stage-mode, presentation) cover it, but the hook consumes late-declared values (`commands`, `renderSourceEditor`), so it can only be called after them.

Together these account for about 410 lines (2,373 to roughly 1,960). Reaching under 1,800 also needs step B (`useSourceEditorState`, about 45 lines of state) and step D (outline state, about 30 lines), or a second pass on the per-kind destructures at L185, L363 and L521, which return 20 to 40 names each and could be passed on as whole objects (about 60 lines, low risk, but every consumer's props change). Measurement and proposal only; none of this is implemented in this step.
