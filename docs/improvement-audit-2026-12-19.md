# Improvement audit: load time, bundle size, accessibility, code structure and killer features, 2026-12-19

Baseline: `main` at `5660b6ca` (#325, 19 December 2026). The deployed site `plantuml.brosenius.se` serves the same asset hashes as a local build of that commit, so it is current with `main`. #326 (`2bd479be`, CLI tests on macOS) merged while this audit was written; it changes only tests.

This audit follows `improvement-audit-2026-11-30.md`, which is closed: 35 of its 38 items are done, U3 is partly done on purpose, L1 and L6 were closed by a decision and S3 needed no action. Nothing here re-proposes an approach that a learning in `.trail/learnings/` ruled out, unless the finding says what new evidence changes that.

**Status (19 December 2026, first pass):** of the 46 findings, 19 are done, 5 are partly done (A1, A8, K1, K2, K7), 1 was skipped on purpose (L2) and 21 are not started. #328–#338 fixed L1, L3, L5, A2–A13, A15, C5, C6, K3 and K7a, and gave A1, K1 and K2 their first slice. L6 was fixed outside the repo, in the Cloudflare dashboard. Each item has a **Status** line below, and [What is still open](#what-is-still-open-19-december-2026) at the end lists what remains.

**Update (22 December 2026):** A8, A10, A12, A14 and C1 are done, A1 has its second slice, and C2 and K6 are partly done. The **Status** lines and the open list below say so.

## Method

- **Load time and bundle size.** A fresh `npm run build`. Chunk sizes with Node zlib (gzip level 6, brotli quality 11) and source attribution from the main chunk's source map. Timings in headless Playwright Chromium against `apps/web/dist` served with gzip and `max-age=14400`, as production does:
  - Cold (fresh context, service worker blocked), warm (HTTP cache) and service-worker-controlled.
  - Desktop 1280×800 unthrottled (7 runs), and a mobile profile: 412×823, 4× CPU slowdown, 1.6 Mbps down / 150 ms latency (5 runs).
  - Three loads per mode of the deployed site, plus `curl` for headers.
  - Every run seeds one sequence diagram. "Editor ready" is the editor becoming editable; "first preview" is the engine's first `result` message.
  - Other browser work ran on the machine at the same time, so treat absolute numbers as indicative. Run-to-run spread was small.
- **Accessibility.** axe-core 4 (tags wcag2a/aa, wcag21a/aa, wcag22aa, best-practice) injected with Playwright into the dev server, at 1280×800 and 375×812, light and dark:
  - Scanned: the first-run chooser, each of the 10 diagram kinds with and without an inspector open, and 8 dialogs.
  - Then scripted keyboard walks, focus checks, contrast computed from styles, reflow at 320×200 to 640×400, and target-size measurements.
  - Chromium only, and no real screen reader.
- **Code structure.** Read-only: `git ls-files`, `wc`, grep, `scripts/check-file-size.mjs`, and a TypeScript-compiler script for function sizes, import cycles (relative runtime imports, Tarjan) and exports never named outside their file. Churn from `git log --since=2026-10-01`. CI times from the 18–19 December `main` run.
- **Killer features.** An inventory of what the app does today (docs, code, learnings), then web research on competitors and demand, 2025–2026. Sources are linked in section 5. There is no telemetry, so every impact rating there is a judgement from market evidence, not measured use.

Effort: **S** < half a day, **M** one to three days, **L** a week or more, **XL** several weeks. Confidence: **Measured**, **Code-read**, **Unconfirmed**.

## Executive summary

The app is fast on desktop and solid in structure; the gaps are a slow first visit on a slow phone connection, a diagram that a screen-reader or keyboard user can barely work with, and a first session that fails for anyone without an existing supported diagram or an AI key.

| #   | Finding                                                                                                                                                        | Area     | Impact   | Effort | Status         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------- | ------ | -------------- |
| 1   | [K3](#k3-open-any-plantuml-file) Any PlantUML file that isn't one of the 10 kinds opens as a sequence diagram, or is refused                                   | Features | High     | M      | Done (#331)    |
| 2   | [K1](#k1-ai-first-drafts-from-a-description-a-file-or-an-image) The AI can change a diagram but not start one; nothing works without a key                     | Features | High     | M      | Done           |
| 3   | [A4](#a4-dark-theme-fails-contrast-on-core-controls) Dark-theme primary buttons, focus rings and Delete buttons fail contrast (2.5:1)                          | A11y     | High     | S      | Done (#330)    |
| 4   | [A3](#a3-gantt-puts-50-date-cells-in-the-tab-order-before-the-first-bar) 52 Tab presses before the first Gantt bar                                             | A11y     | High     | S–M    | Done (#334)    |
| 5   | [A2](#a2-selecting-an-element-sends-focus-to-the-code-editor-on-desktop) Selecting an element moves focus to the code editor, not the inspector                | A11y     | High     | M      | Done (#334)    |
| 6   | [L1](#l1-a-cold-first-preview-on-a-slow-connection-waits-11-s-for-the-engine) First preview after 11.4 s on a cold slow-4G visit, with nothing shown meanwhile | Load     | High     | S      | Done (#328)    |
| 7   | [L3](#l3-the-service-worker-pre-downloads-lazy-chunks-it-means-to-skip) The service worker pre-downloads lazy chunks that happen to be named `index-…`         | Load     | Med      | S      | Done (#328)    |
| 8   | [A1](#a1-the-rendered-diagram-has-no-semantics-as-a-whole) The rendered SVG has no name, role or outline; Class/Component elements are in the tab order twice  | A11y     | High     | M–L    | Slice 2 (done) |
| 9   | [K6](#k6-agent-and-ci-bridge-publish-the-cli-add-an-mcp-server) No way for AI coding agents to use the app's validation and review                             | Features | High     | L      | Partly         |
| 10  | [C1](#c1-adding-a-diagram-kind-touches-about-25-shared-files) Adding a diagram kind touches about 25 shared files                                              | Code     | High     | L      | Done           |
| 11  | [L2](#l2-the-engine-is-served-as-gzip-brotli-would-save-about-390-kb) Engine and main chunk reach browsers as gzip; brotli would save about 390 KB             | Load     | Med      | S–M    | Skipped        |
| 12  | [K2](#k2-mermaid-import) No Mermaid import, though Mermaid is what AI assistants and GitHub produce                                                            | Features | Med–High | M–L    | Done           |

## 1. Status of the 30 November audit

Closed by its sixth status pass (#325). Re-checked here and still in place: the app-shell outline painted from `index.html`, the engine preload, the lazy features and the bundle budget (L1–L4, D4); the hidden `h1`, skip links, `aria-current` tabs and 24/32 px close targets (U5); the per-kind workspace values and memoised shared components (D5). Nothing measured here has regressed against its description. U3 (the header at small sizes) is measured again as A7, now in height rather than width.

## 2. Load time and bundle size (L)

| Metric                                           | 30 Nov              | 19 Dec                                   |
| ------------------------------------------------ | ------------------- | ---------------------------------------- |
| Main chunk, raw                                  | 1,279 KB (deployed) | 1,226 KiB (−2 %)                         |
| Main chunk, gzip (budget script, level 9)        | 368.7 KiB after L2  | 375.4 KiB against a 385 KiB budget       |
| First paint, desktop, cold, deployed             | 1,268 ms            | 208 ms (median of 3)                     |
| Editor ready, desktop, cold / warm / SW (local)  | not measured        | 109 / 45 / 60 ms                         |
| First preview, desktop, cold / warm / SW (local) | about 1.0–1.9 s     | 344 / 272 / 293 ms; deployed cold 572 ms |
| Mobile profile, cold: FCP / LCP / first preview  | not measured        | 1.5 s / 6.3 s / 11.4 s                   |
| Mobile profile, warm / SW: first preview         | not measured        | 530 / 560 ms                             |
| Bytes fetched on a cold first load (15 requests) | not measured        | 2.19 MB as served                        |
| Service worker install precache                  | 86 assets, 17 MB    | 21 files, 3.16 MiB raw, 0.92 MiB gzip    |
| Long tasks over 50 ms, desktop                   | not measured        | none in the median run                   |

Chunks (raw / gzip / brotli, KiB): engine 6,985 / 1,380 / 1,038; Graphviz 1,412 / 590 / 470; main 1,226 / 376 / 301; `editor-vendor` 390 / 127 / 108; `diagram-engines` 213 / 64 / 55; `react-vendor` 188 / 59 / 51; renderer worker 182 / 65 / 58; CSS 190 / 34 / 27. The whole `dist` is 254 files, 16.0 MiB raw. No web fonts are shipped.

### L1. A cold first preview on a slow connection waits 11 s for the engine

**Status (19 December 2026):** done in #328: while the engine loads, the preview shows "Loading the diagram engine…" and a progress bar with the downloaded size. The wait itself is unchanged, and the 11.4 s cold slow-4G figure was not re-measured.
**Measured.** On the mobile profile the first preview arrives at 11.4 s (range 11.37–11.38 s) on a cold visit, against 0.34 s on desktop. Almost all of it is the download: about 2.2 MB gzip at 1.6 Mbps. The engine is already preloaded from `index.html`, and the editor is usable long before, but the preview pane shows nothing about the wait. Repeat visits are fast (0.53–0.56 s) because the engine is cached.

**Fix (S):** a progress state in the preview while the engine downloads ("Loading the diagram engine… 640 KB of 1.4 MB"), so a first-time visitor on a phone knows the app is working and can start typing. Every cut in engine bytes (L2) shortens the wait proportionally. Impact: High for first visits on phones and slow networks.

### L2. The engine is served as gzip; brotli would save about 390 KB

**Status (19 December 2026):** skipped on purpose. Cloudflare's brotli gave the engine 1,526,731 B against 1,454,171 B for our gzip, so there is nothing to gain. A request for the main chunk on 19 December gave 389,014 B in brotli against 391,831 B in gzip.
**Measured.** Cloudflare in front of GitHub Pages serves JavaScript as gzip even when the browser offers brotli: the engine is 1,454,171 B on the wire and the main chunk 388,219 B. A request offering only `br` gets the engine at 1,526,731 B, larger than gzip, so no brotli path is usable today. Brotli quality 11 locally gives 1,038 KiB for the engine and 301 KiB for the main chunk: about 390 KB less for the engine alone, about 2 s on the mobile profile.

**Fix:** first check whether a Cloudflare compression rule can serve brotli at the edge (S). If not, a host that serves precompressed `.br` files (M). Compressing the engine ourselves and decompressing in the loader is unproven: `DecompressionStream` has no brotli. Impact: Med.

### L3. The service worker pre-downloads lazy chunks it means to skip

**Status (19 December 2026):** done in #328: the entry chunk is now `assets/app-<hash>.js` and the service worker precaches only that. The install precache dropped from 21 files (0.92 MiB gzip) to 14 files (0.70 MiB).
**Code-read, sizes measured.** `SHELL_ASSET` in `apps/web/vite.config.ts:171-172` matches `index-[\w-]{8}.js`. The comment above it says lazy dialog chunks are cached on first use, but Vite names some lazy chunks `index-…` too, so the pattern matches seven of them: among them `index-CqW5O0Yp.js` (387 KB raw, 85 KB gzip) and `index-MKddgScQ.js` (367 KB, 82 KB). The install starts 150 ms after load (`apps/web/src/pwa.ts:131`) and on a slow first visit competes with the engine download for about 0.2 MB gzip.

**Fix (S):** match only the entry chunk named in the built `index.html`, and check that offline start still works (the `test:e2e:preview` PWA specs cover it). Impact: Low–Med.

### L4. The main chunk barely shrank and has 9.6 KiB of headroom

**Measured.** 1,226 KiB raw against 1,279 KB on 30 November; 375.4 KiB gzip against the 385 KiB budget. Desktop does not suffer (no long tasks, editor ready at 45–109 ms), but parse cost on phones and the next features will. Still in the main chunk by minified size, among others: `use-single-file-project` 14.9 KB, `document-format/validate.ts` 14.5 KB, `jira-integration` 13.4 KB, `fflate` 14.2 KB, `gitlab-client` 10.7 KB, `use-folder-project` 10.5 KB, `diagram-bulk-operations` 10.6 KB, `github-client` 8.7 KB, `use-embedded-project` 8.3 KB, `starter-examples` 11.4 KB.

**Fix (M):** load the Git and Jira clients, the zip and folder import path and the project hooks' file handling on demand, then lower the budget; add a bundle visualiser artifact to CI. Expect about 100–150 KB raw. Not proposed: lazy-loading `TaskInspector`, which the 1 December learning ruled out (the first click would lose its key handling), or deferring `App`'s hooks for time, which the 17 December learning measured as not worth it. These are byte moves, not render deferrals. Impact: Low on desktop, Med on phones and for growth.

### L5. Graphviz is not preloaded

**Status (19 December 2026):** done in #328: when the active kind lays out with Graphviz, the Graphviz download starts alongside the engine. Gantt, sequence, WBS and mindmap never fetch it.
**Code-read, size measured.** The built `index.html` preloads the engine, the worker and `openiconic.js`, not Graphviz (590 KiB gzip). The first class, component, use case or state diagram on a cold visit pays that download after the engine. Not timed in this audit.

**Fix (S):** when the restored active document needs Graphviz, start fetching it at idle after the first preview. Impact: Med for those kinds on cold visits.

### L6. Hashed assets are cached for only 4 hours

**Status (19 December 2026):** done outside the repo: the owner added a Cloudflare Cache Rule. On 19 December `curl` showed `cache-control: max-age=31536000` on `/assets/*.js` and `max-age=600` on `/`. The header has no `immutable`, which the fix asked for. No PR.
**Measured.** All JavaScript and CSS, hashed or not, carry `cache-control: max-age=14400` with no `immutable`; one asset showed `cf-cache-status: REVALIDATED`. The service worker covers repeat visitors; a plain browser visit after 4 hours revalidates every asset. **Fix (S):** a Cloudflare cache rule for `/assets/*` with a long TTL and `immutable`. Impact: Low.

### L7. One render-blocking 190 KiB stylesheet

**Code-read.** All CSS is one file (34 KiB gzip). Desktop first paint is unaffected (the inline boot styles paint at 12–20 ms), but it adds to cold mobile FCP. **Fix (M):** measure CSS coverage on first load first; split only chunks that just lazy dialogs use, without changing their order. Impact: Low.

**Checked and fine:** the engine preload, no web fonts, the app-shell outline, HTTP/2 on the deployed site, and the deployed site being current with `main`.

## 3. Accessibility (A)

**Strong:** every diagram element is a focusable `role=button` with a label; errors use `role=alert` and the status bar is a polite live region; dialogs trap focus and Escape returns focus to the opener; the ribbon tab pattern works; form fields in the inspectors are all labelled (no axe `label` violations).

axe results across the matrix (nodes per run):

| Rule                          | Impact   | Where                                                                                                                              |
| ----------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `color-contrast`              | serious  | Dark: primary buttons (2.54:1) in the chooser, Help, Reports, Version history; Delete buttons in 9 inspector scans. Light: 4 spots |
| `label-content-name-mismatch` | serious  | Every page (`.storage-status`); Gantt 15 nodes, 131 with a dialog open                                                             |
| `aria-prohibited-attr`        | serious  | Activity move handles (7); document theme preview (1)                                                                              |
| `target-size`                 | serious  | Mindmap inspector checkbox, 16×16                                                                                                  |
| `scrollable-region-focusable` | serious  | Help dialog `pre` on phone; `.cm-scroller` in two scans (timing-dependent)                                                         |
| `landmark-*` duplicates       | moderate | Only while a dialog or the chooser is open                                                                                         |
| `region`, `skip-link`         | moderate | Every page (5 and 2 nodes)                                                                                                         |
| `aria-allowed-role`           | minor    | `<form role="dialog">` in Settings and Document settings                                                                           |

### A1. The rendered diagram has no semantics as a whole

**Status (19 December 2026):** first slice done in #335: every kind's root `<svg>` is a `role="group"` with a name such as "Class diagram, 4 elements, 2 relationships". Class goes from 13 tab stops to 6 and Component from 17 to 8, with no duplicate targets. Relationship names carry both ends. Still open then: arrow-key movement between elements (roving tabindex), a text outline for every kind, and one stop per Class or Component member row. Activity's element count is looser than its tab stops.

**Status (22 December 2026):** second slice: in every kind except Gantt a rendered diagram is one Tab stop, and the arrow keys, Home and End move between its elements without selecting them (Mindmap keeps its own arrows; Gantt is unchanged). The diagram is described as "Use the arrow keys to move between elements", and "Skip to diagram" lands on the Tab stop. Still open: a text outline for every kind, and one element per Class or Component member row.

WCAG 1.1.1, 1.3.1, 4.1.2. **Measured.** On all 10 kinds the `<svg>` has no role, name or description (only sequence diagrams carry a `<title>`). Class and Component expose each element twice in the tab order (`g` and `rect`, both "Select class Order") plus "Connect from X" handles: 13 tab stops for 5 elements, with no roving tabindex. Relationship labels don't say what they join ("Select composition relationship"), except in C4 ("from Customer to Web app"). Only Gantt has a text view of the diagram ("Tasks").

**Fix:** name the SVG ("Class diagram, 5 elements, 2 relationships") as a labelled group; one tab stop into the diagram with arrow keys between elements; remove the duplicate `g`/`rect` targets; put both endpoints in relationship labels (M). A readable outline view for every kind, built on `use-diagram-outline-entries`, is the full answer (L). Impact: High: this is the central accessibility question for a diagram tool.

### A2. Selecting an element sends focus to the code editor on desktop

**Status (19 December 2026):** done in #334: Enter or Space on an element focuses the inspector heading, and Escape or Close returns focus to the element. A pointer click still jumps to the editor, on purpose. Inspector focus for sequence, activity, WBS, C4 and state is not covered by its own test.
WCAG 2.4.3, 3.2.1, 4.1.2. **Measured.** Pressing Enter on a diagram element puts focus in the PlantUML source editor for 9 of 10 kinds; the inspector opens but gets no focus. A use case relationship loses focus to `body`. To reach the inspector a keyboard user must leave the editor (Escape, Tab, see A6) and tab through the preview again. On phones the inspector sheet does take focus, correctly. Gantt bars show neither `aria-pressed` nor a selected class when selected.

**Fix (M):** on desktop, move focus to the inspector's heading or first field, as the phone sheet does, and keep Escape returning to the element; add `aria-pressed` to Gantt bars; fix the use case relationship case. Impact: High.

### A3. Gantt puts 50 date cells in the tab order before the first bar

**Status (19 December 2026):** done in #334: each Gantt date row is one roving tab stop (arrow keys, Home and End move between days), and the footer dates follow the bars. Tab presses from Zoom in to the first bar went from about 52 to at most 12. The remaining stops are the 5 day-width controls and dependency arrows.
WCAG 2.4.1, 2.4.3. **Measured.** On the default four-week sample the preview has 59 tab stops: 50 date cells (each day twice, header and footer, labelled "Highlight 2026-12-14" with visible text "14"), 5 day-width controls and 4 task bars. The first bar is 52 Tab presses after "Zoom in", and longer plans make it worse. Once on a bar, arrow keys and the "Tasks" view work well.

**Fix (S–M):** make each date row one tab stop with arrow keys inside, or take the dates out of the tab order and offer "Highlight date" from the task menu; put the bars first in DOM order. Impact: High.

### A4. Dark theme fails contrast on core controls

**Status (19 December 2026):** done in #330: `--accent-fill` takes white-text buttons from 2.54:1 to 5.17:1, danger text goes from 3.85:1 to 6.72:1, and focus rings in the diagram use `#2563eb`. Ratios were computed from the colours; axe was not re-run.
WCAG 1.4.3, 1.4.11, 2.4.7. **Measured.** The dark accent `#60a5fa` (`apps/web/src/styles/01-shell-and-collaboration.css:310` and `:341`) is used:

- as the fill of primary buttons with white text: 2.54:1 (chooser, Help, Reports, "Create version", the command palette's selected row at 1.95:1);
- for focus rings and selection strokes on diagrams, which stay on a white background in dark mode: 2.54:1 (light mode's `#2563eb` gives 5.17:1).

The inspectors' Delete button is `#dc2626` on `#111318`: 3.84:1.

**Fix (S):** a darker primary fill or dark text in the dark theme; a brighter danger colour; a two-tone focus and selection ring on diagrams so it works on any diagram background. Impact: High: every primary action in dark mode.

### A5. The code editor shows no focus in dark mode

**Status (19 December 2026):** done in #330: `.cm-editor.cm-focused` has a 2 px accent ring in both themes.
WCAG 2.4.7. **Measured.** The editor keeps CodeMirror's default `1px dotted rgb(33,33,33)` on a `rgb(25,28,35)` background, about 1.1:1, so only the caret shows; every other control has a 2 px accent ring. **Fix (S):** give `.cm-editor.cm-focused` the same ring. Impact: Med.

### A6. Tab cannot leave the code editor, and the way out is not shown

**Status (19 December 2026):** done in #330: "Tab indents. Esc then Tab leaves the editor." is in the editor's description and title, and in Help.
WCAG 2.1.2. **Measured.** `indentWithTab` (`apps/web/src/CodeEditor.tsx:517`) keeps Tab and Shift+Tab in the editor. Escape then Tab does leave, and "Skip to diagram" exists, but no in-app text says so. **Fix (S):** say "Esc then Tab leaves the editor" in the editor's hint and Help. Impact: Med.

### A7. At 400 % zoom on a laptop, the chrome fills the screen

**Status (19 December 2026):** done in #336: below 500 px of height the page scrolls and the workspace is at least 300 px tall (at 320×200 it was 0). The diagram chooser at 320×200 is still poor, because its sticky tabs cover the list.
WCAG 1.4.10. **Measured.** At 320×200 CSS px (a 1280×800 screen at 400 %), the workspace starts at y = 219 with height 0, and the page does not scroll, so the editor and preview are unreachable. At 200 % the workspace gets 154 of 400 px. Portrait phones are fine (workspace from 167 px of 812). This is the U3/L6 header decision of 30 November seen in height rather than width.

**Fix (M):** below a viewport height of about 500 px, collapse the ribbon and file line, or let the chrome scroll with the page. Impact: High for low-vision users on laptops.

### A8. Remaining light-theme contrast failures

**Status (22 December 2026):** done in #336 and #341: the six listed light-theme items pass, including the amber Gantt bar through a new outline, and so do dark-theme "Unclassified" in Version history, the "Closed workday" legend and the amber unsaved-changes dot.
WCAG 1.4.3, 1.4.11. **Measured.** The chooser's "Examples" kind label 4.12:1 (7.5 pt); the command palette's selected-row hint 3.34:1; a Version history label 3.97:1; read-only inspector inputs 2.85:1; Gantt closed-day header text `#989898` on white 2.88:1; the amber Gantt bar `#f59e0b` on white 2.15:1 (whether bars also have a darker outline was not checked). **Fix (S).** Impact: Med.

### A9. Accessible names that don't start with the visible text

**Status (19 December 2026):** done in #330: the storage status, Gantt date cells and the phone "Open task" buttons now start with their visible text.
WCAG 2.5.3. **Measured.** The storage status reads "Autosaved in this browser" but is named "Browser storage: …" (`apps/web/src/StorageStatus.tsx:95`), on every page; Gantt date cells ("Highlight 2026-12-14" for "14"); phone "Open task X" buttons. **Fix (S):** start each name with the visible text. Impact: Med for speech-input users.

### A10. Small pointer targets

**Status (22 December 2026):** done in #338 and #341: the listed targets are now at least 24 px, including the Activity connect handles, Class move handles and Mindmap nodes. The Activity move handle drops below 24 CSS px under 50 % zoom.
WCAG 2.5.8. **Measured.** The code/diagram divider is 5 px wide and the properties-panel resize 8 px; inspector section headers 17 px tall; checkboxes 16×16 (Mindmap) and 45×13 (Class); Activity move handles 12×12; the timeline slider 12 px tall; phone "Expand ribbon" 22×32 and Help 23×32. The spacing exception was not evaluated. **Fix (S):** larger hit areas. Impact: Low–Med.

### A11. Drags without a keyboard alternative

**Status (19 December 2026):** done in #336: the Sequence participant inspector has "Move left" and "Move right". Class and Component already had a package select, so only its labels changed.
WCAG 2.5.7. **Measured** for Sequence: the participant drag handle ignores arrow keys, and the participant inspector has no move control. **Code-read:** dragging a class or component into a package has no keyboard equivalent. Gantt (Alt+arrows), Mindmap and Class, Activity and Use case reordering do have keyboard moves, documented in Help only. **Fix (S–M):** "Move left/right" in the participant inspector and "Move to package" in the Class and Component inspectors. Impact: Med for Sequence, Low otherwise.

### A12. ARIA validity and landmark noise

**Status (22 December 2026):** done in #338 and #341: dialog roles sit on the wrapper, not the form, generic elements lose `aria-label`, dialog landmarks are flattened and the background is `inert` behind every modal.
WCAG 4.1.2, 1.3.1. **Measured.** `<form role="dialog">` in Settings and Document settings; `aria-label` on a plain `div` and on 7 Activity `rect` handles; the chooser and dialogs carry their own `banner`/`contentinfo`; modal dialogs rely on `aria-modal` without making the app `inert`; preview errors are announced twice (preview and status bar). **Fix (S).** Impact: Low.

### A13. Skip links point at ids that don't exist

**Status (19 December 2026):** done in #330: the skip links sit in a labelled `nav`, and `id="editor"` and `id="diagram"` now exist.
WCAG 2.4.1 (still met through script). **Code-read and measured.** `href="#editor"` and `href="#diagram"` in `apps/web/src/app/SkipLinks.tsx:25,28` match no element id; an `onClick` handler moves focus. **Fix (S):** give the targets those ids, and put the links in a landmark. Impact: Low.

### A14. Most inspectors have no heading

**Status (22 December 2026):** done in #339: every inspector has an `h2`, which keyboard selection focuses.
WCAG 1.3.1, 2.4.6. **Measured.** Only the WBS and Mindmap inspectors contain a heading; the other 8 are labelled `aside`s without one. **Fix (S):** an `h2` per inspector. Impact: Low.

### A15. "Centre on today" ignores reduced motion

**Status (19 December 2026):** done in #330: "Centre on today" scrolls instantly under `prefers-reduced-motion`.
WCAG 2.3.3 (AAA). **Code-read.** `apps/web/src/DiagramPreview.tsx:726` scrolls with `behavior: "smooth"` regardless of `prefers-reduced-motion`; the two existing reduced-motion blocks cover remote-edit flashes only. **Fix (S).** Impact: Low.

## 4. Code structure (C)

| Metric                                   | 30 Nov           | 19 Dec                                                                          |
| ---------------------------------------- | ---------------- | ------------------------------------------------------------------------------- |
| `App.tsx` lines                          | 3,515            | 2,784 (the `App` function alone is 2,627)                                       |
| Hook calls in `App`                      | 175              | 138: 52 `useState`, 22 `useRef`, 20 `useEffect`, 12 `useMemo`, 32 `useCallback` |
| Files over the 1,000-line ceiling        | 11, all budgeted | 11, every budget equal to the file's size                                       |
| Source lines, non-test (web / packages)  | —                | 106,169 / 17,500                                                                |
| Test files (unit / e2e specs)            | —                | 440 / 169                                                                       |
| Import cycles (relative runtime imports) | —                | 0 across 1,128 files                                                            |
| Functions over 200 / 100 lines           | —                | 87 / 201                                                                        |
| TODO/FIXME/HACK                          | —                | 0                                                                               |
| CI wall time on `main`                   | —                | about 30 min, set by the browser-coverage shards (21–27 min); validate 4 min    |

Largest functions: `App` 2,627 lines; `DiagramPreview` 2,128; `CodeEditor` 1,209; `DeliveryScenarioDialog` 883; `JiraDialog` 881; `SequenceDiagramPreview` 817; `WbsDiagramPreview` 788; `decorateCanonicalGanttDocument` 768. Most-changed since 1 October: `App` (106 commits), `DiagramPreview` (53), `HelpDialog` (46), `CodeEditor` (28). The files both large and frequently changed are `App`, `DiagramPreview`, `CodeEditor`, `SequenceDiagramPreview`, `WorkspaceDiagramPane`, `DiagramDialogs`, `RibbonChrome`, `use-app-commands`, `NewDocumentDialog` and `workspace-storage`.

### C1. Adding a diagram kind touches about 25 shared files

**Status (22 December 2026):** done in #342 to #370: a kind registry supplies the per-kind UI and analysis, a check guards against kind switches outside it, and `docs/adding-a-diagram-kind.md` describes how to add a kind.
**Measured.** `diagramKind ===`/`!==` appears 145 times in `apps/web/src` (grep, tests included), and there are 49 `switch` statements on a kind. The state kind (#190–#193) touched about 25 shared files outside its own folder: `App`, `AddMenu`, `HelpDialog`, `NewDocumentDialog`, `DiagramDialogs`, `RibbonChrome`, `StatusBar`, `WorkspaceDiagramPane`, `WorkspaceMain`, `build-source-editor`, `build-stage-dock`, `lazy-previews`, `lazy-diagram-dialogs`, `use-app-commands`, the outline and stage-selection hooks, and the diagnostics, repairs, tags and language-extension modules. The #266 capability table (`packages/review-core/src/diagram-capabilities.ts`, 8 flags) answers "which kinds can do X", not where each kind's UI comes from.

**Proposal (L, incremental):** a kind registry in the web app that holds, per kind, the lazy preview, inspector, dialogs, outline entries, stage dock, add-menu items, commands and ribbon groups, with the switches replaced by lookups. Start with `RibbonChrome`, `use-app-commands`, `AddMenu` and the outline hook. Keep it lazy-import based and free of module-level `Map`/`Set` constants, which the 6 December learning showed pull code into the main chunk. It also makes K3's generic kind cheap. Impact: High.

### C2. `App` is still one 2,627-line component

**Status (22 December 2026):** partly done in #343 to #372: `App.tsx` is at 2,373 lines. The target of under 1,800 is not reached.
**Measured.** 52 `useState` and 22 `useRef` remain. `WorkspaceMain` is the one shared component #322 left unmemoised, because its `renderSourceEditor` prop reads about 50 `App` values. Not re-proposed: splitting into `<Kind>Workspace` components (hooks were chosen to keep lazy chunks lazy) or lazy-loading the task inspector (ruled out 1 December).

**Proposal (L, in steps):** move dialog and panel flags into a dialog hook; gather the source editor's selection, highlight and repair-request state into one `useSourceEditorState` that returns one memoised value; pass it to `WorkspaceMain` so it can be memoised. Lower the `App` budget after each step; aim for under 1,800 lines. The existing `useSyncExternalStore` stores (`cursor-store.ts` and 11 others) show the pattern for state read deep down. Impact: High.

### C3. Very large functions in the most-changed components

**Measured.** In `DiagramPreview`, `startDrag` alone is 465 lines (`apps/web/src/DiagramPreview.tsx:852`). `decorateCanonicalGanttDocument` is 768 lines and `expandIncludes` 434. **Proposal (M each):** extract the drag gestures into hooks per gesture family (start with `startDrag`), the Gantt overlay decoration into named passes, and the editor's extension setup into the existing `code-editor-setup.ts`; lower the budgets by what moves. Impact: Med–High.

### C4. Per-kind previews repeat the same handlers

**Code-read (signatures only).** Class, State, C4 and Use case previews each define their own click-to-select, context-menu and hit-test handlers. **Proposal (M):** one shared hook, after C1, once two of the handlers have been diffed to confirm they match. Impact: Med.

### C5. Overlapping stable-value helpers

**Status (19 December 2026):** done in #329: the identity-comparing helper is now `useIdenticalList`, `useStableHandlers` is built on `useStableActions`, and `useStableMap` and `useStableSet` moved into `use-stable-value.ts`. Behaviour is unchanged.
**Measured.** Two different exported `useStableList` functions: `apps/web/src/use-stable-handlers.ts:35` compares items by identity, `apps/web/src/use-stable-value.ts:72` stabilises objects by position; both are used. There are three latest-callback mechanisms (`useStableHandlers`, which writes its ref during render only; `useStableActions`, which also sets it in an insertion effect; `memoStable`), and `WbsDiagramPreview.tsx` defines its own `useStableMap` and `useStableSet`. **Proposal (S):** rename one `useStableList`, move the WBS helpers next to `use-stable-value.ts`, and build `useStableHandlers` on `useStableActions` so there is one policy. Impact: Low–Med.

### C6. Unused components and exports

**Status (19 December 2026):** done in #329: `ActionMenu`, `UnsupportedSyntaxPanel` and `WorkspaceHint` are deleted with their CSS.
**Measured.** `ActionMenu`, `UnsupportedSyntaxPanel` and `WorkspaceHint` are not used outside their own files. A name-count heuristic finds 103 of 1,961 exported functions and constants never named outside their file (it can't see dynamic use, and counts test-only exports). **Proposal (S):** delete the three components; run `knip` in CI as a report before enforcing it. Impact: Low.

### C7. `packages/shared` is not a package

**Measured.** It has no `package.json`; the web app and the collaboration worker import it by relative path (`../../../packages/shared/src/…`, 7 import lines). State diagnostics (`diagram-state-issues.ts`, 328 lines) have no package twin, so the CLI cannot run them. **Proposal (S–M):** make `shared` a workspace package or move its two files to their users; move state diagnostics into `diagram-state` if the CLI should check state diagrams. The generic brace and quote checks stay in the web app, as the 4 December learning decided. Impact: Med.

### C8. 492 files directly in `apps/web/src`

**Measured.** `features/` has 16 folders, but per-kind files still sit at the top level (`gantt-*` alone is 47 files). **Proposal (M):** move one kind at a time into `features/<kind>/` with `git mv` and import rewrites, one mechanical PR per kind, after C1. Impact: Med.

### C9. Unit-test gaps in the app shell

**Measured (name match).** 28 source files over 400 lines have no same-name unit test, among them `App`, `SequenceDiagramPreview`, `DiagramDialogs`, `WorkspaceDiagramPane`, `RibbonChrome`, `use-app-commands`, `AddMenu` and `WorkspaceMain`. Most are covered by e2e and merged browser coverage, so this is a unit-gap list, not a coverage figure. **Proposal (M):** unit tests for the pure `app/build-*.ts` and `app/use-*.ts` modules first. Impact: Med.

### C10. Styles

**Measured.** 24 chunks, 10,764 lines, 7 `!important`. Chunks 01–13 are 520–870 lines each; 14–24 are small and per feature. **Proposal (S):** new feature CSS gets its own numbered chunk rather than growing 01–13; a stylelint duplicate-selector report. Never reorder chunks. Impact: Low.

### C11. Tooling ratchets

**Code-read.** TypeScript runs `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, but not `noImplicitOverride`, `noFallthroughCasesInSwitch` or `noImplicitReturns`. ESLint has no import-cycle, `max-lines-per-function` or `no-restricted-imports` rule, and `react-hooks/exhaustive-deps` only warns. File budgets all sit exactly at the file's size, so a shrink goes unnoticed until someone lowers the number. **Proposal (S):** lock in zero cycles with a cycle rule; a `max-lines-per-function` warning at 400 as a ratchet; forbid relative imports into `packages/`; make `check-file-size.mjs` report slack. Impact: Low–Med.

## 5. Killer features (K)

### What the app is today

| Area                 | What exists                                                                                                            | State                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Diagram kinds        | 10 with visual editing and inspectors: Gantt, Sequence, Use case, Class, Component, Activity, WBS, Mindmap, State, C4  | Mature, depth varies by kind                                       |
| Other PlantUML kinds | None: see K3                                                                                                           | Gap                                                                |
| Editor               | Highlighting, diagnostics, quick fixes, completion, rename, outline, format                                            | Mature                                                             |
| Rendering            | The official `@plantuml/core` engine in a sandboxed frame and worker, offline                                          | Mature                                                             |
| Includes             | Bundled C4, devicons, Kubernetes, bootstrap icons; relative includes from the document or its Git origin               | Good; no AWS/Azure/GCP (licences)                                  |
| AI                   | Your own Anthropic, OpenAI or xAI key; edits a selection or the diagram; every proposal checked, rendered and reviewed | Polished for editing; cannot create                                |
| Review               | Semantic review for all 10 kinds: version history, document review, AI proposals, patch and report export              | Polished                                                           |
| Projects             | `.pumlu` multi-diagram documents with links; WBS↔Gantt two-way sync and coverage                                       | Polished for WBS and Gantt                                         |
| Planning             | Resources, capacity, critical path, baselines, Delivery Scenario Lab, progress forecast, report catalogue              | Unusually deep for a diagram tool                                  |
| Jira                 | Cloud import, change review, publishing, live status of linked tasks                                                   | Built                                                              |
| Git                  | GitHub and GitLab: open one file, propose a PR/MR, deep links                                                          | Partial: no repository browser, no multi-file PR                   |
| CI                   | `packages/cli`: `check`, `review --base`, `report`; GitHub workflow and GitLab template                                | Built, not published (`private: true`)                             |
| Collaboration        | Live rooms, editor and viewer links, presence, per-person checkpoints                                                  | Built; no comments                                                 |
| Export and sharing   | SVG, PNG, PDF, Markdown, Confluence markup, plantuml.com URL, HTML snapshot                                            | Good; no link that opens the app, no decoding of plantuml.com URLs |
| Presentation         | Stage mode                                                                                                             | Frozen by decision (5 December)                                    |
| PWA                  | Installable, offline start, file handling, external-change merge, recovery journal                                     | Polished                                                           |

### What changed in the market in 2026

- **PlantUML went in-browser itself.** Browser-only editors (23 March), `@plantuml/core` on npm (26 May) and `@plantuml/mcp-js`, an MCP server with no Java (9 June) ([plantuml.com/news](https://plantuml.com/news)); an official extension renders PlantUML on GitHub ([plantuml-for-github](https://github.com/plantuml/plantuml-for-github)), not yet in PR diffs. The official editors are plain split panes ([js-plantuml editors](https://plantuml.github.io/plantuml/js-plantuml/index-collection.html)). "Runs locally, no server" is no longer a differentiator on its own; visual editing, semantic review, planning and validation are.
- **Mermaid owns the AI and docs layer.** GitHub renders it natively ([roadmap](https://github.com/github/roadmap/issues/372)) and assistants answer in it by default ([Atlassian community](https://community.atlassian.com/forums/App-Central-articles/Why-Mermaid-Wins-the-Text-to-Diagram-Standard-in-the-AI-Era-and/ba-p/3266528), [dev.to 2026 comparison](https://dev.to/levi_liu/mermaid-vs-plantuml-in-2026-which-to-pick-for-engineering-docs-59dm)). draw.io ([blog](https://www.drawio.com/blog/mermaid-diagrams.html)), Excalidraw and Lucid ([October 2026 notes](https://community.lucid.co/product-updates/lucid-suite-release-notes-october-2026-14245)) import Mermaid as editable shapes, and users keep asking for it ([Miro idea](https://community.miro.com/ideas/editable-mermaid-diagrams-not-images-25428), [Lucid idea](https://community.lucid.co/ideas/convert-diagram-as-code-to-draggable-shapes-12112)). No Mermaid→PlantUML converter was found.
- **AI first drafts from text, files and images are standard:** Mermaid's AI generator ([ecosystem](https://mermaid.js.org/ecosystem/mermaid-chart.html)), Eraser's DiagramGPT and codebase diagrams ([docs](https://docs.eraser.io/docs/codebase-diagrams)), draw.io's Generate tool ([August 2026](https://www.drawio.com/blog/generate-diagram-tool)), Lucid's image import and prompt attachments ([May 2026](https://lucid.co/blog/lately-at-lucid-may-2026), [June](https://community.lucid.co/product-updates/lucid-suite-release-notes-june-2026-13650), [July](https://community.lucid.co/product-updates/lucid-suite-release-notes-july-2026-13796)). Image→UML is shown feasible in research ([arXiv 2404.11376](https://arxiv.org/html/2404.11376v2), [arXiv 2512.02170](https://arxiv.org/html/2512.02170v2)).
- **MCP is the new distribution channel:** Mermaid Chart ([listing](https://mcpservers.org/remote-mcp-servers/mermaid-chart)), [draw.io](https://www.drawio.com/mcp/), Lucid ([SD Times](https://sdtimes.com/ai/lucid-software-advances-mcp-server-offering-and-lucid-ai-capabilities-debuts-process-agent-to-boost-speed-and-clarity-across-teams/)), [Structurizr](https://docs.structurizr.com/ai), and community PlantUML servers that only call plantuml.com ([infobip](https://mcpservers.org/en/servers/github-com-infobip-plantuml-mcp-server), [uml-mcp](https://mcpservers.org/servers/antoinebou12/uml-mcp)). None validates meaning or reviews a change.
- **The VS Code PlantUML extension still needs Java or a server**, and server previews fail intermittently ([vscode-plantuml](https://github.com/qjebbs/vscode-plantuml/), [issue 567](https://github.com/qjebbs/vscode-plantuml/issues/567), [forum](https://forum.plantuml.net/19973/performances-issues-with-plantuml-com-server)).
- **PlantUML's chronic complaint is layout control** ([layout write-up](https://pgpbpadilla.github.io/plantuml-diagram-layout), [layout optimisation](https://youngunghan.github.io/scitechblog/posts/plantuml-layout-optimization); blog-level sources).
- Unverified: a search snippet says draw.io is phasing out PlantUML in favour of Mermaid; the page returned 404.

### Top 5

1. **[K3](#k3-open-any-plantuml-file) Open any PlantUML file.** Foundational and cheap: the strategy's own test is that "one existing `.puml` file" gives a successful first session, and today many real files don't.
2. **[K1](#k1-ai-first-drafts-from-a-description-a-file-or-an-image) AI first drafts**, including a no-key "copy the prompt" path. The biggest activation lever: every competitor starts from a prompt, a file or an image.
3. **[K6](#k6-agent-and-ci-bridge-publish-the-cli-add-an-mcp-server) Agent and CI bridge.** Puts the app's validation and review where diagram work now happens: inside AI coding tools.
4. **[K2](#k2-mermaid-import) Mermaid import.** Reaches the largest pool of diagram-as-code users and gives Mermaid Gantt users the planning stack.
5. **[K4](#k4-repository-workspace) Repository workspace.** Turns one-file visits into the place where a repository's diagrams are maintained.

Suggested order: K3 → K1 (copy-prompt first) → K7a → K2 (sequence and Gantt first) → K6 (after the decision to publish the CLI) → K4.

### K1. AI first drafts from a description, a file or an image

**Status (19 December 2026):** slice 1 done in #333: "Ask AI" without a key opens a copy-prompt dialog, and the pasted reply is checked and reviewed. The New document chooser has "Describe it (optional)", which creates the starter and opens the AI dialog in create mode. Slice 2 (22 December 2026) adds text material to a new draft: pasted or loaded code, an OpenAPI description or SQL, up to 100 KB, on both the provider and the copy-prompt path, with a warning when it seems to contain secrets. A description is then optional. Slice 3 (22 December 2026) adds one image to a new draft (a photo of a whiteboard, a screenshot or an exported diagram): chosen, pasted or dropped, prepared in the browser, shown in "What will be sent", and attached by the user on the copy-prompt path, which finishes K1. Ask AI used to open Settings when no key was set.
**Problem:** the AI only changes a diagram that exists; `NewDocumentDialog` has no AI entry, `AiEditDialog` takes no attachments, and without your own provider key the feature is closed. **Verified:** the chooser has no AI entry.

**In the app:** a "Describe it…" field per kind in the chooser, with optional pasted code, OpenAPI or SQL text, or an image for vision-capable providers. The proposal reuses `features/ai-edits` unchanged (per-kind rules in `prompt.ts`, `proposal-checks.ts`, the render check, `WhatWillBeSent`) and arrives as one "Create diagram" group in the review. **No-key path:** "Copy prompt for your own assistant" builds the same per-kind prompt; the reply is pasted back and goes through the same checks and review: no key, no network, no cost.

**Why it wins:** others drop an unchecked draft on a canvas; here the draft is validated, rendered and reviewed, and is plain PlantUML. That keeps the 20 November and 5 December decision against whole-diagram AI without review. **Impact:** High (activation). **Effort:** M for text and copy-prompt; M more for attachments and images. **Risks:** images and code leave the device, so `WhatWillBeSent` must show them; request size limits; local models stay blocked by the CSP unless a deployer adds the host (15 December learning).

### K2. Mermaid import

**Status (19 December 2026):** slice 1 done in #337: a new `packages/mermaid-import` converts Mermaid sequence diagrams and Gantt charts, with a report of what was dropped. Pasting into an empty editor or opening a `.mmd` file offers the conversion. Slice 2 (22 December 2026) adds class diagrams and slice 3 (22 December 2026) State diagrams. Slice 4 (22 December 2026) adds flowcharts: one that can be nested becomes an Activity diagram, any other a Component diagram that keeps the graph. Text on ordinary links and on the way out of a repeat loop is now kept in Activity (22 December 2026), so it no longer sends a chart to Component. Slice 5 (22 December 2026) adds mindmaps, so all the converters named here are done as of 22 December 2026. K2 done 22 December 2026: a `.mmd` or `.mermaid` file dropped on the main window or the start screen, or opened from the operating system with the installed app, is converted into a new document with its report.
**Problem:** Mermaid users (from ChatGPT, Copilot, GitHub) can't reach PlantUML's richer kinds or this app's planning, forecasting and Jira stack. **In the app:** detect a Mermaid header on paste or import and convert deterministically in a new package beside `packages/diagram-*`: `sequenceDiagram`→Sequence, `classDiagram`→Class, `stateDiagram`→State, `flowchart`→Activity, `gantt`→Gantt, `mindmap`→Mindmap, with a "what was dropped" report like the WBS→Gantt one. Export to Mermaid later, if asked. **Why it wins:** no PlantUML editor imports Mermaid; Mermaid Gantt into this planning stack is unique. **Impact:** Med–High (acquisition). **Effort:** M for sequence and Gantt, L for all six. **Risks:** fidelity edge cases; never claim a lossless conversion.

### K3. Open any PlantUML file

**Status (19 December 2026):** done in #331: a generic `"plantuml"` kind opens every `@start…` family, and the "sequence" fallback is gone. The misclassification was reproduced in the app before the change. Left out on purpose: a chooser entry, a starter and AI rules for the kind. Files with this kind are rejected by older app builds. Since 22 December 2026, entity-relationship files open in the Class editor, not as this kind.
**Problem (verified in code):** `importedDiagramKind` in `apps/web/src/import-source.ts:4-16` recognises only `@startuml`, `@startgantt`, `@startwbs` and `@startmindmap`, and returns `detectDiagramKind(source) ?? "sequence"`. A Timing, Object, Deployment, ER, Archimate or nwdiag diagram inside `@startuml` is therefore treated as a sequence diagram (with sequence diagnostics, tools and AI rules), and `@startjson`, `@startyaml`, `@startsalt` and the other families are not recognised. Not yet observed in the UI; one manual check before building.

**In the app:** a generic `"plantuml"` kind in `review-core`'s `DiagramKind`: source editing, rendering, engine diagnostics, export, history and line-level review, without visual tools, routed through `diagram-capabilities.ts` so menus hide what doesn't apply; accept every `@start…` family on import and drop; generic PlantUML rules in the AI prompt. **Impact:** High (activation for people with existing repositories; it also enables an ER importer). **Effort:** M, less after C1. **Risks:** every per-kind table needs a "none" row.

### K4. Repository workspace

**Problem:** teams keep many `.puml` files in Git, but the app opens one file per deep link. **In the app:** "Open repository" (GitHub or GitLab tree via the existing token flow in `features/git`, or a local folder via `use-folder-project.ts`); a file navigator, project-wide search, find usages and rename across files (extending `features/rename` and the include environment); one review across all changed files; "Propose changes" as one PR or MR with several files; the CLI's `check` rules run over the whole repository. **Why it wins:** semantic review across files and one PR, in the browser, with no server; Confluence apps charge for Git sync ([marketplace](https://marketplace.atlassian.com/apps/1215115/plantuml-diagrams-for-confluence)). **Impact:** High (retention). **Effort:** L. **Risks:** API rate limits, token scopes, large repositories; GitLab is tested only against mocks so far.

### K5. Edit and review in place on GitHub and GitLab

**Problem:** PR reviewers see `.puml` changes as text. **In the app:** (a) ask the official `plantuml-for-github` extension for an "Open in editor" hook that uses the existing `#open=github…` links (S, outreach); (b) an own extension that renders before and after with semantic review groups on the PR's "Files changed" page (L–XL, plus store review and upkeep). **Impact:** High virality for (b), Low for (a). **Risks:** GitHub page changes, overlap with the official extension.

### K6. Agent and CI bridge: publish the CLI, add an MCP server

**Status (22 December 2026):** partly done in #348 to #373: the CLI is named `plantuml-studio`, has `check`, `review`, SARIF output and an MCP server, and has a publish workflow. It is not on npm yet.
**Problem:** developers now draw with Claude Code or Cursor, and agents write PlantUML blind; the official MCP server renders but doesn't check meaning, review or fix. **In the app:** publish the CLI (an open owner decision, B6); add `mcp` mode with `check` (the language and diagram diagnostics), `fix` (the repairs, which first move out of `apps/web`), `review(base, head)` (`buildReviewGroups`) and `render` (SVG via `@plantuml/core` in Node, which could also remove the report's Playwright dependency); a `render` command that writes SVGs for READMEs and docs. **Why it wins:** the only PlantUML MCP server with semantic validation and change review, local and keyless. **Impact:** High (acquisition through MCP directories, relevance in AI workflows). **Effort:** L. **Risks:** a support commitment; moving web-only code into packages; Node rendering parity is unverified.

### K7. Links that open the app, and decoding other tools' links

**Status (19 December 2026):** (a) done in #332: pasted plantuml.com, PlantText and Kroki links are decoded locally and never fetched. (b) "Copy app link" was done on 22 December 2026: the link holds the diagram after `#`, opens read-only and offers "Edit a copy".

**(a, S)** Decode pasted plantuml.com, PlantText and Kroki URLs into source: `apps/web/src/render/deflate.ts` only encodes today, and `DecompressionStream('deflate-raw')` decodes. **(b, M)** "Copy app link": the source compressed into the URL fragment, opened read-only, then "Edit a copy": option B of the snapshots plan, deferred until use rather than rejected. **Impact:** Med (each shared diagram becomes a visit). **Risks:** fragment length; encoding is not encryption; a shared link must open read-only and never fetch remote includes by itself.

### K8. Comments anchored to diagram elements

Threads keyed to element aliases in the `.pumlu` document, synced through the collaboration room, marked stale after edits, included in snapshots and review reports. Listed in the strategy's first feature set; standard in Lucid, Miro and IcePanel. **Impact:** Med for teams, Low today. **Effort:** L. **Risks:** document-format versioning, anchor stability, moderation.

### K9. Deterministic importers from code and data

OpenTelemetry or Jaeger trace JSON → Sequence; SQL DDL → ER (needs K3); docker-compose or Kubernetes YAML → Component or Deployment; TypeScript or Java signatures → Class. Precedents: Lucid ERD from schema, Eraser codebase diagrams, [OpenTracingDiagram](https://github.com/alexvaut/OpenTracingDiagram), [AppMap](https://dev.to/appmap/auto-magically-generate-sequence-diagrams-of-your-codes-runtime-behavior-597a); no maintained OpenTelemetry→PlantUML tool found. **Impact:** Med; trace→Sequence is a distinctive debugging demo. **Effort:** M per importer.

### K10. Drift checks in CI

A CLI rule that elements tagged with a path or API operation still resolve to files or OpenAPI operations, reported in the existing review comment. Precedents: [Structurizr](https://docs.structurizr.com/as-code), [Archyl](https://dev.to/eko/architecture-drift-detection-keep-your-code-aligned-with-design-kae), [ArchScript](https://itnext.io/your-architecture-model-will-drift-heres-how-to-catch-it-cd8c118c9ff7). **Impact:** Med. **Effort:** L. **Risks:** false positives; teams must opt in to tagging.

### K11. Layout assist: drag to say where things go

On Class, Component, Use case and C4 canvases, dragging a node to the left of, right of or below another writes the matching PlantUML: arrow direction (`-left->`), hidden links, `together {}` groups or `left to right direction`, each shown as a removable hint. Reuses the drag plumbing and minimal-edit operations. No competitor does this for PlantUML. **Impact:** Med–High for people with existing diagrams. **Effort:** L. **Risks:** Graphviz may still ignore hints; preview before applying, and never promise exact placement.

### K12. A public gallery that search engines can see

The deployed HTML shows search engines only a title and "Loading…". Static pre-rendered pages (C4 landscape, incident timeline, API rollout, sprint Gantt with resources, WBS→Gantt), each with "Open in editor", grown from `starter-examples.ts`; `public/guide` shows static pages already fit the deployment. **Impact:** High acquisition per unit of effort, but slow to build up. **Effort:** M. **Risks:** keeping rendered SVGs current (build-time rendering, K6).

### K13. A VS Code editor that hosts the app

A custom editor for `.puml` and `.pumlu` that bundles the web build, with file access through VS Code and keys in its secret storage. **Impact:** High acquisition. **Effort:** XL and a second platform to maintain. **Risks:** webview CSP, the service-worker and offline assumptions, a storage rewrite, twice the e2e matrix, and an official extension may arrive first.

### Quick wins

1. Accept every `@start…` family on import and stop the "sequence" fallback (first slice of K3) (S–M).
2. Decode plantuml.com, PlantText and Kroki links on paste or open (K7a) (S).
3. "Copy prompt for your own assistant" in the AI dialog when no key is set: today the feature is closed to keyless visitors (S–M).
4. Ask the `plantuml-for-github` maintainers for an "Open in editor" hook (K5a) (S, outreach).
5. Paste detection: pasting Mermaid, a PlantUML URL or a whole `@start…` block into an empty editor offers the right conversion or kind (S–M).
6. Empty states that offer "Describe it", "Open from GitHub" and, once it exists, "Import Mermaid" (S; first-run discoverability was not measured).
7. A CLI `render` command that writes SVGs for READMEs and docs (part of K6; size depends on Node rendering).

### Considered and rejected

| Idea                                   | Why not                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Whiteboard, sticky notes, free shapes  | Listed under "features to resist" in the strategy; Excalidraw, tldraw and Miro own it         |
| Whole-diagram AI without review        | Decided against on 20 November and 5 December; K1 keeps the review                            |
| More AI providers                      | Decided 5 December; a local model needs a deployer's CSP entry                                |
| Hosted short links or hosted snapshots | Dropped in the snapshots plan; conflicts with local-first. K7b uses only the URL fragment     |
| Accounts or cloud storage              | Decided against on 20 November: local-first and account-free                                  |
| Linear or Azure DevOps                 | Decided: wait for demand                                                                      |
| More Stage mode and walkthroughs       | Decided 5 December                                                                            |
| AWS, Azure, GCP and Office icon sets   | Licensing (includes-c4 plan, I7f)                                                             |
| Lossless draw.io or Lucid import       | Shape XML carries no meaning; Mermaid (K2) is the better bridge                               |
| Live Notion or Confluence embeds       | Needs a hosted renderer or a marketplace app; K6's `render` plus SVG in Git covers the need   |
| "Sign in with GitHub"                  | Decided 5 December: fine-grained tokens work; revisit only if K4 shows tokens are the blocker |

## Suggested delivery order

1. **Quick fixes, S each:** A4, A5, A6, A9, A13, A15, L3, L5, L6, C5, C6, and the Cloudflare brotli check (L2).
2. **First-session features:** K3, then K1 starting with the copy-prompt path, then K7a. L1's engine-loading progress belongs here too.
3. **Keyboard and screen reader:** A3, A2, then A1 (naming, one tab stop, no duplicates), then A7, A11 and A8.
4. **Structure before the next kinds:** C1, then C2 steps 1–2, then C3, C4 and C8. K3 gets cheaper after C1.
5. **Reach:** K2 (sequence and Gantt first), K6 once the CLI may be published, then K4.
6. **Later:** K12, K5, K11, K8, K9, K10, K13.

## Not verified in this audit

- Load: mobile editor-ready time (the probe's selector did not match the phone layout), typing latency (`bench:responsiveness`), cold loads of Graphviz kinds, CSS coverage, Firefox and Safari, HTTP/3, real devices.
- Accessibility: real screen readers (VoiceOver, NVDA, JAWS); Firefox and WebKit; Windows high-contrast rendering; touch and pinch gestures; Stage, Outline, Collaboration, GitHub, AI and Jira dialogs; dialog contents for kinds other than Gantt; the production build (the scans ran on the dev server, with the dev-only banner excluded).
- Code: a true unused-export list (no `knip` run), duplicated parsing between `gantt-language.ts` and `diagram-gantt`, real unit coverage, CSS selector duplication.
- Features: the K3 misclassification in the running app (read from code), Node rendering parity for K6, and actual demand: there is no telemetry, so impact ratings are judgements from market evidence.

## What is still open (19 December 2026)

Updated 22 December 2026. Done: L1, L3, L5, L6 (outside the repo), A2–A15, C1, C5, C6, K3 and K7. L2 was skipped on purpose.

Open or partly open:

| Item                                      | What is left                                                                                                                                                          | Effort |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A1                                        | A text outline for every kind, one element per Class or Component member row                                                                                          | M–L    |
| K1                                        | Done 22 December 2026: copy-prompt path, text material and images                                                                                                     | M      |
| K2                                        | Done 22 December 2026: all converters (a flowchart that cannot be nested becomes Component, not Activity), `.mmd` as a PWA file handler and drop onto the main window | M–L    |
| C2                                        | The rest of the `App` split (partly done, #343–#372)                                                                                                                  | M–L    |
| K6                                        | Publishing to npm and the rest of the proposal (partly done, #348–#373)                                                                                               | M      |
| C3, C4, C7–C11, L4, L7, K4, K5 and K8–K13 | Not started                                                                                                                                                           | —      |

Small leftovers inside items marked done: the chooser at 320×200 (A7), and no chooser entry or AI rules for the generic kind (K3).
