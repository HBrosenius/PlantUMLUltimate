# What to do next — review of 2026-12-08

Baseline: `main` at `886a00b`, two days after [the 6 Dec review](next-steps-2026-12-06.md), which this replaces. Status: proposal for review. Nothing here is implemented.

## How this was put together

- Read the 6 Dec and 5 Dec reviews, `AGENTS.md`, `docs/refactoring-for-small-models.md`, `.trail/learnings/` and the 20 pull requests merged since 6 Dec (#253–#272). There are no open pull requests.
- Ran the dev build in Chromium from a clean worktree (port 5293) with throwaway Playwright specs (not committed, deleted afterwards). Every request to a host other than the dev server was aborted; none was attempted. For each of the ten kinds: created the starter, read the status bar, opened the outline and clicked an entry (inspector, canvas selection, editor line), opened the command palette and ran "Ask AI to change the selection…" with no key, saved a version, renamed and then deleted one element and read the Version history groups each time, added a broken line and read the status bar, the Issues panel and the preview's error card, ran Format source, File → Save as starter and F2 on the first focusable shape. Also: all 23 chooser examples, Settings, and every kind at 390×844 (view modes, horizontal overflow, the inspector after a tap). No console errors or warnings in any run.
- Measured `npm run build` + `npm run check:bundle-size`, `npm run check:file-size`, the largest files (`wc -l`), and the unit suite (`npm run test:unit`).
- Read CI: the last 100 `ci.yml` runs with `gh run list`, `gh run view --log-failed` on the one failure, and the logs of all 31 green runs since the flaky-test summary landed (#259, 7 Dec 10:20). The job summaries themselves are not readable through the API, so the flaky counts below come from the `✘` lines of the list reporter.
- Read code for drift: `diagram-capabilities.ts` and its consumers, the outline builder, `render-error-diagnostic.ts`, `sequence-review.ts`, `personal-starters.ts`, `inline-label-rename.ts`, `source-format.ts`.
- Checked remote branches against their pull requests (`gh pr list --state all --head <branch>`) and the repository's `deleteBranchOnMerge` setting.

**Not done:** I did not run any e2e spec from the suite (only the throwaway walk), Firefox or WebKit locally, a real AI request, collaboration, Jira, GitHub, GitLab, Stage (decided: no further investment), drag gestures on canvases, Apply selected in Version history, or export. I did not read the CI job summaries (not available through the API). The F2 check only pressed F2 on the first focusable shape of each starter, so a "no editor" result there is a lead, not proof. Screenshots stayed in a scratch folder.

## Summary

1. **A line PlantUML rejects is reported as "No errors or warnings remain" on eight of ten kinds.** The same garbage line gives "1 issue" on Sequence and C4, but on Gantt, State, Mindmap, WBS, Class, Use Case, Activity and Component the status bar says "1 preserved line" beside "⚠ Syntax Error? — line N", the preview says "Line N can't be drawn", and Issues says "0 errors · No errors or warnings remain". This is the E11 problem from 5 Dec in a new form (item 1).
2. **Three per-kind gaps the capability table did not catch**, each found by doing the same thing on all ten kinds: deleting a Sequence participant is "Unclassified source change" in Version history (item 3); File → Save as starter fails on C4 and State with "Invalid starter name, description, type, or source." (item 4); the C4 outline lists every element twice (item 5). The table describes capabilities, but the File menu, the outline and the reviewers do not all consult it.
3. **CI is green, but every green run leans on the retry.** 60 of the last 100 runs passed, 39 were cancelled (superseded pushes) and 1 failed (the 1.1.0 pull request, on the WBS drag test that #258 then fixed). All 31 green runs since #259 had at least one test that failed its first attempt; none failed twice. The repeat offenders are now the Gantt drag tests in the instrumented Chromium job and two WebKit tests that hit the 75 s timeout (item 2).
4. **Headroom is fine for now:** main chunk 372.9 of 385 KiB gzip (12.1 KiB left, 14.3 after #255), unit suite 5,107 tests in 408 files, 98 s. Two files sit at or just under the 1,000-line ceiling, so the next change to either fails `check:file-size` (item 7).
5. **The phone inspector (6 Dec item 8) is still the only carried item**, now measured on all ten kinds: the inspector covers y=223–763 of 844 on nine of them, so the selected shape is never visible while editing (item 6).

## Since 6 Dec

Everything ranked on 6 Dec shipped except item 8 (phone inspector) and item 12 (branch hygiene, which waits on a repository setting), in 19 pull requests: Version history and project review open on the review groups for every kind (#254); the chooser and snapshot template load on demand (#255); docs drift (#256); AI-edit eval tasks for seven more kinds (#257); WBS drag, Gantt hover and touchpad flakes (#258); failed and flaky tests in the CI job summary (#259); the capability table and a ten-kind Version history spec (#260), then the per-kind branches driven from it (#266) and `buildReviewGroups` split per kind (#267); Component review for shorthands (#261) and Component AI edits (#262), so all ten kinds have semantic review and AI edits; time-based wheel-zoom easing (#263); second examples for every kind with their own thumbnails (#264, #270); the Version history empty state, Class inspector title and the toolbar hint beside the inspector (#265); line budgets with `scripts/check-file-size.mjs` and two `App.tsx` extractions, 3,870 → 3,511 lines (#269, #272); toolbar hints for Activity, Mindmap and WBS, and a cross-platform `npm run test:e2e:agent` on port 5199 (#270, #271); one trail learning (#268). 1.1.0 was cut in #253. Re-checked this time: all ten starters and all 23 examples create with "No issues" and no console output, and every kind's "Ask AI to change the selection…" with no key opens Settings.

## Needs your decision

These wait on the owner and are not recommendations.

1. **Tag v1.1.0 and publish the release.** `package.json` and `CHANGELOG.md` say 1.1.0 (6 Dec), but the newest tag is `v1.0.0`. Since then 19 pull requests merged and `## [Unreleased]` is empty (see item 8). Tagging and releasing are your actions.
2. **"Automatically delete head branches".** `gh repo view` reports `deleteBranchOnMerge: false`. 18 remote heads remain: `main`, 14 squash-merged branches (#253, #260–#272), `docs/diagram-review-ci-plan` (#175, closed unmerged) and `codex/plantuml-film`. Turning the setting on stops new ones accumulating; the 15 existing ones can then be deleted in one go.
3. **`codex/plantuml-film`** (24 Sep, one commit, no pull request): `promo/film/` with about 35 MB of `.mp4`, `.wav` and `.mp3`. Keep it as the only off-machine copy, move the media out of Git history, or delete it. Merging would grow every clone by 35 MB.
4. **GitLab L0 on a real server.** GitLab open, propose and new file, and the CI template, are tested against mocked HTTP only. One afternoon on gitlab.com or a self-managed instance would check CORS, the stale-guard error text and the empty-project commit.
5. **Publishing the CLI (B6).** `@plantuml-ultimate/cli` is `private: true`. Publishing makes the CLI and the review action usable by others and commits you to a version policy and support; not publishing keeps it a tool you run from the repository.
6. **WBS ↔ Mindmap conversion (Mindmap plan Q5).** Cheap to build on `packages/diagram-tree` (WBS → Gantt is the precedent), but a conversion must say what it drops (Gantt links, direction markers, side placement). Only worth it if you actually move work between the two.

## Ranked items

Value is for a daily single user. Effort: **S** hours, **M** a day or two, **L** longer.

### 1. Count a line PlantUML rejects as an error even when the editor preserves it — value: high, effort: S

**What:** when the renderer reports "Syntax Error? line N" on a line the visual editor keeps as "preserved", list it as an error in Issues and the status bar instead of hiding it.

**Evidence:** observed with `this is ((( not valid` added before `@end…` in each starter. Sequence and C4: status "1 issue", Issues "1 errors". The other eight: status "1 preserved line" next to "⚠ Syntax Error? (Assumed diagram type: …) — line N", the preview card "Line N can't be drawn … PlantUML doesn't recognise this line", and Issues "0 errors · 0 warnings · 1 preserved lines … No errors or warnings remain. Preserved source (1)". The cause is by design but wrong in effect: `App.tsx:957-966` passes the preserved ranges to `renderErrorDiagnostic` as "already covered", and `render/render-error-diagnostic.ts:23` then drops the diagnostic. Preserved lines that PlantUML accepts (the purpose of the feature) produce no render error, so they are unaffected.

**First slice:** pass only `activeDiagnostics` as covered (or keep the preserved entry but mark it "PlantUML rejects this line" and count it as an error), and add one e2e that loops over the ten kinds with the garbage line and expects "1 issue" and the line in Issues. Check the existing preserved-syntax specs still pass.

**Progress:** done. `App.tsx` passes only `activeDiagnostics` as covered, so a line the renderer rejects is one issue even when the editor preserves it; a line with its own diagnostic is not counted twice. The "N preserved lines" indicator is unchanged. `render-error-issues.spec.ts` now loops over all ten kinds (garbage line, expects "1 issue" and the line in Issues).

### 2. Stabilise the Gantt drag tests and the two WebKit timeouts — value: high, effort: S–M

**What:** the retry hides a steady set of first-attempt failures; fix the repeat offenders so a real regression is visible.

**Evidence:** first-attempt failures in the 31 green runs since #259, counted once per run (job: instrumented Chromium "COV", Chromium, Firefox, WebKit):

|      Runs | Job                           | Test                                                                                                                                             |
| --------: | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
|        12 | WebKit                        | `help-search.spec.ts:33` prioritizes each diagram… (times out at 75 s waiting for the chooser's Sequence button; the retry passes in about 13 s) |
|    11 + 4 | COV + Chromium                | `editor-gantt-creation.spec.ts:351` horizontal separator insertion boundaries (waits 25 s for `.interaction-feedback`)                           |
| 9 + 4 + 6 | COV + Chromium + WebKit       | `editor-gantt-creation.spec.ts:318` drags a vertical separator…                                                                                  |
|     9 + 3 | COV + Chromium                | `editor-gantt-source-drag.spec.ts:196` snaps a Monday task to Friday                                                                             |
|     8 + 4 | COV + Chromium                | `editor-gantt-milestones.spec.ts:191` live vertical preview and reorder                                                                          |
|         8 | COV                           | `editor-gantt-source-drag.spec.ts:127` persistent live preview while moving                                                                      |
|     7 + 5 | COV + Chromium                | `editor-gantt-source-drag.spec.ts:294` drag or resize cancelled                                                                                  |
| 6 + 5 + 5 | Chromium + WebKit (two tests) | `command-coverage.spec.ts:15` and `:53` (1.3 min, timeouts)                                                                                      |
|    5 each | WebKit / Firefox              | `diagram-syntax-fixes-problems.spec.ts:48`, `diagram-syntax-fixes-pickers.spec.ts:115` / `ui-cleanup.spec.ts:146`                                |

In total 239 first-attempt failures across the 31 runs (WebKit 87, COV 79, Chromium 48, Firefox 25) and no test failed its retry. #258 fixed WBS drag, the Gantt slack hover and touchpad by waiting for the first fit (learning `2026-12-06-flaky-drag-and-hover-e2e-tests-henrik.md`); the Gantt drag specs above were not part of it, and the `.interaction-feedback` wait fits the same "measured while the diagram is still fitting" cause. That is **a guess** I have not reproduced. `help-search.spec.ts:33` and `command-coverage.spec.ts:15` each loop over six to ten kinds in one test with no `test.setTimeout`, so they grow with every kind.

**First slice:** use `waitForDiagramRender`/`settleDiagramZoom` before the first pointer-down in the Gantt drag specs, run `editor-gantt-creation.spec.ts:351` and `:318` 20 times with `--repeat-each` under `E2E_COVERAGE`, and split the two looping tests into one test per kind (or give them a timeout). Then record the flaky count from the job summaries in the next review.

**Progress (8 Dec):** `help-search.spec.ts:33` and `command-coverage.spec.ts:15` are now one test per kind, and the three Gantt drag spec files wait for the first fit after `setSource` (`setSourceAndFit`). The Gantt first-attempt failures could **not** be reproduced locally (90 of 90 passes instrumented on Chromium, also with CPU throttle 3 and CI timeouts), so that fix rests on the same cause as #258, not on a failing-then-passing run. `PW_CPU_THROTTLE=<rate>` now slows Chromium for such repros. Record the flaky count from the next green runs before calling it done.

### 3. Review: removing a Sequence participant is "Unclassified" — value: medium–high, effort: S

**What:** add a "Remove participant" group to the Sequence reviewer, the oldest one and now the least complete.

**Evidence:** observed: saving a version with `participant Zed`, then deleting the line, gives one group "Unclassified source change … not eligible for partial semantic acceptance". The same delete is "Remove … (Confirmed)" on the other nine kinds. `sequence-review.ts:133-159` has "Add participant", "Add message" and "Remove message", but no branch for removed participants, so it falls through to Unclassified. The same reviewer feeds AI proposals and project review, so an AI edit that drops a participant gets no named group either.

**First slice:** a branch for `!added.length && removed.every(participant)` (confirmed when no remaining message references it, probable otherwise), plus a line in `review-groups-corpus.test.ts` and in `version-history-all-kinds.spec.ts` (delete as well as add).

**Progress:** done. `sequence-review.ts` has a "Remove participant" branch, always confirmed (as for add), without the probable case for a participant that messages still reference. Unit test in `semantic-review.test.ts`.

### 4. File → Save as starter fails on C4 and State — value: medium, effort: S

**What:** the File menu offers "Save as starter…" for every kind, but C4 and State cannot be saved and the error does not say why.

**Evidence:** observed: on the C4 and State starters, Save starter keeps the dialog open with "Invalid starter name, description, type, or source." The other eight save. `diagram-capabilities.ts:51-52` has `personalStarter: false` for C4 and State; `personal-starters.ts:8-14` and `:56-59` reject the kind when the entry is normalised; `RibbonChrome.tsx:305-310` and `FileMenu.tsx:283-287` offer the command without checking the table.

**First slice:** decide per kind. If there is no reason to exclude them (C4 starters carry includes, which may be the reason; I did not check), set `personalStarter: true` and test a C4 and a State starter round trip. Otherwise hide the menu item with `supportsPersonalStarter(kind)` and keep the dialog's error for imports only.

**Progress:** done. There was no reason: the old `kinds` list in `personal-starters.ts` predates C4 and State, and neither the validator nor the save/create flow is kind-specific (a C4 starter with its `!include` passes validation). `personalStarter` is now true for all ten kinds. Unit round trip for C4 and State in `personal-starters.test.ts`, e2e in `personal-starters.spec.ts`.

### 5. The C4 outline lists every element twice — value: medium, effort: S

**What:** the C4 outline shows each element once from `c4-outline.ts` ("Customer · Person · Line 6") and again from the symbol provider ("customer · Element · Line 6", the alias).

**Evidence:** observed in the C4 starter's outline: the first twelve rows are six elements, each listed twice ("Customer Person · Line 6", then "customer Element · Line 6"). `diagram-outline.ts:57-58` already skips `state` occurrences because `state-outline.ts` provides them ("A state diagram's outline is `state-outline.ts`…"); C4 has the same setup (`use-diagram-outline-entries.ts:276-278` adds `c4OutlineEntries`) but no skip. Likely a one-line fix, left out of this docs-only pull request.

**First slice:** skip `c4-element` occurrences in `buildDiagramOutlineEntries` as is done for `state`, check that outline search and "reveal in diagram" still find C4 aliases, and add a unit test that no outline has two entries with the same range and target.

**Progress:** done. `buildDiagramOutlineEntries` now skips `c4-element` occurrences like `state`, so each element is listed once (by label, from `c4-outline.ts`). Unit test in `DiagramOutlineDialog.test.tsx`; the C4 outline e2e in `outline-navigation.spec.ts` asserts no "Element" alias rows. Outline search by alias no longer matches a duplicate row; label, type and boundary are still searchable.

### 6. Phone: the inspector hides the diagram it is editing — value: medium (guess), effort: M

**What:** carried from 6 Dec item 8. At 390×844 the inspector opens over the whole content area.

**Evidence:** after tapping the first shape at 390×844, the inspector's box was y=223, height 540 (to y=763) on Sequence, C4, State, Mindmap, WBS, Class, Use Case, Activity and Component; the diagrams start at y=263–360, so none of the selected shape is visible (Gantt's first focusable was the calendar legend, so it was not measured). No horizontal overflow on any kind. I still do not know how often you edit on a phone.

**First slice:** as on 6 Dec: a bottom sheet at about half height on phone widths, scroll the selected element into the visible half, keep "Ask AI to change this…" and Delete in the footer. One layout change, e2e in `mobile-work.spec.ts`.

### 7. Two files at the line ceiling, and the next `App.tsx` extraction — value: medium, effort: S for the budget, M per extraction

**What:** `packages/diagram-c4/src/operations.ts` is exactly 1,000 lines (the default ceiling, not in `FILE_BUDGETS`) and `apps/web/src/diagram-bulk-operations.ts` is 986, so the next feature that touches either will fail `check:file-size` mid-task. `App.tsx` is at its budget, 3,511.

**Evidence:** `npm run check:file-size`: 1,059 files, 11 budgeted, passes. Largest: `App.tsx` 3,511, `DiagramPreview.tsx` 2,618, `CodeEditor.tsx` 1,534, `SequenceDiagramPreview.tsx` 1,456, `ClassEditors.tsx` 1,414, `workspace-storage.ts` 1,380, `class-review.ts` 1,331.

**First slice:** split `diagram-c4/src/operations.ts` along its existing `// --` sections (plumbing and placement, adding, changing arguments and macros, removing) before the next C4 change, and do the `App.tsx` extraction the 6 Dec item named next (the `aiRangeContext` object and the inline-rename wiring around `App.tsx:2101-2121`).

**Progress (8 Dec):** the two budget splits are done, with no behaviour change and the same public exports. `diagram-c4/src/operations.ts` 1,000 -> 743 lines, with the edit context, refusals, argument text and line placement in the new `operations-plumbing.ts` (303). `diagram-bulk-operations.ts` 986 -> 628, with the C4 items, tags, delete and copy in `diagram-bulk-c4.ts` (168), the State ones in `diagram-bulk-state.ts` (174) and the shared types and range helpers in `diagram-bulk-shared.ts` (47); the old module re-exports `deleteC4Items`, `deleteStateItems` and the types. Main chunk 372.9 KiB gzip (budget 385). The `App.tsx` extraction (`aiRangeContext`, inline rename) is still open.

### 8. The changelog has nothing since 1.1.0 — value: low–medium, effort: S

**What:** `CHANGELOG.md` `## [Unreleased]` is empty, but Component AI edits (#262), Component review for shorthands (#261), second examples (#264), the Version history empty state (#265) and the flaky-test summary (#259) are user-visible or developer-visible changes.

**First slice:** one docs pull request that fills `[Unreleased]` from #254–#272, so a 1.1.1 or 1.2.0 can be cut whenever you decide (see Needs your decision 1).

**Progress:** done. `[Unreleased]` now covers #254-#275 (Added, Changed, Fixed, Developer), without a version heading; cutting a release stays your action.

### 9. One rename policy in review — value: low–medium, effort: M

**What:** the same edit (rename one element by changing its name in place, no alias) gets four different answers.

**Evidence:** observed in Version history after renaming `Zed` to `Zara`: State, Mindmap, WBS and Activity: "Rename … (Confirmed)"; C4 (label only): "Change person `zed`: label (Confirmed)"; Sequence and Gantt: "Possible … rename (Probable)"; Class, Use Case and Component: "Remove 1 class, add 1 class (Confirmed)". Each is defensible alone (a Class name is its identity), but together they make the confidence label hard to trust.

**First slice:** write the rule down in `docs/semantic-review.md` (a bare name change in place is a "probable" rename everywhere, "confirmed" only with a stable alias or label), then align the reviewers that disagree, one pull request per kind, using the corpus snapshot to see the changes.

### 10. Small polish from the walk — value: low, effort: S

- Format source shows the same text on every kind ("…and Gantt task separator spacing"), and Activity is refused only after the dialog opens (`source-format.ts:32`). Name the kind's rules in the dialog and disable the command for Activity.
- No toolbar hint on Sequence and Gantt, while the other eight have one (Activity since #270, Mindmap and WBS since #271).
- F2 on a shape opens the inline label editor for Mindmap, Class, Activity and Component, gave the "cannot be identified uniquely" message on Use Case, and did nothing on Sequence, Gantt, WBS, C4 and State (only the first focusable shape was tried; `inline-label-rename.ts:10-21` has no Sequence, Gantt or WBS case). Decide whether F2 should mean the same on every canvas.
- `training-videos.ts:1` imports `../public/training/videos.json`, which makes Vite print "Assets in public directory cannot be imported from JavaScript" in CI logs.
- Close-button labels mix case ("Close mindmap node inspector", "Close participant inspector" beside "Close WBS node inspector").

**Progress (8 Dec):** partly done. Format source names Gantt task separator spacing only on Gantt (the Activity refusal is unchanged). Sequence and Gantt have a toolbar hint (`hint` prop on `PreviewToolbar`; on Sequence it gives way to the selection label). The Vite warning is gone: the manifest moved to `apps/web/src/training-videos.json` (nothing fetched the public copy). Close labels: `Close Mindmap ...` and `Close State ...` now capitalise the kind like Activity, C4, WBS and Use Case. **F2 left as is:** it is a product decision (item above), not a polish fix: Sequence, Gantt, WBS and C4 have no inline label editor to open, so making it uniform means building those editors or showing a message.

### 11. Remote branch hygiene — value: low, effort: S

**What:** 15 stale heads (14 merged, one closed). After "Automatically delete head branches" is on (Needs your decision 2), delete them; leave `codex/plantuml-film` alone.

## Not recommended now

- **Stage** (decided: no further investment), **formal user sessions** (M5, skipped: you use the app daily), **AWS, Azure, GCP and Office icon sets** (blocked on licensing), and the rest of the 5 Dec "not recommended" list: walkthroughs and hosted snapshot links, "Sign in with GitHub", more AI providers, more planning integrations, whole-diagram AI generation with no review step.
- **B9, opening a folder of diagrams from GitHub or GitLab:** still no evidence of need.
- **Pruning the capability flags.** `semanticReview`, `aiEdit` and `symbolRename` are now true for every kind, but they cost nothing and document the contract; leave them.

## Suggested order

1. **Now, one small PR each:** item 1 (rejected lines as errors), item 3 (remove participant), item 4 (C4/State starters) and item 5 (C4 outline). Each is a few lines plus a test that loops over the ten kinds, which is the check that would have caught it.
2. **Next:** item 2 (Gantt drag and WebKit timeouts), so CI failures mean something again.
3. **Before the next C4 or bulk-operation feature:** item 7's split of `diagram-c4/src/operations.ts`.
4. **Then:** item 8 (changelog, before you tag), item 6 if you edit on the phone, items 9–11 as time allows.
