# B6 R0: spike findings

Status: done 2026-12-01. Answers the two questions in [section 8 of the plan](diagram-review-ci-plan.md#8-slices). Nothing here ships: the throwaway scripts are in `scripts/spikes/` and are not part of the app, a package or any release.

**Verdict: both gates pass.** The review logic already runs in plain Node with no DOM, and headless Chromium renders ten representative diagrams through the app's own renderer in about 5 s on a fast machine (about 4.5 s excluding the app's edit debounce), with a thin margin for slower CI runners. No fallback is needed to start R1.

Machine for all numbers: AMD Ryzen 9 3900X (12 cores, 24 threads), 32 GB, Windows 11, Node 24.14, Playwright's Chromium, Vite 7.3 dev server on `127.0.0.1:5298`.

## 1. Can the parsers and review logic run in Node?

**Yes, today, without changes.** `scripts/spikes/review-in-node.mjs` bundles `apps/web/src/semantic-review.ts` with esbuild for `platform: "node"` and loads it in plain Node (`typeof document` and `typeof window` are both `undefined`). It reviews two versions each of five diagrams:

| Diagram  | Change                               | Groups | Time    | Result                                                                        |
| -------- | ------------------------------------ | ------ | ------- | ----------------------------------------------------------------------------- |
| Sequence | message `logout()` added             | 1      | 6.6 ms  | confirmed: Add message Alice → Backend                                        |
| Class    | member, class and link added         | 3      | 3.7 ms  | confirmed: Add class Invoice, Add connection; the member line is unclassified |
| C4       | container and relationship relabeled | 2      | 3.7 ms  | confirmed: Change container `db`: label; Change relationship `web → api`      |
| State    | state and transition added           | 2      | 4.6 ms  | confirmed: Add state `Paused`, Add transition `Running → Paused`              |
| Gantt    | task duration changed                | 1      | 20.6 ms | confirmed: Change schedule for Work item 02                                   |

Calling `buildReviewGroups` a second time on the same input gave identical JSON for all five (the R2 determinism gate). The C4, state and Gantt inputs are existing files under `tests/fixtures/`; the sequence and class inputs are inline.

### What the review reaches

`scripts/spikes/probe-imports.mjs` bundles each entry point for Node and lists what it pulls in:

| Entry point                                                         | First-party files | Third-party | Bundles for Node |
| ------------------------------------------------------------------- | ----------------- | ----------- | ---------------- |
| `apps/web/src/semantic-review.ts` (`buildReviewGroups`)             | 34                | none        | yes              |
| `apps/web/src/features/git/git-propose.ts` (`createReviewMarkdown`) | 37                | none        | yes              |
| `apps/web/src/diagram-kind.ts` (`detectDiagramKind`)                | 7                 | none        | yes              |
| `apps/web/src/presentation-review.ts`                               | 62                | none        | yes              |
| `apps/web/src/diagram-bulk-operations.ts`                           | 49                | none        | yes              |
| `packages/project-model/src/index.ts` (links, impact)               | 7                 | none        | yes              |

A search of every `packages/*/src` file (tests excluded) for `window`, `document.<DOM call>`, `navigator`, `localStorage`, `Worker`, `OffscreenCanvas`, `DOMParser`, `HTMLElement`, `import.meta.glob/env`, CSS imports and React found nothing. (The word `document` appears everywhere as a parsed-document variable; that is not the DOM.) The parsers (`diagram-*`, `language-plantuml`, `language-core`) and `project-model` are therefore already Node-safe. The plan's worry that `diagram-sequence` mixes parsing with preview code does not hold: its `src/index.ts` is pure.

### Browser-only dependencies blocking R1

**None in the review path.** What blocks R1 is location, not environment:

