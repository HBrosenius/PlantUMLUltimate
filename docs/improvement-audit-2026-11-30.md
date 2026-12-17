# Improvement audit — stability, performance, load time and usability, 2026-11-30

Baseline: local `main` at `5010ed39` (2026-11-19). `origin/main` as last fetched is one commit ahead (`8ae20171`, #132). **The deployed site is further ahead than the local checkout**: it carries an AI assistant (Settings → AI assistant, "Ask AI…" in the preview toolbar) and GitHub/GitLab settings tabs that do not exist in the local source, and its main chunk is 1,279 KB versus 1,087 KB in the local `dist`. Findings tagged **[deployed]** were observed on the live site and need to be re-read against the real current source before they become tickets.

This audit follows `improvement-audit-2026-10-14.md` (in the Claude project) and `docs/archive/audit-2026-10-26.md`. Section 1 records which of the October items were delivered since; everything after that is new or still open. Line references are against `5010ed39`.

**Status (17 December 2026):** of the 38 items, 21 are done, 4 partly done, 1 was closed by a decision, 1 needs no action and 11 are open. Each item has a **Status** line below, and [What is still open](#what-is-still-open-17-december-2026) at the end lists the open work. The baseline above predates #113 (`fd2477e8`, merged 20 November), which had already fixed P2, R5 and R6 and part of P3, P4 and L5.

## Method

- Static review of `apps/web/src`, `packages/*`, `vite.config.ts`, `index.html`, the service worker source, CI workflows and test configuration, with every cited line re-read.
- An eager-import walk of `main.tsx` (static imports only; `lazyFeature`/`import()` boundaries respected) to see what still ships in the first load.
- The existing production build in `apps/web/dist` (2026-11-19) for raw/gzip chunk sizes.
- The deployed site `plantuml.brosenius.se` in the desktop app's browser pane (Chromium, 1024×768 and 375×812, dark theme), using the Performance API, the app's own `plantuml:preview:*` measures and DOM inspection. One run with the service worker caches cleared and one with the worker controlling the page.

Not possible in this session: a fresh production build (this machine's `node_modules` carries darwin-only Rollup/esbuild binaries and the audit shell is Linux arm64; the registry is not reachable), `npm audit`/`npm outdated`, and the Playwright or benchmark suites. Items whose gain depends on timing say so.

Effort: **S** < half a day, **M** one to three days, **L** a week or more. Confidence: **Measured** (seen on the deployed site or in `dist`), **Code-read** (traced in source), **Unconfirmed**.

## Executive summary — what to do first

| #   | Finding                                                                                                                                                                                                                  | Impact | Effort | Status      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ------ | ----------- |
| 1   | [L1](#l1-one-second-of-main-thread-work-before-anything-is-painted) ~1.0 s of main-thread work before first paint even when every asset comes from cache                                                                 | High   | M      | Partly done |
| 2   | [L3](#l3-the-engine-download-starts-only-after-the-app-has-booted) The 7 MB engine is fetched only after the app JS has executed; no preload                                                                             | High   | S      | Done        |
| 3   | [L4](#l4-the-service-worker-still-precaches-everything-and-leaves-stale-caches-behind) Service worker precaches all 86 assets (incl. 8.6 MB of engines) with `addAll`; two 17 MB caches coexist                          | High   | S      | Done        |
| 4   | [R1](#r1-one-error-boundary-for-the-whole-editor) One root error boundary: any throw in a lazy dialog, inspector or preview replaces the entire editor with "Something went wrong"                                       | High   | S      | Done        |
| 5   | [R2](#r2-a-lazy-chunk-that-fails-to-load-after-a-deploy-crashes-the-app) A lazy chunk that 404s after a deploy is an unrecoverable crash                                                                                 | High   | S      | Done        |
| 6   | [P1](#p1-blob-url-engine-scripts-are-recompiled-on-every-worker-boot) Engine scripts are `blob:` URLs, so every worker boot (every 20 renders, each cancel, each tab switch) recompiles 7 MB                             | High   | M      | Open        |
| 7   | [P3](#p3-cursor-movement-still-re-renders-the-whole-app) Cursor movement still re-renders the whole `App`; no chrome component is memoized                                                                               | Med    | M      | Partly done |
| 8   | [P4](#p4-the-recovery-journal-is-still-the-whole-session-written-twice-per-keystroke) Recovery journal: whole session serialized to two `localStorage` keys per content change, two IDB puts + a store scan every 350 ms | Med    | M      | Done        |
| 9   | [U1](#u1-the-preview-toolbar-overflows-and-the-gantt-pane-stacks-three-control-rows) Preview toolbar overflows ("Ask AI…" truncated at ≤ 800 px); Gantt pane stacks three control rows + a tip before the diagram        | Med    | M      | Done        |
| 10  | [U2](#u2-small-diagrams-open-at-59-82--while-fit-gives-237-) A new small diagram opens at 59–82 % in a corner of the pane while **Fit** gives 237 %                                                                      | Med    | S      | Done        |
| 11  | [R3](#r3-no-global-error-or-unhandled-rejection-handler) No `error`/`unhandledrejection` handler; async failures are silent                                                                                              | Med    | S      | Done        |
| 12  | [D1](#d1-browser-tests-never-run-against-the-production-build) The e2e suite runs against the dev server; CSP hash, SW, chunking and lazy loading are production-only paths covered by one spec                          | Med    | S      | Done        |

## 1. Status of the October 2026 audit

Delivered since (verified in source or on the deployed site): **A2** themes lazy (44 `puml-theme-*` chunks), **A3/A4** previews, inspectors, dialogs, reports, collaboration (`collaboration-session` chunk) and Jira dialog lazy, **B1** selection/hover toggled on the live SVG (`DiagramPreview.tsx:2298-2313`), **B2** warm worker survives syntax errors and cancels pre-start a replacement (`renderer-frame.ts:33-42, 60-67`), **B4** syntax-error detection by regex before any parse (`canonical.worker.ts:139-141`), **C1** `useDeferredValue` for the analysis input (`App.tsx:1049`, `CodeEditor.tsx:366, 554`), **C2** inactive documents referentially stable (`use-persisted-workspace.ts:111-115`), **E1** startup chooser button, **E3** zoom in natural-size units, **G1** notices no longer masked (dismissable tip, `aria-live="off"` on validity), **G2** tab close is a real sibling `<button>`, **G3** live regions reduced to six, **H3** chooser, **I** `theme-color` per scheme, **J1–J4** `App.tsx` split (7,395 → 3,515 lines) and `styles.css` split into 13 ordered chunks, plus the `data:` script removal from the CSP.

Still open and carried forward below (with new evidence): **A1** (→ L1), **A5** (→ L4), **A6** (→ D4), **B3** (→ P1), **B5**, **B6** (→ L5), **B7**, **B8/B9** (→ P2), **C3** (→ P3), **C5**, **D1–D3** (→ P4), **E2** (→ U2), **E4/E5** (→ U3), **F1–F7** (→ U6), **G4** (→ U5), **H1/H2** (→ U1, U4), manifest items (→ U7), **J5** (→ P3).

## 2. Load time (L)

### L1. One second of main-thread work before anything is painted

**Status (17 December 2026):** partly done. `18606db3` paints a static app-shell outline from `index.html` before the main chunk runs (the S fix). Splitting `App`'s first render (the M fix) is not done; L2 cut the eager graph.

**Measured.** Deployed site, caches cleared, then reloaded with every static asset coming from the HTTP cache (`transferSize 0`, HTTP/3): TTFB 33 ms, all JS/CSS delivered by **54 ms**, `DOMContentLoaded` **240 ms**, first paint / FCP / LCP **1,268 ms**. With the service worker controlling the page the numbers were DCL 968 ms → FCP 1,388 ms. Storage is not the cause: the IndexedDB open + `current` read measured 8 ms and the recovery journal is 6 KB. The gap is parse/execute of 2.0 MB of decoded JS (index 1,279 KB, editor-vendor 390 KB, react-vendor 188 KB, diagram-engines 171 KB) plus `App`'s first render (175 hooks, 347 eagerly reached modules, 2.7 MB of source). `html` has a themed background (`rgb(17,19,24)`), so there is no white flash, but there is a blank dark screen for a second on every visit.

Fix (S): put a static app-shell skeleton (header bar, tab row, split panes, "Loading…" in the status bar) in `index.html` that `App` replaces, so the page reads as loaded at ~250 ms. Fix (M): shrink the eager graph (L2) and split `App`'s first render — mount the editor and preview first and the project/collaboration/Jira hooks in a `startTransition` or after first paint.

### L2. The eager module graph still carries later-only features

**Status (17 December 2026):** done in #197 (`14d2c7f5`): later-only features left the main chunk, with a size budget (D4). #255 (`d15a7684`) also loads the new-document chooser and snapshot template on demand.

**Code-read.** Walking static imports from `main.tsx` reaches 347 modules. Among them, reached only because a single eager importer pulls them in:

| Module                                                                                              |            Source | Eager importer                                                       | Needed at startup?                     |
| --------------------------------------------------------------------------------------------------- | ----------------: | -------------------------------------------------------------------- | -------------------------------------- |
| `semantic-review.ts`                                                                                |             45 KB | `projects/project-change-review.ts` (version history itself is lazy) | No — change review                     |
| `projects/use-single-file-project.ts`, `use-folder-project.ts`, `use-embedded-project.ts`           |             84 KB | `app/use-project-state.ts`                                           | Only when a project is open            |
| `GanttForecastView.tsx`                                                                             |             27 KB | `DiagramPreview.tsx`                                                 | Only with a forecast                   |
| `packages/document-format/src/validate.ts`                                                          |             25 KB | `App.tsx`, `use-document-files.ts`                                   | Only when opening `.pumlu`             |
| `projects/ProjectNavigator.tsx`, `ProjectLinksPanel.tsx`, `TaskInspector.tsx`, `MobileWorkList.tsx` |             77 KB | `app/WorkspaceMain.tsx`                                              | Panel-gated                            |
| `diagram-bulk-operations.ts`, `stage/stage-selection.ts`, `wbs-gantt.ts`                            |             50 KB | `WorkspaceDiagramPane.tsx`, `use-stage-selection.ts`, `App.tsx`      | Multi-select / Stage / linked WBS only |
| All six parsers + operations in `packages/diagram-*`                                                | 171 KB (38 KB gz) | the adapter registry                                                 | Only the active kind                   |

Fix (M): move the project hooks behind the "project open" state with a dynamic import inside `useProjectState`; lazy-load `GanttForecastView`, `ProjectNavigator`/`ProjectLinksPanel`/`MobileWorkList` through `lazyFeature`; make the adapter registry resolve a kind's parser with `import()` so a Gantt-only session never loads Class/Use Case/Activity/Sequence/WBS parsers. Expected: 150–250 KB gz off the first load and a proportionate cut to L1's parse phase. Pair with a chunk-size budget (D4) so it stays that way.

### L3. The engine download starts only after the app has booted

**Status (17 December 2026):** done in `f469c870`: the renderer engine is preloaded from `index.html`.

**Measured.** On the cleared-cache run the engine (`plantuml-*.js`, 1,420 KB transfer, 6,985 KB decoded) started at **276 ms** and finished at **1,611 ms**; the worker chunk and `openiconic.js` start at the same moment. Nothing in `index.html` hints at them, so the browser cannot begin the largest download until the main bundle has executed and `loadRendererAssets` runs. The first preview appeared at ~1.9 s (`edit-to-post` 1,618 ms starting at 278 ms).

Fix (S): emit `<link rel="preload" as="fetch" crossorigin href="/assets/plantuml-<hash>.js">` (and the worker/`openiconic.js`) from the Vite plugin that already knows the hashed names, or `<link rel="modulepreload">` for the worker. Saves ~250 ms of cold first-preview time on a fast connection, more on slow ones. With L5 the user also sees a placeholder meanwhile.

### L4. The service worker still precaches everything and leaves stale caches behind

**Status (17 December 2026):** done in `d298774f` and #195 (`29a46d4a`): only the app shell is precached, and unchanged assets are carried across deploys. #113 (`fd2477e8`) already took hashed assets from the HTTP cache at install.

**Measured + code-read.** `serviceWorkerSource` (`vite.config.ts:132-170`) precaches every emitted file — all 86 assets including the 7 MB engine, 1.4 MB Graphviz, 44 theme chunks and every lazy dialog — with one `cache.addAll`, 150 ms after the editor is ready (`pwa.ts:93-95`). On a first visit the engine is therefore downloaded twice (once by `loadRendererAssets`, once by the precache); on every deploy the whole set is re-fetched because `CACHE` changes. On the deployed site two caches, `plantuml-ultimate-d079d451` and `plantuml-ultimate-f349cedd`, coexisted (a waiting worker's cache next to the active one), i.e. ~34 MB of cache for a 17 MB app; `activate` only prunes once the new worker takes over, which (see R4) waits on the user. One failed file aborts the whole install.

Fix (S): precache only the shell (index, CSS, the three vendor chunks, manifest, icons) eagerly; let the runtime `fetch` branch cache engine, worker, themes and lazy chunks on first use; in `install`, copy same-path entries from the previous `plantuml-ultimate-*` cache instead of refetching; only `cache.put` navigation responses when `response.ok && !response.redirected`.

### L5. Nothing is shown while the engine boots

**Status (17 December 2026):** open. `render/local-gantt-renderer.ts` is still test-only, and the first cold render still shows an empty pane. #113 (`fd2477e8`) keeps a document's newest cached SVG visible across tab switches, which covers the warm case.

**Measured.** During the 1.6 s cold first render the preview pane is empty. `render/local-gantt-renderer.ts` and `render/renderer.worker.ts` can draw a geometric Gantt in milliseconds but are production-dead (test-only). Fix (M): render the local skeleton at reduced opacity and swap it for the first canonical result; for non-Gantt kinds show the last cached SVG dimmed or a sized placeholder.

### L6. Startup chrome at phone widths

**Status (17 December 2026):** closed by decision in #201 (`2a528d88`): at 375 px the header is now 92 px in three compact rows, and collapsing it would add a tap to every command. A spec guards the height.

**Measured.** At 375 px the header wraps to three rows (menu bar; undo/redo + Commands + Collaborate + Save + ⚙ + ?; the file line) and `--workspace-top` is 175 px before the tab strip begins. Carried from E5; see U3.

## 3. Rendering and editing performance (P)

### P1. `blob:` URL engine scripts are recompiled on every worker boot

**Status (17 December 2026):** open. Engine scripts are still `blob:` URLs, recompiled on each worker boot, and the engine text stays resident. Boots are now rare: #113 (`fd2477e8`) keeps one renderer across tabs, view modes and layout engines, and recycles the worker only after 500 renders and 20 s idle. #113's "U5 part 2" (build-time engine transform) was not started.

**Code-read.** The October `data:` URL problem was fixed by turning the engine text into `blob:` URLs inside the frame (`renderer-frame.ts:11`, `importScripts(request.engine, …)` in `canonical.worker.ts:115`). Browsers do not keep a bytecode cache for `blob:` scripts either (a fresh URL per `createObjectURL`), so every worker boot still parses and compiles 7 MB (+1.4 MB Graphviz). Boots happen more often than they look: the frame's lifetime cap stops the worker every **20 completed renders** (`renderer-frame.ts:37`), every supersede/cancel after 500 ms (`use-renderer.ts:150-162` → `renderer-frame.ts:60-67`), and each document switch or `enabled` flip tears down the frame (`use-renderer.ts:311`, deps `[enabled, restart, layoutEngine, documentId]`). The main thread also keeps the 8.6 MB of engine text resident as strings for the page lifetime (`renderer-assets.ts:6`) and structured-clones it into every frame instance.

Fix (M): allow the sandbox frame's CSP `script-src` to name the app origin for the hashed engine/Graphviz/worker URLs only (keep `connect-src 'none'`) and `importScripts("https://…/assets/plantuml-<hash>.js")` so V8/JSC reuse compiled code; drop the main-thread text copies. Alternatively keep `blob:` but raise/remove the 20-render cap once worker memory is measured (the text-measurement cache is already bounded). Needs a short security review because it widens the frame policy; the engine asset is content-hashed and same-origin.

### P2. Renderer caches are per hook instance and keyed by document

**Status (17 December 2026):** done in #113 (`fd2477e8`): one module-level cache keyed by layout engine and source, the two text contexts live for the worker's lifetime, and the frame is kept across documents.

**Code-read.** `use-renderer.ts:28, 47`: the 50-entry / 20 MB cache is created per `useRenderer` call and keyed by `(documentId, source)`, so the same source in two tabs, a dialog preview and the main pane renders repeatedly, and the seven call sites can hold up to ~140 MB. `canonical.worker.ts:126-127` still creates two fresh `nativeTextContext()` objects (new `OffscreenCanvas` + an empty 50k-entry measurement cache) per render. The frame is torn down on every tab switch (B9).

Fix (S): module-level cache keyed by `(layoutEngine, source)`; hoist the two text contexts to worker lifetime; keep the frame alive across documents and only recycle the worker.

### P3. Cursor movement still re-renders the whole App

**Status (17 December 2026):** partly done. #113 (`fd2477e8`) memoised the file, history and insert menus and the save and storage status (130 → 104 component renders per keystroke). The cursor is still App state (`app/build-source-editor.tsx` `update("cursor", …)`), and the ribbon, navigation, status bar and tab strip are not memoised.

**Code-read.** `CodeEditor.tsx:558-570` → `onCursorChange` → `update("cursor", …)` (`app/build-source-editor.tsx:234`) → `setWorkspace` → a new session object → `App` renders (175 hooks) and every chrome component renders with it: only `DiagramPreview`'s `MemoizedSvgMarkup` uses `memo` anywhere in `apps/web/src`. `CodeEditor.tsx:609` still allocates `editor.state.doc.toString()` on every render to compare against `value`. The analysis side is now deferred (C1 done), so this is the remaining per-keystroke render cost.

Fix (M): keep the cursor in a ref and feed only the status bar, collaboration selection and symbol lookups from it; wrap `RibbonChrome`, `NavigationChrome`, `StatusBar`, the tab strip and `WorkspaceDiagramPane`'s toolbar in `memo` with small prop objects (J5); compare `value` against a `lastEmitted` ref in `CodeEditor`.

### P4. The recovery journal is still the whole session, written twice per keystroke

**Status (17 December 2026):** done in #205 (`74d13439`): the recovery journal is written per document. #113 (`fd2477e8`) coalesced recovery writes to one per frame, flushed on hide, close and unmount.

**Code-read.** `use-persisted-workspace.ts:45-50` calls `saveWorkspaceRecovery` synchronously on every content change; it `JSON.stringify`s every open document and writes the string to both `scopedKey(RECOVERY_KEY)` and the legacy unscoped key (`workspace-storage.ts:848-853`). 350 ms later `saveWorkspace` serializes again, `put`s the session twice (`:870-871`), walks the whole store with a cursor (`:873-883`) and then runs `pruneRecoveryJournals`, which `JSON.parse`s every journal when more than 100 exist (`:411-428`). On the deployed site three scoped recovery + three navigation keys already exist from three browser tabs; each tab adds two more. Cost scales with open-document count, not with the edit.

Fix (M): per-document recovery records keyed by `documentId` so only the edited document is serialized; write the legacy copy only on `pagehide`; one IDB `put`; prune on a timer, not on the write path. Durability for the active document stays immediate.

### P5. Undo history is bounded by count, not bytes

**Status (17 December 2026):** done in #204 (`8dae823e`): undo history is capped by size as well as step count.

**Code-read, carried.** `packages/editor-core/src/history.ts` keeps 500 entries × (`sourceBefore` + `sourceAfter`) per document. Fix (S): cap by bytes or store diffs.

### P6. Drag handlers still force layout per pointer event

**Status (17 December 2026):** open. The drag handlers in `DiagramPreview.tsx` and the other kind previews still measure with `getBoundingClientRect` on pointer moves without `requestAnimationFrame` coalescing.

**Code-read, carried (B7).** `DiagramPreview.tsx` divider, task and connection drags call `getBoundingClientRect` on every move (e.g. `:2372, 2387, 2460, 2484`) with no rAF coalescing. Fix (S): snapshot row bands and handle rects at drag start; coalesce with `requestAnimationFrame`.

### P7. Remaining parse/serialize round trips in the overlay chain

**Status (17 December 2026):** open. The overlay chain still parses and serializes the SVG separately (`overlay-parse`, `overlay-serialize` in `render/canonical-gantt-overlay.ts`, then `sanitize-decorated` in `DiagramPreview.tsx`).

**Measured small, carried (B5).** On the 4-task starter the chain costs 3 + 2 + 1 + 0 + 2 ms (`sanitize-incoming`, `overlay-parse`, `overlay-build`, `overlay-serialize`, `sanitize-decorated`); the October 200-task figure (~150 ms) still applies to large plans. Fix (M): thread one `Document` through overlay → legend → analysis → forecast and sanitize once.

## 4. Stability and recovery (R)

### R1. One error boundary for the whole editor

**Status (17 December 2026):** done in `99fccad0`: feature render failures are contained in their panel instead of unmounting the editor.

**Code-read.** `main.tsx:17-19` wraps `App` in the only `AppErrorBoundary` in the tree; `lazyFeature` (`lazy-feature.tsx:12-20`) adds a `Suspense` but no boundary. A render-time throw anywhere — a lazy dialog, an inspector fed an unexpected node, a preview decorating a malformed SVG, the Jira dialog on an odd payload — unmounts the entire editor and shows "Something went wrong" with a reload button. Work is safe (the recovery journal is synchronous) but the user loses the open dialog, selection and scroll, and the failure looks total.

Fix (S): an `ErrorBoundary` inside `lazyFeature` and around each preview pane and inspector, rendering an inline "This panel failed — Close / Retry" with the error message, and leaving the editor untouched. Keep the root boundary as the last resort.

### R2. A lazy chunk that fails to load after a deploy crashes the app

**Status (17 December 2026):** done in `f469c870`: a failed feature chunk is retried, then shown as unavailable instead of crashing the app.

**Code-read.** Every deploy renames the hashed chunks. A tab opened before the deploy that first opens, say, Settings or Reports afterwards requests `SettingsDialog-<old hash>.js`, gets a 404, `lazy()` rejects and the throw reaches the root boundary (R1). The service worker shields this only if its precache completed and still holds the old file; after the next worker activates, the old cache is deleted (`activate` in `vite.config.ts:155`). With 30+ lazy entry points this is now a routine failure mode after releases.

Fix (S): in `lazyFeature`, catch the import rejection, retry once with a cache-busting query, and if it still fails show "PlantUML Ultimate was updated — reload to continue" with a button, preserving the recovery journal. Keep old-hash assets available for one release on Pages, or keep the previous SW cache for one activation.

### R3. No global error or unhandled-rejection handler

**Status (17 December 2026):** done in `8819a5bf`: uncaught errors and unhandled rejections show as a notice. #191 (`a5dbceab`) ignores `AbortError` by name.

**Code-read.** `apps/web/src` registers no `window.onerror`/`error`/`unhandledrejection` listener; 18 `catch {}` blocks swallow errors silently (storage, collaboration, Jira, exports). A rejected storage write, a renderer bootstrap failure after the automatic retry, or a failed collaboration reconnect reaches the console only. Fix (S): one global handler that routes to the existing interaction-notice region with a severity and a "Copy details" action; no telemetry needed.

### R4. A new service worker reloads every open tab, whenever any tab accepts the update

**Status (17 December 2026):** done in `586306e2`: only the tab that accepted the update reloads.

**Code-read.** `pwa.ts:112-117` reloads the page on `controllerchange` when the page was already controlled. `SKIP_WAITING` is sent by the user from one tab, but `clients.claim()` in `activate` makes the new worker take over every tab, so each other tab reloads immediately — mid-edit, mid-dialog. The recovery journal keeps the text, but cursor, dialog and unsaved dialog form state are lost without warning. Fix (S): reload only in the tab that requested the update (set a flag before posting `SKIP_WAITING`); in other tabs show the existing "Update available" affordance and reload on the user's next idle moment or action.

### R5. The 20-render engine cap recycles a healthy worker during normal editing

**Status (17 December 2026):** done in #113 (`fd2477e8`): the worker is recycled only after 500 renders and 20 s idle. #198 (`4b2f64d2`) keeps it alive for slow superseded renders.

**Code-read.** `renderer-frame.ts:37`: `++completedRenders >= 20` stops the worker after twenty results. With a 150 ms debounce a typing user reaches that every minute or two, and the replacement boot recompiles the engine (P1). The reason for the cap (memory growth) is not recorded. Fix (S): measure worker memory over a few hundred renders; if stable, remove the cap or raise it to the hundreds, and recycle on `onerror`/timeout only.

### R6. Renderer boot and the 15 s / 30 s timeouts

**Status (17 December 2026):** done in #113 (`fd2477e8`): the fixed asset timeout became a 15 s stall timeout with download progress in the preview, and the startup timeout covers only the frame and worker, not the download.

**Code-read.** `use-renderer.ts:26-27` sets `TIMEOUT_MS` 15 s for startup and `RENDER_TIMEOUT_MS` 30 s per render, with one automatic retry (`:176-184`). On a slow connection the first boot is dominated by the 7 MB download (L3) and can plausibly exceed 15 s, after which the retry starts the same download again. Fix (S): count the startup timeout from `loadRendererAssets` resolution rather than from `boot()`, and show download progress (the fetch exposes `Content-Length`) in the preview pane.

### R7. [deployed] The AI assistant and GitHub/GitLab settings are not in the reviewed source

**Status (17 December 2026):** done. The AI assistant and GitHub/GitLab integrations are in the source (#147–#167) and were reviewed in `docs/security-audit-2026-12-15.md`: keys are held in memory and only stored, on opt-in, in a dedicated IndexedDB database; `connect-src` lists known hosts (#287, `c3ee77dd`).

**Measured.** The live Settings dialog has an "AI assistant" tab (provider list starting with Anthropic, "sends nothing until you turn it on, add a key", key kept in memory "unless you choose to remember it on this device") and GitHub/GitLab tabs. None of this is in `5010ed39` or the fetched `origin/main`. Open questions to check once the source is available: where a remembered key is stored (plain `localStorage` is readable by any same-origin script and by the browser's sync); that the page CSP `connect-src 'self' https: wss:` (`index.html:9`) — which already permits any HTTPS host — is narrowed to the provider hosts actually used at build time; that the preview toolbar's "Ask AI…" entry is hidden or compact when the assistant is off (U1); and that an assistant failure is bounded by R1.

## 5. Usability and interface (U)

### U1. The preview toolbar overflows, and the Gantt pane stacks three control rows

**Status (17 December 2026):** done in #203 (`79c42e77`): one toolbar row per diagram preview, with a More menu holding Ask AI and the rest.

**Measured.** At the 1024-px pane (preview ≈ 400 px wide) the sequence toolbar renders "Fit − 82 % + Reorder Ask AI…" with the last button clipped to "Ask AI…" / "Ask Al…"; at 375 px the same. The Gantt pane shows **Navigate / Show selected / Go to today**, then **Canvas zoom Fit − 150 % + Ask AI…**, then **▸ Diagram options · filters & move policy**, then the gesture tip, then the diagram — four rows (~110 px) before content, and a timeline slider at the bottom. Fix (M): one toolbar per pane with zoom readout, Fit, and an overflow menu for Navigate / Diagram options / Ask AI; move the tip into the overflow's first-run state; hide "Ask AI" until the assistant is enabled.

### U2. Small diagrams open at 59–82 % while Fit gives 237 %

**Status (17 December 2026):** done in #199 (`6c46da07`): small diagrams open at Fit's zoom.

**Measured.** The 145×140 px sequence starter opened at **82 %** on the desktop pane and **59 %** on the 375 px pane; pressing **Fit** on the phone pane produced **237 %** and filled the width. `initialDiagramZoom` (`initial-diagram-zoom.ts:10-30`) caps enlargement at 1.5× and applies a `naturalZoom * 0.75` floor, and the per-document zoom is persisted the moment it is computed, so the first impression of a new diagram is a stamp in a corner — the October E2 finding in a new form. Fix (S): for compact diagrams use the same formula as **Fit** (bounded by `MAX_DIAGRAM_ZOOM`), defer the initial fit until the preview host has a stable non-trivial size, and do not persist a zoom the user has not touched (so a later resize refits).

### U3. Tab strip and header at phone widths

**Status (17 December 2026):** tab half done in #201 (`2a528d88`) and #239 (`568b8ab8`): the active tab is kept fully in view on phones. The header was left as is on purpose (see L6).

**Measured.** At 375 px the first tab is scrolled out of view ("antt diagram ×") with the active tab visible — nothing scrolls the active tab into view on activation (E4 still open; `scrollIntoView` exists only in `GanttTaskTable.tsx:33`). The header wraps to three rows (L6/E5). Fix (S): `scrollIntoView({ inline: "nearest" })` on tab activation; collapse the header to menu + overflow at ≤ 600 px with undo/redo in the status bar.

### U4. Status bar wording

**Status (17 December 2026):** open. The status bar still says "Browser recovery" (`StorageStatus.tsx`).

**Measured.** The footer reads `Ln 1, Col 1 · No issues · Gantt · ▸ Preview current · Browser recovery`. "Preview current" (a `<details>` summary) and "Browser recovery" are internal concepts; the Help text has to explain that "Browser recovery is separate from saving a file". Fix (S): "Preview up to date / Preview stale (Render)" and "Autosaved locally · Not saved to a file", with the detail popovers kept.

### U5. Accessibility gaps that remain

**Status (17 December 2026):** open. There is still no skip link, no `role="tablist"` on the tab strip and no `forced-colors` rules.

**Measured + code-read.** No `<h1>` outside the error boundary, no skip link; the tab strip has no `role="tablist"`/`aria-current` (active tab is only `.active`); tab close buttons are 28×24 px and the split divider has no keyboard affordance in code/diagram mode (G4); zero `forced-colors` rules, one `prefers-reduced-motion` block, two `:active` rules across the 13 style chunks. Fix (S each).

### U6. Stylesheet hygiene, carried

**Status (17 December 2026):** open. The style chunks still hold about 376 hex colour literals and no `--z-*` scale.

**Code-read.** The split into 13 ordered chunks (171 KB) kept the content: 340 hex literals (F1), 79 declarations at 10–11 px (F5), 20 distinct `z-index` values including 999/1000/10000, 12 `max-width` breakpoints (1100/980/850/760/720/700/680/620/600/560/520/480) against one JS breakpoint (600), 7 `!important`, two `backdrop-filter` blurs on scrolling footers, and no `contain`/`content-visibility` for the task table, outline results or mobile work list. Seven `var(--…)` names are referenced without a stylesheet definition (`--footer-height`, `--sheet-*`, `--remote-edit-color`, `--version-author-color`); most are set inline from JS, which is fine but should be documented at the token block so they are not "fixed" away. Fix (S): `--z-*` scale and three canonical breakpoints; (M): status-colour tokens for both themes.

### U7. Manifest and install surface, carried

**Status (17 December 2026):** open. The manifest still has no `shortcuts`, `screenshots`, `categories`, `display_override` or `launch_handler`, and `index.html` keeps only `apple-mobile-web-app-capable`.

**Code-read.** `public/manifest.webmanifest` still has no `shortcuts` (New Gantt / New Sequence / Open recent), `screenshots`, `categories`, `display_override` or `launch_handler`; `index.html:30` keeps the deprecated `apple-mobile-web-app-capable` without `mobile-web-app-capable`. Fix (S).

### U8. First-run and empty states

**Status (17 December 2026):** already done before this audit: `e52a303b` (6 October) builds the Gantt starter from today's date when the app loads (`createDefaultGanttSource` in `model.ts`); a stored session keeps the dates it was created with. #245 (`6bff23ca`) added dependencies, people and a milestone to the starter.

**Measured.** Reloading with an existing workspace lands directly in the editor (good). With the default workspace the Gantt starter still carries fixed dates ("Project starts 2026-10-07") in a session created earlier; the changelog says new charts start from today — confirm the starter in `DEFAULT_SESSION` is generated at creation time rather than stored. **Unconfirmed.**

## 6. Security notes (S)

- **S1.** Page CSP `connect-src 'self' https: wss:` (`index.html:9`) allows any HTTPS/WSS host. It was presumably widened for the collaboration/Jira Workers and now the AI providers; a build-time list of exact hosts (`https://jira.plantuml.brosenius.se`, the collaboration host, each enabled provider) would close it without affecting features. **Code-read.** **Status (17 December 2026):** done in #287 (`c3ee77dd`): built pages allow only known hosts in `connect-src`.
- **S2.** `script-src 'self' 'wasm-unsafe-eval' blob:` on the page: `blob:` is needed only inside the sandboxed frame, which has its own policy; check whether the page-level `blob:` can be dropped now that the renderer frame narrows its own CSP (`renderer-frame.ts:78`). **Unconfirmed.** **Status (17 December 2026):** open, unconfirmed: the page CSP still has `script-src 'self' 'wasm-unsafe-eval' blob:`; whether the page itself needs `blob:` was not checked.
- **S3.** `sanitizeSvgFragment` (`sanitize-svg.ts:3-11`) forbids `script`, `style`, `foreignObject`, `iframe`, `object`, `embed` and `srcdoc`, and `installDiagramLinkGuard` gates links — sound. Keep the DOMPurify dependency on the Dependabot path; it is the one third-party library on the trust boundary. **Status (17 December 2026):** no action needed; DOMPurify stays on the Dependabot path (bumped to 3.5.0 in #236).
- **S4.** R7's remembered API keys: review storage and clearing on "Disconnect"/sign-out before promoting the feature. **Status (17 December 2026):** done: see R7. Keys are kept in memory unless the user opts in, and `forgetAiKey` removes a stored key.

## 7. Developer experience, tests and delivery (D)

### D1. Browser tests never run against the production build

**Status (17 December 2026):** done in `d9692985`: `npm run test:e2e:preview` runs a browser smoke suite against the production build.

**Code-read.** `playwright.config.ts:27-33` starts the Vite dev server; only `test:e2e:pwa` builds and previews. The dev server rewrites the CSP (`devContentSecurityPolicy`), bundles the worker on the fly, and has no chunk splitting, service worker or lazy-chunk hashing — so the paths behind R2, L4, the CSP hash for the frame bootstrap and `manualChunks` are exercised by one spec. Fix (S): a `preview` Playwright project (Chromium only) that builds once and runs a 10-test smoke set (open each diagram kind, open Settings/Reports/Export lazily, offline reload, update flow).

### D2. Skipped and timing-based tests

**Status (17 December 2026):** open, and slightly worse: 29 `test.skip`/`test.fixme` and 10 `waitForTimeout` calls now.

**Code-read.** 26 `test.skip`/`test.fixme` across the suites and 5 `waitForTimeout` calls in e2e. Fix (S): triage the skips into "delete", "fix" and "document why"; replace the waits with state assertions.

### D3. Dead and placeholder code

**Status (17 December 2026):** open. `packages/ui`, `packages/renderer` and `packages/diagram-ui` still have empty `src`, and `render/local-gantt-renderer.ts` and `render/renderer.worker.ts` are still test-only. The merged agent worktrees were removed on 17 December.

**Code-read.** `packages/ui`, `packages/renderer` and `packages/diagram-ui` have empty `src`; `render/local-gantt-renderer.ts` and `render/renderer.worker.ts` are test-only (L5 would revive the former). Four prunable git worktrees are registered (`git worktree list`), two under `~/.codex/worktrees`. Fix (S): remove or implement the packages; `git worktree prune`.

### D4. No bundle-size budget

**Status (17 December 2026):** done in #197 (`14d2c7f5`): CI fails when the main chunk exceeds its gzip budget.

**Code-read.** `bench:browser` tracks timings but nothing fails when the main chunk grows (it went from 1,087 KB locally to 1,279 KB on the deployed site between 2026-11-19 and today). Fix (S): a CI step that gzips `dist/assets/index-*.js` and fails above a budget (e.g. 340 KB gz now, lowered after L2), plus a `rollup-plugin-visualizer` artifact on the `pages` job.

### D5. `App.tsx` is still the integration point

**Status (17 December 2026):** partly done. #269 (`2ff878d8`) added line budgets for large files, and #269, #272 and #280 moved AI range lookups, Gantt task selection, outline reveal, the WBS-Gantt link and rename wiring out of `App.tsx` (now 3,478 lines). `useActiveDocumentModel` and per-kind workspaces are not done; #266 (`447e0eef`) drives per-kind branches from a capability table instead.

**Code-read.** 3,515 lines, 110 imports, 175 hook calls. The feature split landed; the next cut is the document-derived model (`useActiveDocumentModel`) and per-kind `<Kind>Workspace` so `App` stops owning per-kind props, which also unlocks P3's memoization.

### D6. Local repo hygiene

**Status (17 December 2026):** done: local `main` tracks `origin/main`, and the deployed site is built from it.

- Local `main` is behind `origin/main` by #132 and the deployed site is ahead of both (R7); run `git fetch` before acting on this audit and re-check line numbers.
- `node_modules` holds darwin-only optional binaries, so builds and tests cannot run from a Linux shell on this machine; harmless for CI (`npm ci` per platform) but worth a note in `AGENTS.md` for agents that run in a VM.

## Suggested delivery order

1. **Release safety (S each, one PR):** R1, R2, R3, R4, D1. These stop the two crash modes a user can hit after any deploy and give the production build a test.
2. **First load (S–M):** L3 preload → L4 service-worker precache → L1 shell skeleton → L2 eager-graph trims with D4's budget → L5 placeholder.
3. **Render path (M):** P1 (with the CSP review) → R5 → P2 → P7. Measure with `bench:render` before and after.
4. **Typing path (M):** P4 → P3 (with the chrome `memo` pass from D5).
5. **UX (S–M):** U2, U3, U4, U1, U5, U7, then the U6 token work.
6. **Follow-up once the current source is fetched:** R7/S1/S4 review of the AI assistant and GitHub/GitLab integrations.

## Not verified in this session

- Timing gains for L1–L3, P1 and P3 are expectations from reading the code and one Chromium run each; confirm on the reference machine with the repository benchmarks.
- Mobile numbers come from viewport emulation in the desktop app's browser pane, not a device.
- Firefox and WebKit were not re-tested.
- Anything in the deployed build that is not in `5010ed39` (R7) was observed, not read.

## What is still open (17 December 2026)

| Item | What is left                                                                                                                                  | Effort |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P1   | Load the engine without `blob:` URLs so the compiled code is cached (needs a CSP review of the renderer frame); drop the resident engine text | M      |
| P3   | Move the cursor out of `App` state; memoise the ribbon, navigation, status bar and tab strip                                                  | M      |
| L1   | Split `App`'s first render so the editor and preview mount first                                                                              | M      |
| L5   | Show a placeholder (or the local Gantt skeleton) during the first cold render                                                                 | M      |
| P6   | Snapshot rects at drag start and coalesce pointer moves with `requestAnimationFrame`                                                          | S      |
| P7   | Parse the SVG once through overlay, legend, analysis and forecast, and sanitise once                                                          | M      |
| D5   | Document-derived model and per-kind workspaces so `App` stops owning per-kind props                                                           | L      |
| U4   | Plain status-bar wording ("Preview up to date", "Autosaved locally")                                                                          | S      |
| U5   | Skip link, `role="tablist"` on the tab strip, `forced-colors` rules                                                                           | S      |
| U6   | `--z-*` scale, canonical breakpoints, status-colour tokens                                                                                    | S–M    |
| U7   | Manifest `shortcuts`, `categories`, `display_override`, `launch_handler`; `mobile-web-app-capable`                                            | S      |
| S2   | Check whether the page CSP still needs `blob:` in `script-src`                                                                                | S      |
| D2   | Triage the 29 skipped tests; replace the 10 `waitForTimeout` calls                                                                            | S      |
| D3   | Remove or implement the empty `ui`, `renderer` and `diagram-ui` packages and the test-only renderer files                                     | S      |

The typing path (P3) and render path (P1, P6, P7) are where users would notice a change; U4, U5, U7, S2 and D3 are small independent fixes.
