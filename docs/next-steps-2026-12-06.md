# What to do next — review of 2026-12-06

> **Superseded on 2026-12-08 by [next-steps-2026-12-08.md](next-steps-2026-12-08.md).** Kept for history.

Baseline: `main` at `60a34ae`, one day after [the 5 Dec review](next-steps-2026-12-05.md), which this replaces. 1.1.0 is being cut in a separate pull request and is not touched here. Status: proposal for review. Nothing here is implemented.

## How this was put together

- Read the 5 Dec and 20 Nov reviews, `AGENTS.md`, `.trail/learnings/`, the open pull requests (#249 and #251) and the recent merged ones.
- Ran the dev build in Chromium from a clean worktree (port 5291) with throwaway Playwright scripts (not committed). Walked: the chooser and all ten starters (created each, read status bar and console), all 18 chooser examples (each creates cleanly and says "No issues"), a Class selection and its inspector, the command palette (47 commands on a Class diagram), Settings, "Ask AI to change the selection…" with no key (it opens Settings, as designed), a broken line on Sequence and the Issues panel, **File → Version history** after adding one element to each of the ten kinds, and a 390×844 phone viewport (three kinds, view modes, the Class inspector, horizontal overflow check). All outbound network was blocked in the AI run. No console errors or warnings in any run.
- Read code for hotspots (file sizes, the per-kind lists in `App.tsx`, `build-source-editor.tsx`, `VersionHistoryDialog.tsx`, `project-change-review.ts`, `semantic-review.ts`, `use-ai-edit-launcher.ts`), ran `npm run build` and `check-bundle-size`, and read CI history with `gh run list` and `gh run view --log-failed` for the last 100 runs of `ci.yml`.

**Not done:** I did not run the unit or e2e suites, a real AI request, collaboration, Jira, GitHub or GitLab, Stage (decided: no more investment), or gesture editing on canvases. I did not review #249 or #251. Screenshots stayed in a scratch folder.

## Summary

1. **The review half of B8 is built for every kind, but the Version history dialog only opens in Review mode for four of them.** Sequence, Gantt, C4 and State open on the change groups; WBS, Mindmap, Class, Use Case, Activity and Component open on the raw Source diff, so the work from M6 and B8 sits one click away and the project-level review (`project-change-review.ts`) skips it for Mindmap, WBS, Class, Use Case and Activity. This is the one clear bug I found (item 1).
2. **CI is mostly green but only because of the retry.** Of the last 100 `ci.yml` runs, 63 passed, 28 were cancelled (superseded pushes) and 7 failed. Four of the seven failures were Firefox: `gantt-conflict-fixes` (three times) and the WBS drag tests (twice). Green runs still contain flaky tests: in the logs of the last eight green runs the WBS "reorders a WBS branch…" drag test appears most often, then the other WBS drag test, the WebKit touchpad test and Gantt drag tests (item 2). The count is of log lines, so read it as a ranking, not a rate.
3. **The main chunk has 3.6 KiB of headroom** (381.4 of 385 KiB gzip, measured with `npm run build`). #251 will spend some of it (item 3).
4. **Per-kind wiring has become a set of hand-written lists that drift.** The Version history default, the project review default, the symbol-rename list (written out twice in `build-source-editor.tsx`), `AI_EDIT_KINDS` and the "can change Sequence, Gantt, C4…" message each name kinds separately, and `buildReviewGroups` is a 427-line function with a nested ternary over ten kinds. Item 1 is a symptom; item 4 is the cure.
5. **Documentation drifted again, slightly.** `README.md:369` says semantic review covers "Gantt and Sequence", and `README.md:166` lists five kinds for AI edits; `docs/semantic-review.md` is correct.

## Since 5 Dec

All the 5 Dec items shipped: E11–E17 (the "No issues" label, phone tab strip, docs catch-up, inspector note, relative Gantt examples, scratch ignores), M6 (tree review for Mindmap and WBS), M7 (AI edits for WBS), E5 (richer Gantt starter), B8 review groups for Class, Use Case and Activity, AI edits for Class, the polish pass (#246) and highlighting both ends of a changed relationship (#250). Re-checked this time: the phone "+" button now stays on screen (x=354 of 390 with three tabs), and all ten starters and 18 examples create with "No issues". In flight: #251 (AI edits for Use Case and Activity, the last B8 piece) and #249 (a test that pins WBS direction lines as flagged).

## Needs your decision

These wait on the owner and are not recommendations.

1. **WBS ↔ Mindmap conversion (Mindmap plan Q5, open since 30 Oct).** The two share marker syntax and `packages/diagram-tree`, so a "Convert to Mindmap/WBS" command is cheap and WBS → Gantt conversion already exists as precedent. The trade-off: WBS has things Mindmap does not (Gantt links, direction markers PlantUML rejects in WBS, per-node colours) and Mindmap has side placement WBS handles differently, so a conversion must say what it drops. It is only worth building if you actually move work between the two.
2. **`codex/plantuml-film`** (24 Sep, one commit, no pull request). It adds `promo/film/` with an `.mp4`, two `.wav` files and an `.mp3`, about 35 MB of binaries. Keep it (it is the only copy outside your machine), move the media somewhere that is not Git history, or delete the branch. Merging it would grow every clone by 35 MB.
3. **GitLab L0 on a real server.** GitLab support (open, propose, new file) and the CI template are tested against mocked HTTP only. L0 means one afternoon on gitlab.com or a self-managed instance to check CORS, the stale-guard error text and the empty-project commit, then the merge request note script. Until then the README says "tested against mocked HTTP only", which is honest but leaves a feature that may not work against the real thing.
4. **Publishing B6.** `@plantuml-ultimate/cli` is `private: true` and the reusable review action needs its npm and GitHub organisations. Publishing makes the CLI and the pull request comment usable by anyone, and commits you to support and a version policy; not publishing keeps it a feature you use yourself from the repository.

## Ranked items

Value is for a daily single user. Effort: **S** hours, **M** a day or two, **L** longer.

### 1. Open Version history on the review groups for every kind that has them — value: high, effort: S

**Progress (done):** `hasSemanticReview(kind)` is exported from `packages/review-core` (a switch, no default, so a new `DiagramKind` fails to compile) and now drives both the dialog's initial view and `project-change-review.ts`. `apply-selected.test.ts` iterates every `DiagramKind` and checks that Apply selected on a chosen subset of groups is correct for Class, Use Case, Activity, Mindmap and WBS; `editor-class.spec.ts` opens Version history on a Class diagram and expects the Review view without clicking it. The Apply check found nothing unsafe: partial applies leave unchosen lines untouched, and the dialog already validates the reviewed source before enabling Apply.

**What:** one shared "this kind has semantic review" answer, used by the dialog's initial mode and by project change review.

**Evidence:** `VersionHistoryDialog.tsx:90-94` picks `"semantic"` only for `sequence`, `gantt`, `c4` and `state`. `project-change-review.ts:88-94` lists gantt, sequence, component, c4 and state. `buildReviewGroups` handles all ten. Observed: after adding one element to each kind and opening File → Version history, WBS ("Add \"Extra item\""), Activity ("Add action `Extra step`"), Use Case ("Add actor `Zed`"), Class ("Add class `Zed`") and Mindmap ("Add \"Extra\"") all had a correct group, but the dialog opened on the Source diff with a one-line "Add class `Zed`" caption squeezed beside the navigation buttons. The user has to know to click Review.

**First slice:** export `hasSemanticReview(kind)` from `packages/review-core` (true for all ten kinds today), use it in both places, and add a unit test that iterates `DiagramKind` so a new kind cannot be forgotten. Check that "Apply selected" is safe for Class, Use Case, Activity, Mindmap and WBS groups before they become the default view (I did not test applying; the `confirmed` versus `probable` confidence rules should already cover it, but this was only read, not run).

### 2. Stabilise the WBS drag and Firefox/WebKit e2e tests, and show flaky tests in the CI summary — value: high, effort: S

**What:** fix the repeat offenders and stop the single retry from hiding them.

**Evidence:** failed runs from `gh run view --log-failed`: `gantt-conflict-fixes` "distinguishes task and milestone slack units on a closed weekend" (Firefox, three runs), `editor-wbs` "reorders a WBS branch…" and "moves a WBS branch to the left…" (Firefox, two runs), `seo.spec` (once; that one was a real failure, a new guide example changed the count of `pre code` from 4 to 6). `playwright.config.ts` sets `retries: 1` on CI, so most flakes pass on retry and are invisible. The learning `2026-12-03-hovering-a-bar-right-after-a-henrik.md` describes the likely cause class: the old SVG stays on screen while the next render runs, so a bounding box or hover taken right after a source change hits stale geometry. The two WBS tests take `boundingBox()` of `.wbs-node-hit` right after `setSource`; whether they hit exactly this is **a guess** that I have not reproduced.

**First slice:** in `editor-wbs.spec.ts` wait until the node ids and hit areas belong to the new render before measuring (as the learning suggests, for example by waiting on a `data-` attribute that only the new SVG has), run the two tests 20 times on Firefox with `--repeat-each`, and write a learning if the cause differs. Second PR: a CI step that reads the Playwright JSON report and writes the flaky test names to the job summary, so the next review has real numbers.

### 3. Get headroom in the main chunk before #251 lands — value: medium, effort: S–M

**What:** 3.6 KiB gzip of budget is about one more diagram kind's review code. The next feature will trip `check:bundle-size`.

**Evidence:** `npm run build` then `node scripts/check-bundle-size.mjs`: `index-*.js` 1249.3 KiB raw, 381.4 KiB gzip (budget 385). The previews and several panels are lazy (`lazy-previews.tsx`, `lazy-diagram-dialogs.tsx`), but the review builders (`class-review.ts` 1197 lines, `semantic-review.ts` 1144, plus the state, tree, use case and activity reviews) and `proposal-checks.ts` are imported by code that runs on the first screen; whether they end up in the main chunk I did not check (**guess**: `buildReviewGroups` is used only by Version history, project review and AI proposals, all of which are opened on demand).

**First slice:** list what is in the main chunk (a one-off `rollup-plugin-visualizer` or `vite build --sourcemap` plus `source-map-explorer`, not committed), pick the three biggest on-demand modules and load them with `import()` from the dialogs that use them. Re-run `check-bundle-size` and record the new headroom. Raising the 385 KiB budget should be the last resort.

**Progress (done):** the guess was wrong. A one-off source-map breakdown of the main chunk showed that none of the review builders or `proposal-checks.ts` are in it (their dialogs were already lazy). The largest on-demand modules that were eager were the snapshot page template (`snapshot-html.ts`, now loaded with `import()` when a snapshot is exported) and `NewDocumentDialog.tsx` (now a lazy dialog; its logo moved to `PlantUmlUltimateLogo.tsx` so Settings does not pull the chooser in). Main chunk 381.6 → 370.7 KiB gzip (1250.0 → 1214.1 KiB raw), 14.3 KiB of headroom; the budget is unchanged. Next candidates if needed: the Git host clients (`github-client.ts`, `gitlab-client.ts`, ~19 KiB minified, reached through `git-hosts.ts`).

### 4. One capability table per diagram kind, and a table-driven smoke spec — value: medium–high, effort: M

**What:** replace the hand-written kind lists with one record per `DiagramKind` (`review`, `aiEdit`, `symbolRename`, …) next to `diagram-kind.ts`, derive the lists and messages from it, and add one spec that loops over the ten kinds.

**Evidence:** the lists named in the summary; `use-ai-edit-launcher.ts` hardcodes "can change Sequence, Gantt, C4, State, Mindmap, WBS and Class diagrams for now" (already wrong once #251 merges); `build-source-editor.tsx:221-232` and `:235-246` repeat the same ten-kind condition; `App.tsx` has 36 mentions of the newer kinds and 11 `kind === "…"` branches; `buildReviewGroups` (`semantic-review.ts:649-1076`) is one function. There is no e2e that opens Version history for Use Case, Activity, Mindmap, WBS or Component (a search of `tests/e2e` for "Version history" finds Sequence, Gantt, C4, State and Class specs only), which is why item 1 went unseen.

**First slice:** the table and the derived message, plus a spec that for each kind creates the starter, adds one element, opens Version history and expects the first group not to be "Unclassified source change". Leave the `buildReviewGroups` split (one strategy object per kind, as `state-review.ts` and `tree-review.ts` already are) to a second PR.

**Progress (first slice done, based on #254):** `packages/review-core/src/diagram-capabilities.ts` holds one row per `DiagramKind` (`label`, `semanticReview`, `aiEdit`, `symbolRename`) and the helpers `hasSemanticReview`, `supportsAiEdit`, `supportsSymbolRename`, `kindsWith` and `describeKindsWith`. Derived from it: `hasSemanticReview` (moved here from `semantic-review.ts`), `aiEditSupports` and the "The AI assistant can change … diagrams for now." message, the two ten-kind symbol-rename conditions in `build-source-editor.tsx`, the CLI's `REVIEWED_KINDS` and its scope note (which now also names Component, so one snapshot line changed). `tests/e2e/version-history-all-kinds.spec.ts` loops over the ten kinds: starter, save a version, add one element, open Version history, expect the Review view with a group naming the element and no "Unclassified source change". Still hand-written (second PR): the `kind === "…"` branches in `App.tsx` and the inspectors, `WorkspaceHint.tsx`, the outline and bulk-operation switches, and the `buildReviewGroups` split.

**Progress (second PR, branches):** four capabilities joined the table (`workList`, `classModel`, `treeMarkers`, `personalStarter`) and replace the `class || component`, `gantt || wbs`, `wbs || mindmap` conditions and the personal-starter kind list; the StatusBar kind name now comes from the table label. Chains of `===` over kinds became switches with no default (a new kind fails to compile): `WorkspaceHint`, the preserved-syntax and AI-range lookups in `App.tsx`, the editor mounted by `WorkspaceDiagramPane`, the two outline chains, the bulk-item catalog (its kind type already excludes Gantt) and the settings command. The `buildReviewGroups` split is done (#267).

### 5. README and guide drift after M6, M7 and B8 — value: medium, effort: S

**What:** `README.md:369` says "For supported Gantt and Sequence edits, semantic review groups…" (it is nine kinds, see `docs/semantic-review.md:4`); `README.md:166` lists "Sequence, Gantt, C4, State, or Mindmap" for AI edits (WBS and Class are in, Use Case and Activity are about to be). The feature table in the README's header should say the same.

**First slice:** one docs PR, after #251, that updates those two lines and the guide page. Wait for the 1.1.0 PR so the changelog and README do not conflict.

**Progress (done):** 1.1.0 (#253) already fixed the README lines and the "can change …" message in `use-ai-edit-launcher.ts`, and the in-app Help already lists every AI-edit kind. What was left: `docs/ai-edits-plan.md` (semantic review "for Sequence, Gantt and Class"), `docs/diagram-review-ci-plan.md` (B1 row and the semantic review bullet), and `packages/cli/README.md` ("Reviewed in depth: Sequence, Gantt, C4, State, and Class/Component", while `REVIEWED_KINDS` has all ten). Not changed: the scope note in `packages/cli/src/format.ts` (and its snapshot) lists nine kinds and omits Component; fixing it is a code change for item 4's table.

### 6. AI edit evaluation for the five newer kinds — value: medium, effort: S per kind

**What:** `scripts/ai-edit-eval-tasks.mjs` has 45 tasks and only Sequence (login, payment, checkout) and Gantt (15) are represented, so there is no measure of how well the model does on C4, State, Mindmap, WBS or Class, where the prompt rules and proposal checks were written without it.

**Evidence:** the task list's `kind` field appears once (`gantt`). The script needs a real key; running it is an owner action, writing the tasks is not. This never touches tests (no network, no keys in CI).

**First slice:** 6–8 tasks for Mindmap (add branch, rename, move, delete) and WBS in the same style, so the owner can run `scripts/ai-edit-eval.mjs` once and see pass rates; then State, C4 and Class.

**Progress (done):** `scripts/ai-edit-eval-tasks.mjs` now has 45 more tasks: Mindmap 8, WBS 8, State 5, C4 6, Class 6, Use Case 6 and Activity 6 (the eval script already passed each task's `kind` to the prompt; no script change was needed). `eval-scoring.ts` was Sequence/Gantt only (it framed every other kind with `@startuml` and parsed it as a Sequence diagram), so it now uses the right `@start…`/`@end…` frame per kind and has `nodes`, `absentNodes` and `parents` expectations for Mindmap and WBS; the other kinds use `contains`/`notContains` plus the existing "no new errors" check. Unit tests check task counts, that every starting source is framed and has no errors, that the request uses the kind's own prompt rules, that doing nothing never scores as valid, and the node and parent scoring. Nothing calls an API. The owner can run `ANTHROPIC_API_KEY=… node scripts/ai-edit-eval.mjs --task mindmap-add-branch` (repeatable, or no filter for all 90 tasks) when a key is handy.

### 7. Component: make review accurate and finish the AI-edit set — value: medium, effort: M

**What:** after #251 Component is the only kind with no AI edits, and its review is the oldest: it reuses the class parser (`describeComponentChange(removedClass, addedClass)`).

**Evidence:** observed: adding the shorthand `[Zed]` to the Component starter produced "Unclassified source change" in Version history, while `component "Zed"` is the form the review knows. **I did not test other shorthands** (interfaces `()`, `node`, `database`, relationships with ports); expect similar gaps.

**First slice:** a probe test over the Component starter and the shorthands users type, listing which produce "Unclassified" (as the 5 Dec review did for the other kinds), then fix the common ones. AI edits for Component are a second PR on the Class pattern.

### 8. Phone: the inspector hides the diagram it is editing — value: medium (guess), effort: M

**What:** at 390×844, tapping a class opens the inspector over the whole canvas (the view switcher shows only Code and Diagram), so the selected element and its neighbours are not visible while editing.

**Evidence:** screenshot of the Class inspector at 390×844 (inspector from y=446 to the bottom, no diagram visible). The chrome above the content (menu, ribbon row, status row, tab strip, view switcher) takes about 215 CSS px even though the starter page is mostly empty. I do not know how often you edit on a phone; the 12-05 review fixed the tab strip on the same evidence, so I rank this below the reliability items.

**First slice:** on phone widths render the inspector as a bottom sheet at about half the height, scroll the selected element into the visible half, and keep "Ask AI to change this…" and "Delete object" in the sheet's footer as now. One CSS and one layout change; e2e on `mobile-work.spec.ts`.

### 9. Line budgets for the large files — value: medium, effort: S for the budget, M per extraction

**What:** `App.tsx` is 3,835 lines (3,802 on 5 Dec, 3,475 after the 20 Nov split), `DiagramPreview.tsx` 2,618, `CodeEditor.tsx` 1,534, `SequenceDiagramPreview.tsx` 1,456, `ClassEditors.tsx` 1,422 (checked with `wc -l`; 36 commits touched `App.tsx` since 20 Nov).

**Why:** the per-kind controllers (`use-class-controller` and the others) are the right pattern, but the mount points keep adding up and a 3.8k-line component is slow for both a person and a small model to change safely (`docs/refactoring-for-small-models.md`).

**First slice:** a `scripts/check-file-size.mjs` that fails above a line count per file, set to today's size with a short allow list (like `check-bundle-size`), wired into `validate`. Then extract one block per PR, starting with the ten-kind rename and context-menu conditions (they disappear with item 4).

**Progress (first slice and first extraction done):** `scripts/check-file-size.mjs` (`npm run check:file-size`, part of `validate`, unit-tested in `scripts/check-file-size.test.mjs`) fails when a `.ts`/`.tsx` file under `apps/web/src` or `packages/*/src` passes 1,000 lines, unless it is listed in `FILE_BUDGETS` at its current size (11 files today; `App.tsx`, `DiagramPreview.tsx`, `CodeEditor.tsx` and `SequenceDiagramPreview.tsx` are the largest). It also fails when a budget is stale (file shrank or is under the ceiling), so lowering a budget is part of every extraction. First extraction: `selectedAiRange` and `symbolAiRange` moved out of `App.tsx` into `apps/web/src/ai-ranges.ts` (plain functions over an `AiRangeContext`), `App.tsx` 3,870 -> 3,835 lines. Second extraction: the Gantt task selection and bulk handlers (`features/gantt/use-gantt-task-selection.ts`), the outline reveal functions (`features/documents/use-outline-reveal.ts`), the WBS to Gantt synchronization effects and dependency warnings (`features/wbs/use-wbs-gantt-sync.ts`), the link actions (`use-wbs-gantt-link-actions.ts`) and the project WBS link lookup (`project-wbs-links.ts`); `App.tsx` 3,835 -> 3,511 lines. Next candidates: the `aiRangeContext` object and the per-kind selection plumbing around it, and the inline-rename wiring.

### 10. Version history on a fresh document, and small polish from the walk — value: low–medium, effort: S

**What:** with a single checkpoint the dialog shows "No changes between these versions" and about a dozen controls (Import base, Import comparison, Rename, Pin, Set as baseline, Delete, three view buttons and four actions), most of them disabled or pointless for one version. Small things seen in the same walk: the inspector title is lower-case ("class inspector", also on the phone); in Split view the floating inspector sits over the right end of the preview toolbar, so the hint "Drag the square handle to move…" is cut off mid-sentence; the first Gantt starter renders small in a wide pane (100% zoom, about 460 px of chart in a 700 px pane, **I did not check whether Fit enlarges it**); Activity's preview has an extra chip bar above the diagram and its hint line at the bottom of the pane, far from the diagram.

**First slice:** capitalise the inspector title, wrap the toolbar hint to its own line below the toolbar when the inspector is open, and hide Rename, Pin, Baseline and Delete when the only version is the initial one.

**Progress (done):** (1) `VersionHistoryDialog` treats "one version, reason `opened`, equal to the working copy, nothing imported" as a fresh document: it hides Rename, Pin (also the star in the list), Set as baseline, Delete and the Review/Source/Rendered switch, and shows "Only the initial version is saved" with the real next step (edit, then Save checkpoint; or import a file). Import base and Import comparison stay, and importing brings the normal comparison back. Saving a checkpoint, or a working copy that differs, restores every control. Unit tests: `VersionHistoryDialog.test.tsx`; e2e: `history-and-inspector-polish.spec.ts`. (2) The only lower-case title was the Class object inspector (`{entity.kind} inspector`, so "class inspector", "interface inspector"); every other kind already capitalises its title. It now reads "Class inspector". (3) Split view: the inspector floats over the right end of the preview pane, so the shared toolbar's status hint was truncated. With a side inspector open, `styles/23-toolbar-hint-with-inspector.css` lets the toolbar row wrap, starts the buttons at the left (so the zoom controls are not under the inspector) and puts the hint on its own wrapping line below them. (4) Checked, not a bug: for the first Gantt example (and the default Gantt document) Fit fills the pane width (913 px of a 945 px pane at 1900 px wide: zoom 93%, with automatic fit already applied when the document opens; at 1280 px Fit goes down to 61% so the chart fits). The small chart in the walk was the unfitted 100% state, so no change. Activity (follow-up): the chip trays (partitions, notes, controls, flows, terminals) stay, since Class has the same tray pattern and specs use them to select objects. The duplicated hints went: the stray "Click an action to inspect it" span and the bottom `preview-hint` line are now one shortened hint in the toolbar `status` slot, as Class and Use Case do.

### 11. More than one example for the single-example kinds — value: low, effort: S

**What:** the chooser's Examples tab has two examples each for WBS, Gantt, Activity and Mindmap, five for C4, and one each for Sequence, Use Case, Class, Component and State. The two Gantt cards use near-identical thumbnails.

**First slice:** one more example for Sequence (a retry with `alt`/`loop`) and Class (inheritance and an interface), with distinct thumbnails; keep them in `starter-examples.ts` and cover them in the existing `starter-examples.spec.ts`.

**Progress (done):** Sequence ("Payment with retry": a `loop` around an `alt`/`else`), Use Case ("Library lending": include and extend), Class ("Payment methods": an interface, an abstract base class and two implementations), Component ("Reporting plugins": plugins behind a shared interface) and State ("Download job": a nested state, pause and retry) now have a second example in `starter-examples.ts`, so every kind has at least two. Thumbnails are not generated: `DiagramKindPreview` in `NewDocumentDialog.tsx` was one hand-drawn SVG per kind, which is why both Gantt cards looked alike. `StarterExample` now has an optional `thumbnail` variant name; the first card of a kind keeps the kind's default, and the new cards (and the second Gantt card) pick a variant drawn in `ExampleVariantPreview`. The unit test checks that thumbnails differ within each kind and that each new example has the expected entities and relationships; `starter-examples.spec.ts` opens each new example, checks the two cards' thumbnail markup differs, and checks the bundled engine renders it without "Syntax Error". Follow-up: the second WBS ("release", four branches), Activity ("triage", a repeat loop) and Mindmap ("study", colours and a note) examples and the four non-first C4 examples (`c4-container`, `c4-component`, `c4-dynamic`, `c4-deployment`) now have their own variants; the unit test checks every kind, and `starter-examples.spec.ts` checks the C4, WBS, Activity and Mindmap cards differ.

### 12. Remote branch hygiene — value: low, effort: S

**What:** `git ls-remote --heads origin` lists 69 heads, almost all squash-merged. GitHub can delete a head branch when its pull request is merged (a repository setting, owner-only).

**First slice:** turn on "Automatically delete head branches", then run the 5 Dec comparison once (each branch against `gh pr list --state all --head <branch>`) and delete the confirmed-merged ones. Do not touch `codex/plantuml-film` (see Needs your decision).

## Not recommended now

- **Stage** (decided: opt-in, no further investment), **formal user sessions** (M5, skipped), **AWS, Azure, GCP and Office icon sets** (licensing), and everything on the 5 Dec "not recommended" list: walkthroughs and hosted snapshot links, "Sign in with GitHub", more AI providers, more planning integrations, whole-diagram AI generation with no review step.
- **B9, opening a folder of diagrams from GitHub or GitLab.** Still a candidate with no evidence of need; revisit only if you say you keep a `docs/diagrams/` folder.

## Suggested order

1. **Now, one small PR:** item 1 (Version history and project review open on the groups), with its unit test. It is a real bug that hides finished work.
2. **Next:** item 2, the WBS and Firefox flakes (one PR per cause) and the flaky-test summary, so that item 4's new spec does not add to the noise.
3. **Before or with #251:** item 3 (headroom). If #251's CI fails `check:bundle-size`, this becomes first.
4. **Then:** item 4 (capability table and the smoke spec), item 5 (docs, after 1.1.0 is out), item 6 (eval tasks, so you can run the eval when you next have a key handy).
5. **Items 7–12 as time allows.** Item 7 completes the ten-kind set; item 8 only if you use the phone.