1. The review code lives in `apps/web/src` (the web app), not in a package: `semantic-review.ts` (1,096 lines), `c4-review.ts` (804), `state-review.ts` (799), `version-diff.ts`, `plantuml-theme.ts` (reads the `!theme` line), `diagram-kind.ts` and `c4-source.ts`, and the type `DiagramKind` in `model.ts`. A CLI cannot import from an app.
2. `createReviewMarkdown`, `escapeMarkdown` and `fenceFor` live in `features/git/git-propose.ts`, next to provider-specific proposal code that imports `git-origin` and `git-provider`. They are pure, but the file is not a clean unit.
3. `model.ts` mixes `DiagramKind` with UI types (`ViewMode`, `Theme`, `RenderRequest`). Only `DiagramKind` is needed.
4. The workspace packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`). Node cannot run that, and a published CLI must not depend on private workspace packages. The CLI needs a bundle step; esbuild already resolves all of it (the spike did exactly this). That is a build decision for R2, and it adds no runtime dependency.

### Proposed `packages/review-core` boundary

Private workspace package, same style as the existing packages (`@plantuml-studio/review-core`, `exports` to `src/index.ts`, depends only on `diagram-*`, `language-core` and `project-model`). No DOM types in its `tsconfig` (`lib` without `dom`), so the compiler enforces the Node-safe rule.

Move into it:

- `semantic-review.ts` as is (`buildReviewGroups`, `applyReviewGroups`, `createUnifiedPatch`, `createReviewReport`, `ReviewGroup`, `ReviewTarget`), with `c4-review.ts`, `state-review.ts`, `version-diff.ts` and `plantuml-theme.ts`;
- `DiagramKind`, `detectDiagramKind`, `isC4Source`;
- `createReviewMarkdown`, `escapeMarkdown`, `fenceFor` (lifted out of `git-propose.ts`, which re-exports them so no importer changes);
- later, for R2: the checks (syntax from parser diagnostics, broken links from `project-model`, rules from R6) and a JSON form of the review.

Leave in `apps/web`: everything that touches React, the editor, Git providers and the renderer (`DiagramPreview*`, `ReviewPanel.tsx`, `features/git/*` apart from the Markdown helpers, `render/*`). `presentation-review.ts` and `diagram-bulk-operations.ts` are Node-safe too, but they serve in-app features; they stay unless the CLI needs them.

R1 is then a move plus import rewrites: 16 files import `semantic-review` and 14 import `diagram-kind`. The gate ("all existing review, AI edits and propose tests pass unchanged") fits, because the tests move with the code and nothing changes behaviour.

### Gaps seen while testing (not blockers)

- **Moved-message detection is limited.** The plan's comment example says "Moved message `login(user, pass)`: Alice → Backend is now Alice → Gateway". A first sequence trial that retargeted a message and added a participant produced one `unclassified` group ("Review the source lines directly"), not a move. Pure additions classify correctly. Today the review is built for accepting or rejecting edits, and it is cautious when a change mixes kinds. R2's expected output needs a decision: accept the "unclassified, here are the lines" fallback in the comment, or extend the sequence review for retargeted messages (an S-sized review improvement, separate from B6).
- **Only five kinds are reviewed in depth** (sequence, Gantt, class/component, C4, state). The other kinds (use case, activity, mindmap, WBS) get a line diff with one unclassified group. That matches the plan ("a line diff for the other types") and is fine for a first comment.

## 2. Can headless Chromium render with the app's renderer in under 5 s for 10 diagrams?

**Yes, narrowly, on this machine; expect slower on CI runners.**

`scripts/spikes/render-in-chromium.mjs` starts Playwright's Chromium, opens the real app from the Vite dev server, and for each diagram opens a new tab of the right kind, sets the source and waits until the preview SVG changes and stays stable. The SVG therefore goes through the app's real path: sandboxed renderer frame, worker, `@plantuml/core`, font atlas and sanitiser. Every request outside `127.0.0.1:5298` is aborted; none was attempted (0 blocked).

| Measurement                                                                           | Time        |
| ------------------------------------------------------------------------------------- | ----------- |
| Chromium launch                                                                       | 75 ms       |
| Cold: navigate, dialogs, first rendered diagram (engine, worker, fonts, first render) | 1.9 s       |
| Sum of the ten per-diagram times below                                                | 3.5 s       |
| **Cold plus ten diagrams**                                                            | **5.4 s**   |
| Same, minus the app's 75–150 ms edit debounce per diagram (about 1 s)                 | about 4.4 s |

| Diagram                   | Time   | SVG size |
| ------------------------- | ------ | -------- |
| Sequence                  | 160 ms | 6 KB     |
| Class                     | 157 ms | 4 KB     |
| C4 container              | 590 ms | 25 KB    |
| C4 context                | 553 ms | 20 KB    |
| State                     | 160 ms | 4 KB     |
| Gantt (formatter fixture) | 927 ms | 325 KB   |
| Mindmap                   | 125 ms | 4 KB     |
| Use case                  | 133 ms | 5 KB     |
| Activity                  | 133 ms | 7 KB     |
| Gantt (large)             | 524 ms | 164 KB   |

Notes on the numbers:

- Two full runs (the table is the second) agreed within a few percent for the light kinds; the first run measured C4 context at 885 ms against 553 ms, so treat the heavy kinds as having up to 50 percent run-to-run noise. Each time includes the 75–150 ms debounce and the 10 ms polling step of the script, so the real engine cost is slightly lower.
- A CLI would not create tabs or wait for UI, so the 8.8 s the script needs in all (it adds about 0.5 s of tab handling per diagram) overstates a real run. A CLI that talks to the renderer directly should land at the 4.4–5.4 s range here.
- This is a dev server. A production build serves bundled chunks, so cold start should be shorter; I did not measure a production build in this spike. R3 should.
- The machine is fast (24 threads). GitHub-hosted Linux runners have 2–4 vCPUs. Rendering is single-threaded in the worker, so a 2–3x slowdown is a fair guess: **plan for 8–15 s for a ten-diagram change**, plus Chromium's one-time install (about 150 MB, cacheable). That is acceptable for a CI job, but the 5 s bar should be read as "on a developer machine". The gate passes; it should not be promised as a CI figure.
- Heavy diagrams dominate: Gantt with many tasks (0.5–0.9 s, 160–325 KB SVG) and C4 (0.55–0.6 s). Most other kinds render in about 130–160 ms.

### Comparison with the engine's own SVG

The committed fixtures under `tests/fixtures/*-svg/` were produced by driving `@plantuml/core` directly in headless Chromium (`scripts/render-state-fixtures.mjs`). Comparing them to the app's output for the same source, tag by tag with sorted attributes:

- **State:** every element and attribute of the engine's SVG is present in the app's SVG (0 only in the engine's). The app adds 6 elements: invisible hit-test shapes (`state-transition-hit`, `state-semantic-hit`) with `aria-label`s for selection.
- **Mindmap:** same pattern; the app adds hit shapes and `role`/`aria` attributes on text. The text elements are rewritten, so a byte comparison fails even though the geometry matches.
- **C4:** the app's SVG is taller (549 against 497 px) and has 95 elements against 79, including `<image>` elements with embedded PNG data for icons. The likely cause is that the app resolves C4 includes and sprites through its own bundled include library, which the raw engine run did not have; the cause was not isolated in this spike.

**Consequence for R3:** the CLI must render through the app's path (the sandboxed frame and worker, with its include library and sanitiser), not call `@plantuml/core` directly. The raw engine is close for simple kinds and visibly different for C4. For a before/after comparison this is also a plus: both sides go through the same path. For a report, hit-test shapes are invisible and harmless, but R3 should render with the interactive overlays off, or strip them, so the output is a plain picture.

### Fallback

Not needed to start. If the CI timings in R3 turn out too slow, the options in order of effort are: (1) render only diagrams whose source changed in the PR (already the plan), in parallel across two pages; (2) cache by content hash of source plus app version; (3) the JAR fallback from the plan (`--renderer jar`) for teams that already have Java and Graphviz, accepting that fonts and C4 sprites will differ from the app.

## 3. Risks

1. **CI render time is not proven.** The 5 s figure is a developer-machine result. Measure on a GitHub-hosted runner in R3, and keep the per-diagram time limit from section 6 of the plan.
2. **Reaching the app's renderer from a CLI is the real R3 work.** The renderer frame and worker are built for a page with a CSP, not for scripting. The spike drove the whole app through its UI and a dev-only module path (`/node_modules/.vite/deps/@codemirror_view.js`), which R3 must not do. R3 needs a small, supported entry: a built page (for example a `render.html` in the app build, same sandbox, no editor) that accepts source on a `postMessage` or a function call and returns the SVG. Whatever it exposes must keep the sandbox, CSP, no-network rule, sanitiser and include blocking exactly as they are. Spike this as the first R3 task before building the CLI around it.
3. **Bundling private packages for npm.** The workspace packages are private and export TypeScript. The published CLI should be one esbuild bundle with no runtime dependency on them. Licence notices for bundled third-party code (see `THIRD_PARTY_NOTICES.md`) must ship with it.
4. **Review depth differs from the plan's example** (section 1 above): retargeted sequence messages are not described as moves. Decide before R2 what the comment promises.
5. **Playwright's Chromium in CI** is a 150 MB download and a version coupling: the app's rendering depends on text metrics, and the app already measures with a font atlas when native metrics are unavailable. Pin the Chromium version in the Action and compare against the fixture SVGs in R3's gate.

## 4. Recommendation for R1

1. Create `packages/review-core` (private) with `lib` excluding DOM. Move `semantic-review.ts`, `c4-review.ts`, `state-review.ts`, `version-diff.ts`, `plantuml-theme.ts`, `diagram-kind.ts`, `c4-source.ts`, the `DiagramKind` type and the Markdown helpers; move their tests with them. Re-export from the old paths for one release of the change, then delete the shims in the same PR if the importer count (16 and 14 files) stays small.
2. Do the move as pure renames plus import rewrites, so `git log --follow` and the review diff stay readable. No behaviour change.
3. Add one Node-environment test in the package that loads two versions of the five fixture kinds and asserts the group titles above. It guards the "no DOM" property: it runs under `environment: "node"` and fails if a browser global creeps in.4. Keep R1 independent of the renderer. The R3 entry-point spike (risk 2) can run in parallel once R1 is merged, since it needs only the web app.
4. Do not publish or reserve any npm or GitHub name. R4 stays gated on the owner creating the npm and GitHub organisations.

## Spike scripts

Kept for reference in `scripts/spikes/`; none is wired into `package.json` or CI.

- `review-in-node.mjs` runs the review in Node (question 1).
- `probe-imports.mjs` lists what each entry point bundles for Node.
- `render-in-chromium.mjs` times ten diagrams in headless Chromium against a running app (question 2; needs the dev server, see the header).
