# Sprites and icon libraries: spike (I7)

Status: spike done 2026-11-25. **I7a (raster sprite rendering) landed (section 9); I7b (rendering many icons fast) landed, see section 10: the WebKit slowness was a measurement artifact, not the render.** Input to slice I7 of the [includes and C4 plan](includes-c4-plan.md). Nothing from the icon libraries is bundled.

## 1. Findings

**Why sprites failed.** The engine (`@plantuml/core` 1.2026.6, TeaVM output) turns a raster sprite (grayscale `[WxH/16]`, `/8`, `/4`, and their `z` compressed forms) into an `<image>` the browser way: it creates a canvas, calls `getContext("2d").createImageData(w, h)`, fills the RGBA buffer, calls `putImageData`, then `canvas.toDataURL("image/png")` and writes the result into `<image href=...>`. The call site is in the engine's bitmap-to-SVG code, not in our code.

Our worker (`render/canonical.worker.ts`) has no DOM. It replaces `document.createElement("canvas")` with a stub whose `getContext()` returned only the text measurement context (`font`, `measureText`) and whose `toDataURL()` threw `Raster content is disabled in the local renderer`. So the engine failed one step earlier with `createImageData is not a function`; had that been present, `toDataURL` would have thrown next. That stub is the "check" the plan refers to. Nothing else in the worker, the frame or the sanitizer rejects raster content.

**What the check protected against.** No commit message or document says. The stub came with the worker in the "Fix security and stability" commit (b1a3766). The reasonable reading: the worker is not allowed a real canvas or image decoding (no DOM, no network, bounded memory), so every canvas feature that could load, decode or emit arbitrary pixels was refused. The text measurement path is the only canvas use that was needed then.

**Which sprite kinds fail.** Only the ones that go through that canvas path. SVG sprites are drawn as vector shapes by the engine and never touch a canvas. `<img:data:image/png;base64,...>` is decoded by the engine's own PNG reader and its original data URL is reused, so it never touched the canvas either. See the table.

**A separate finding: font atlas cost in WebKit.** Before each render the app measures every distinct "word" of the source in WebKit and Firefox (Chromium measures natively). A sprite body is one 48-character "word" per pixel row, so one inline icon is about 40 extra words times 84 fonts. Twenty icons made WebKit take about 22 s per render. Sprite data is never drawn as text, so `buildFontAtlas` now ignores it (`withoutSpriteData`). WebKit with 20 icons is then about 14.6 s; the rest is the engine (see section 6).

## 2. What works, before and after

Measured in the app (a C4 tab, which accepts any source), Chromium, Firefox and WebKit. "Before" was measured in Chromium with the original worker.

| Sprite kind                                                           | Before                                                | After                                                                                                                 |
| --------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Grayscale `[8x8/16]`, `/8`, `/4`, used as `<$name>` in an element     | Fails: `createImageData is not a function`            | Works in all three browsers (`<image>` with a `data:image/png;base64` href)                                           |
| Compressed `z` sprite (`[64x64/16z]`, AWS style)                      | Fails, same error                                     | Works in all three                                                                                                    |
| `<color:red><$a*3></color>` (colour, scale), sprite in an arrow label | Fails                                                 | Works in all three                                                                                                    |
| C4 default Person sprite (`$defaultPersonSprite = "person"`)          | Fails (so B7 switched it off)                         | Works; the library text is now unchanged except for the RELATIVE_INCLUDE wrapper                                      |
| C4 `$sprite="name"` on any element, with an inline sprite             | Fails                                                 | Works                                                                                                                 |
| Inline SVG sprite, one line (`sprite $s <svg ...>...</svg>`)          | Works (vector)                                        | Works                                                                                                                 |
| Large multi-line SVG sprite (Archimate, 1.7 KB)                       | Fails in Chromium: `Maximum call stack size exceeded` | Same: fails in Chromium, works in Firefox and WebKit. An engine recursion limit, not related to canvas (section 9.4). |
| `<img:data:image/png;base64,...>`, inline or in a note                | Works                                                 | Works                                                                                                                 |
| `<img:https://...>`                                                   | No image, no request, no error                        | Same. Nothing is fetched (checked with request logging)                                                               |

Not tested: `<&iconic>` OpenIconic (bundled separately, unchanged), `listsprites`, `/8z` and `/4z`.

A harness note: typing a non-Gantt source into a Gantt tab fails with `Cannot read properties of undefined (reading '$jsException')`, before and after. It is the Gantt tab's render path, not the sprites; every probe above ran in a C4 tab.

## 3. The fix and why it is safe

`render/sprite-canvas.ts` (new, about 100 lines) gives the worker's canvas stub the three things the engine calls:

- `getContext().createImageData(w, h)` returns `{ width, height, data: Uint8ClampedArray }`;
- `putImageData(image)` keeps it;
- `toDataURL()` writes the pixels as a PNG (stored deflate blocks, CRC32 and Adler32 in plain JavaScript) and returns a `data:image/png;base64,...` URL.

Text measurement is untouched: the context is an object that inherits from the existing font atlas or native text context. This is the smallest fix that fits. Alternatives looked at:

- **OffscreenCanvas in the worker.** Has `createImageData`, but no synchronous `toDataURL` (only the async `convertToBlob`), and the engine's call is synchronous. Not usable. It would also make output depend on the browser's PNG encoder.
- **Rewriting sprites to SVG before rendering.** Needs a parser for the grayscale and `z` formats (a custom Huffman/base64 alphabet plus inflate), and changes the source the engine sees. More code, more risk, no benefit.
- **A general ImageData polyfill.** Same as the chosen fix with a wider surface. The stub implements only what the engine calls.

Why this keeps the security intent:

- **No new capability reaches the engine.** The stub does arithmetic on a buffer the engine filled itself. It reads no URL, decodes no image and has no drawing API, so a source cannot make it fetch or load anything. `<img:https://...>` still produces nothing and no request.
- **The sandbox is unchanged.** The renderer frame's CSP (`default-src 'none'; connect-src 'none'; img-src data:`), the worker's blob-only script loading, and the include blocking are not touched. The output is a `data:` URL, which `img-src data:` already allows. The preview HTML passes through DOMPurify (`sanitizeSvg`), which keeps `data:` hrefs on `<image>`; checked in all three browsers.
- **Bounded.** The bitmap is limited to 512 x 512 pixels (1 MiB of pixels); real sprites are 16 to 64 pixels square. Sizes are checked as integers before any allocation. Larger sprites fail the render with a message, as before.
- **No fetch at runtime**, no new dependency.

What does not change: `<img:...>` with a remote URL is still never loaded.

Other changes in the PoC: the person sprite override is removed from `include-library.ts`, with the C4 README and help text updated; `font-atlas.ts` skips sprite data.

## 4. Icon libraries (assessed, not bundled)

Sources read: `tupadr3/plantuml-icon-font-sprites` (default branch `main`) and `plantuml/plantuml-stdlib` (master), downloaded to a temporary folder outside the repository. The stdlib copy is what `!include <tupadr3/...>` uses on the official server.

**Encoding.** Every tupadr3 icon is one `.puml` file with one uncompressed 4-bit grayscale sprite `sprite $name [48x48/16] { 48 rows of 48 hex digits }`, followed by macros. The macros come from `common.puml` (`ENTITY(...)`, `hide stereotype`), for example `FA5_USER(alias, label, shape, color)`. Some other stdlib sets (AWS, Azure) use `[64x64/16z]` compressed sprites; those work too (table above).

```
!include <tupadr3/common>
!include <tupadr3/font-awesome-5/user>
FA5_USER(u, "Customer")        ' or: rectangle "<$user> Customer"
```

**Size** (official stdlib copy, bytes on disk, `.puml` files only):

| Set                            | Icons | Total   | Average per icon |
| ------------------------------ | ----- | ------- | ---------------- |
| `font-awesome` (4)             | 786   | 2.25 MB | 2.9 KB           |
| `font-awesome-5`               | 1,457 | 4.18 MB | 2.9 KB           |
| `font-awesome-6` (stdlib only) | 1,881 | 5.43 MB | 2.9 KB           |
| `material`                     | 933   | 2.75 MB | 2.9 KB           |
| `devicons`                     | 191   | 0.54 MB | 2.9 KB           |
| `devicons2`                    | 965   | 2.84 MB | 2.9 KB           |
| `govicons`                     | 129   | 0.37 MB | 2.9 KB           |
| `weather`                      | 506   | 1.48 MB | 2.9 KB           |
| All of `tupadr3`               | 6,849 | 19.9 MB | 2.9 KB           |

Gzip compresses the hex rows well: one icon is about 0.5 KB gzipped, all of `font-awesome-5` about 460 KB, all of `tupadr3` about 2.1 MB. `common.puml` is 1.1 KB. Note that the tupadr3 repository itself has about 45 MB on disk (it also holds generated PNGs and docs); only the `.puml` files are relevant.

**Licences** (checked in the upstream repositories named by tupadr3's own generator, `src/lib/fonts.js`, at the pinned tags):

| Part                                                   | Licence                                                                                                                                                  | Verified                                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `tupadr3/plantuml-icon-font-sprites` (sprites, macros) | MIT, Copyright (c) 2017 tupadr3                                                                                                                          | `LICENSE.md`, GitHub API                                                                    |
| Font Awesome 5 Free (5.15.3)                           | Icons CC BY 4.0; fonts SIL OFL 1.1; code MIT                                                                                                             | `LICENSE.txt` at tag 5.15.3                                                                 |
| Font Awesome 4 (`fa-4` branch)                         | SIL OFL 1.1 (font), MIT (CSS)                                                                                                                            | **Not re-verified**: the upstream branch files could not be fetched. Check before bundling. |
| Material Design Icons (google, 3.0.2)                  | Apache 2.0                                                                                                                                               | `LICENSE` at tag 3.0.2                                                                      |
| Devicon / `devicons2` (v2.12.0)                        | MIT (Copyright konpa)                                                                                                                                    | `LICENSE` at tag                                                                            |
| Devicons (`vorillaz`)                                  | MIT                                                                                                                                                      | README statement                                                                            |
| Gov Icons (`540co`, 1.5.1)                             | Icons SIL OFL 1.1; code MIT; docs CC BY 3.0                                                                                                              | `LICENSE.md` at tag                                                                         |
| Weather Icons (erikflowers)                            | Icons SIL OFL 1.1; code MIT; docs CC BY 3.0                                                                                                              | README                                                                                      |
| `plantuml-stdlib` repository                           | No licence file at the root; README carries an MIT badge. Per-library licences are not stated in the repo (`tupadr3/README.md` has an empty `license:`). | README, file listing                                                                        |

Attribution the app would need, if these are bundled:

- **Font Awesome 5 and 6 icons (CC BY 4.0)** require credit, a link to the licence and an indication of changes. A line in the app's third-party notices plus the licence link is enough ("Font Awesome Free by Fonticons, Inc., CC BY 4.0, converted to PlantUML sprites by tupadr3, MIT"). Converting to a 16-level grayscale bitmap counts as a change; say so.
- **Apache 2.0 (Material)** requires the licence text and the NOTICE where there is one; no credit line in diagrams.
- **MIT** sets require the copyright and licence text in the distribution.
- **SIL OFL 1.1 (Gov Icons, Weather Icons, FA 4)**: the OFL covers the font; whether it covers a bitmap derived from a glyph is arguable. Do not bundle these without a decision, or leave them out.
- A third-party notices file (does the repo have one? add `docs/third-party.md` or the app's About page) listing each bundled set, its licence and link. Each bundled set would also get a `README.md` in its stdlib folder like the C4 one, with source tag and date.
- A diagram that uses an icon contains no copy of the icon, only a reference, so the person's own diagrams need no attribution. The app's exports (SVG, PNG) embed the rendered icon; CC BY applies to the icon, not to the diagram, and the usual practice is not to put credit in exports. Confirm with the licence owner's guidance before launch.

The above is a technical reading, not legal advice.

## 5. Bundling proposal (per icon, on demand)

Today `include-library.ts` uses `import.meta.glob("./stdlib/C4/*.puml", { query: "?raw", import: "default" })`: each file is its own lazy chunk, loaded only when a diagram includes it.

For icons, one file per icon with that glob would make thousands of chunks and a huge manifest. Proposal:

1. **Pack per set, not per icon, at build time.** A script (like `scripts/update-c4-stdlib.mjs`) reads the upstream tag and writes, for each set, one JSON file per alphabetic bucket (about 16 buckets of about 90 icons per set, about 40 KB gzipped each) plus a small index (`name -> bucket`) of about 20 KB. `import.meta.glob("./stdlib/tupadr3/*.json")` then yields a few dozen lazy chunks.
2. **Store the sprite once.** Only the grayscale rows are needed; the 4 macro lines per icon follow one pattern and can be generated. The rows can be kept as `z` compressed sprites (PlantUML's own encoding, which the engine already reads) to cut 2.9 KB to about 0.5 KB per icon before gzip.
3. **Resolve `!include <tupadr3/font-awesome-5/user>`** through the index to the bucket, load it, and extract the one icon (as the expander does for C4 files). `<tupadr3/common>` is a single file. Includes keep blocked for anything not in the index.
4. **Autocomplete and a picker** can use the index alone (names only, a few hundred KB for everything, loaded lazily when the user types `<tupadr3/`).

Bundle impact: the main bundle stays unchanged (index and buckets load on demand). The total in the build output for `font-awesome-5` plus `material` plus `devicons2` would be about 1 to 1.5 MB of lazy chunks (gzipped, uncompressed rows) or about a third of that with `z` rows. A single diagram with 5 icons loads one bucket per set, about 40 KB gzipped. If size matters more, ship only Font Awesome 5 and Material first (the plan's choice) and add sets on demand.

## 6. Timings

Measured end to end in the app after the fix, warm worker (first render of the page excluded), five runs each, time from typing the source to the new diagram on screen, including the render debounce. Chromium measures text natively; WebKit builds the font atlas.

| Diagram                                                    | Chromium (ms)           | WebKit (ms)                                                   |
| ---------------------------------------------------------- | ----------------------- | ------------------------------------------------------------- |
| C4 Container, 3 persons, **with** person icons             | 957 to 985 (cold 2,222) | 1,285 to 1,911 (cold 3,244)                                   |
| Same, `HIDE_PERSON_SPRITE()` (no icons)                    | 947 to 967              | 1,281 to 1,805                                                |
| 20 inline Font Awesome 5 icons (local copy, not committed) | 3,313 to 3,712          | 14,613 to 24,445 before the atlas fix; 12,660 to 14,885 after |

So person icons cost nothing measurable. Twenty icons cost about 2.5 s more in Chromium, about 120 ms per 48 x 48 sprite in total (not profiled; the PNG writer is a small loop over 9 K pixels and is unlikely to be the main part). WebKit is much slower and not yet understood: skipping sprite data in the atlas saved about 8 s, but 20 icons still take about 14 s there. The cause is not established (not profiled): either the engine's own sprite work or the rest of the render being slower in WebKit.

**Correction (I7b, section 10):** these timings started the clock when the test began typing the source into the editor. In WebKit, Playwright's `insertText` of the 20-icon source (about 12 KB, 1,000 lines) takes 10 to 13 s by itself, so about 13 of the 14 s were the harness, not the render. Measured from the moment the app sees the edit, 20 icons take about 1.3 s in WebKit and 0.5 s in Chromium.

## 7. Open risks

- **WebKit and icon-heavy diagrams**: resolved in I7b (section 10). 20 icons render in about 1.3 s and 40 in about 1.9 s from the edit; the 14 s above was the test typing the source into the editor.
- **Chromium stack overflow on SVG sprites with long path data** (Archimate). Engine limit, section 9.4; tupadr3 does not use SVG sprites.
- **Firefox:** a CSS attribute selector `image[href^="data:image/png..."]` does not match the engine's `<image>` there (the element has both `xlink:href` and `href`, and `getAttribute("href")` works). The e2e test reads the attribute instead.
- **Licences:** Font Awesome 4 and the OFL sets are not settled (section 4). The `plantuml-stdlib` repository has no licence file.
- **Exports:** checked and tested in I7a (section 9.1).
- **Zoom quality:** a 48 x 48 bitmap scales up blurry when the preview is zoomed; the official server has the same limit.
- The PNG writer stored uncompressed data (a 48 x 48 sprite was about 12 KB of base64, twice per image in the SVG). Fixed in I7b: real deflate, about half the size.

## 8. Recommendation for I7: go

Sprites work now with a small, contained change that keeps the sandbox, CSP and no-network rule as they are. Go, with these slices:

1. **I7a. Land the PoC** (this branch): sprite canvas, restored C4 person icon, atlas change, tests. Review the security argument in section 3.
2. **I7b. WebKit performance for sprites** (done, section 10): profiled the 20 and 40 icon cases; the gate (20 icons under 5 s in WebKit) holds at about 1.3 s.
3. **I7c. Licence decisions and notices**: settle FA 4 and the OFL sets, add the third-party notices file and the About entry. No files bundled before this.
4. **I7d. Build script and index** (`scripts/update-tupadr3-stdlib.mjs`): packed buckets, `z` rows, index, tests that the recorded tag and licence agree (as for C4).
5. **I7e. Font Awesome 5 and Material first**, then the other sets one at a time (S each as planned); expander resolves `<tupadr3/...>`; completion of icon names; a help section.
6. **I7f. Cloud libraries** (AWS, Azure, Kubernetes) later; their licences differ (AWS icons are CC BY-ND 2.0 as stated in the stdlib files) and need their own review.

## 9. I7a landed

Branch `feat/sprites`: the spike commit plus the follow-up below. Scope: render raster sprites, restore the C4 person icon, prove the exports, write the security argument down. No icon library is bundled.

### 9.1 Exports

Every path the app offers keeps the engine's `<image href="data:image/png;base64,...">`, for a C4 person icon and for an inline grayscale sprite. `tests/e2e/sprites-exports.spec.ts` renders both in a C4 tab and, for each export, decodes the result and checks that each sprite's rectangle holds several grey levels (a missing or blank sprite has one): quick SVG, quick PNG, quick PDF (the JPEG inside it), the export dialog's SVG (its second sanitising pass), snapshot (HTML) (also opened from a `file:` URL with no request and no CSP violation), and copy image (Chromium only, as the clipboard test already is). A last test puts a remote `<img:https://...>` and a `data:image/svg+xml` image in the source and asserts that no export contains either and nothing is requested. `render/sprite-export-path.test.ts` checks the same through `sanitizeSvg`, `prepareExportSvg` and `sanitizeSnapshotSvg` with a PNG from the worker's own writer, and pins the renderer frame CSP. Nothing needed fixing. Reports, collaboration and the PWA do not render engine output, so there is nothing to export there.

### 9.2 Security review

Written down in [rendering.md](rendering.md#raster-sprites-and-the-worker-canvas): what the old stub protected against, why the pixel path keeps that, where each sanitiser and CSP stands. No test asserted the old "raster disabled" behaviour (the only dependants were the C4 library override, now removed, and the failing sprites), so none had to change. One gap is reported, not changed: the shared `sanitizeSvg` leaves non-PNG `<image>` hrefs alone (the engine never writes them, the page CSP blocks them, the snapshot sanitiser strips them). An allow-list there is a sanitiser change and was left for a decision.

### 9.3 Regression runs

Run on Chromium, Firefox and WebKit: `c4`, `includes`, `includes-git`, `theme-gallery`, `security`, `preview-render-notice`, `renderer-performance`, `portable-document`, `export-options`, `snapshot-export` and the two sprite specs. Results are in the I7a hand-off report.

### 9.4 The Archimate stack overflow

Not ours. A sprite that is a single `<path d="...">` fails in Chromium once the path has roughly 50 to 80 segments (40 segments render, 80 do not, with or without newlines; about 1 KB is enough), with `RangeError: Maximum call stack size exceeded`. Firefox fails later (400 segments: `InternalError: too much recursion`); WebKit did not fail up to 2.9 KB. Deeply nested groups (300 levels), many short paths and 13 KB of small shapes all render, so the depth is in the engine's path data handling, one recursion level per segment. Our code never looks at sprite bodies in the worker (`getBBox` is text only; the font atlas skips sprite rows and SVG markup; sanitising runs on the result, after the engine). A `<style>` or gradient sprite fails differently (`Cannot read properties of null (reading 'bBZ')`), also inside the engine. Decision: a known limit. Workaround for authors: simplify the path or split it into shorter paths. A real fix would be a newer engine, or rewriting such sprites before rendering (not worth it yet). It does not affect the tupadr3 icons (bitmaps) or C4.

### 9.5 Still open

Licence decisions (I7c), the sanitiser allow-list above and zoom blur. WebKit speed and the PNG size were closed in I7b (section 10).

## 10. I7b: rendering many icons fast

Branch `feat/icon-render-speed`. Scope: find where the time goes for icon-heavy diagrams, fix what is real, add a benchmark and a regression test. No icon data is bundled; the fixtures are synthetic.

### 10.1 How it was measured

`tests/e2e/sprites-performance.spec.ts` renders generated 48 x 48 grayscale `/16` sprites (`tests/e2e/sprite-fixtures.ts`: deterministic rings and bars that differ per icon, one in eight is `/8`, one in eight `z` compressed) in a component diagram (`<$iconN>` in a rectangle) and in a C4 container diagram (`$sprite=`), at 1, 20 and 40 distinct icons, warm (a one-icon diagram is rendered first, then each fixture twice with a changed title). `SPRITE_BENCH=1 npx playwright test sprites-performance --workers=1` prints a JSON line per run. The phases are `plantuml:preview:*` performance measures that the app now records itself (latest only, no source text): `edit-to-post` (debounce, include expansion, atlas), `source-plan`, `font-atlas`, `worker-total`, `worker-sprites`, `worker-boxes` (text `getBBox`), `worker-hop` (worker to page), `sanitize-incoming`, then DOM insertion and paint up to two animation frames after the images are present.

The clock starts when the app sees the edit, not when the test starts typing. That is the whole story of the earlier numbers:

| Step (WebKit, 20 icons)                                       | Time                         |
| ------------------------------------------------------------- | ---------------------------- |
| Playwright `keyboard.insertText` of the 12 KB source          | 10.5 s (probe), 12.9 s (run) |
| CodeMirror transaction for the same text, dispatched directly | 31 ms (paint 140 to 210 ms)  |
| Everything the app does from the edit to the painted diagram  | about 1.3 s                  |

One `beforeinput` event arrives and the editor equals the text 127 ms after `insertText` returns, so the 10 s is spent inside the WebKit driver, not in the app. Typing time grows with the source: about 40 s for 40 icons. Chromium needs about 3 s (10 s for 40 icons) and Firefox 0.1 s for the same insertion. Icons that come from `!include` are not in the editor at all.

### 10.2 Where the time goes (after, median of 2 to 3 warm runs, ms)

| Browser  | Fixture   | Icons | Edit to post (atlas) | Worker (sprites, boxes) | Hop | Sanitise | DOM and paint | Total |
| -------- | --------- | ----- | -------------------- | ----------------------- | --- | -------- | ------------- | ----- |
| WebKit   | component | 1     | 169 (76)             | 30 (3, 1)               | 27  | 2        | 133           | 362   |
| WebKit   | component | 20    | 544 (213)            | 502 (27, 0)             | 22  | 10       | 174           | 1,275 |
| WebKit   | component | 40    | 886 (265)            | 801 (48, 2)             | 13  | 15       | 203           | 1,894 |
| WebKit   | C4        | 20    | 615 (312)            | 1,666 (56, 1)           | 28  | 24       | 183           | 2,504 |
| Chromium | component | 20    | 80 (no atlas)        | 303 (20, 0)             | 3   | 7        | 60            | 460   |

- **The engine is most of the worker time**: about 24 ms per icon in WebKit and 15 ms in Chromium; the C4 library adds about 0.9 s. Sprite encoding is 5 to 6 % of the worker time, text boxes nothing.
- **Edit to post** is the render debounce, include expansion and, in WebKit and Firefox, the font atlas. The atlas cost is measuring the real labels (`Item 1` to `Item 20` in 84 fonts each), not sprite rows: scanning the source with and without the sprite rows differs by 12 ms in WebKit (77 against 65 ms, everything cached).
- **Sanitising** is 10 to 24 ms and **DOM and paint** 0.13 to 0.28 s in WebKit.

### 10.3 Candidates checked

| Candidate                                     | Measured                                                                           | Verdict                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| PNG writer speed (`crc32`, `adler32`, base64) | 1.7 ms to encode 20 sprites, 9 to 11 ms with base64 (WebKit), 16 ms in Firefox     | Not a hot spot                          |
| PNG size (stored deflate)                     | 9.3 KB per sprite, SVG 596 KB for 20 icons (1,193 KB for 40)                       | Real, but not a time cost: fixed (10.4) |
| Caching identical sprites                     | The engine draws every use again; at 0.5 to 1.5 ms per sprite it is not measurable | Added (cheap, bounded)                  |
| Font atlas measuring sprite rows              | Already skipped; the rows cost 12 ms to scan                                       | Nothing to gain                         |
| DOMPurify on large `data:` hrefs              | 12 to 22 ms for 0.6 to 1.2 MB; 7 to 15 ms after the size fix                       | Not a hot spot. No sanitiser change.    |
| Repeated `getBBox`                            | 0.1 to 2 ms in total                                                               | Not a hot spot                          |
| Editor insertion                              | See 10.1: the harness                                                              | Not the app                             |

### 10.4 What changed

`render/sprite-canvas.ts` and the new `render/deflate.ts`:

- The PNG is written in the smallest exact colour type: grey when every pixel is opaque and has equal red, green and blue, grey with alpha when only the colour is grey (what the engine writes for a sprite: it varies alpha), RGBA otherwise. Each scanline uses the best of the five PNG filters, and the data is compressed with a small synchronous deflate (LZ77 with a hash chain, fixed Huffman code, wrapped as zlib with Adler-32). `CompressionStream` is asynchronous and the engine's canvas calls are not, so it could not be used.
- Identical bitmaps are encoded once: a bounded cache (256 entries, 8 MB, nothing over 256 KB per entry) of the pixels and the URL, compared in full on a hit.
- Result: the SVG for 20 icons goes from 596 KB to 284 KB (component) and 636 KB to 479 KB (C4, whose library text is the rest); for 40 icons 1,193 KB to 571 KB. Sprite encoding itself got a little slower (for 40 icons about 21 to 39 ms in Chromium; the filter and deflate pass) and sanitising a little faster (22 to 15 ms): end to end it is a wash within noise. The point is size: exports, snapshots, version history and the render cache hold half as much.

Why it is safe: the writer still only encodes pixels the engine computed in the buffer `createImageData` gave it. It decodes nothing, reads no URL, makes no request, keeps the 512 x 512 cap and the integer size checks, and the output is the same `data:image/png;base64,` URL as before, which the sanitiser, the CSP and every export path already accept. The sanitiser, CSP, sandbox, no-network rule and include blocking were not touched. Tests decode every colour type back to the exact RGBA input (a full inflate, unfilter and compare), check that identical input gives identical bytes, and check that the cache returns the right image and stays bounded; `deflate.test.ts` checks the compressor against Node's `inflateRawSync` for empty, tiny, random, long-run, window-wide and 258-length inputs.

### 10.5 Result: before and after

End to end from the app seeing the edit to the painted preview, warm, median of 2 runs (component 20 after: 3), milliseconds. Before is `origin/main` plus the timing marks; after adds the PNG change.

| Fixture   | Icons | Chromium before | Chromium after | Firefox before | Firefox after | WebKit before | WebKit after |
| --------- | ----- | --------------- | -------------- | -------------- | ------------- | ------------- | ------------ |
| component | 1     | 178             | 194            | 149            | 148           | 307           | 362          |
| component | 20    | 451             | 460            | 508            | 537           | 1,233         | 1,275        |
| component | 40    | 674             | 693            | 777            | 791           | 2,185         | 1,894        |
| C4        | 1     | 760             | 682            | 1,068          | 1,026         | 1,255         | 1,262        |
| C4        | 20    | 1,190           | 1,302          | 1,702          | 1,745         | 2,548         | 2,504        |
| C4        | 40    | 1,573           | 1,645          | 2,327          | 2,360         | 3,532         | 3,802        |

Rendered SVG size (KB, as the DOM serialises it): component 15 (1 icon), 284 (20), 571 (40), before 30, 596, 1,193; C4 24, 479, 957, before 31, 636, 1,271.

**Gate.** Twenty icons under 5 s warm in WebKit: met before and after, at about 1.3 s (component) and 2.5 s (C4, of which the C4 library is about 1 s). Chromium and Firefox are no slower than before (the differences are within the run-to-run spread of about 10 %). Forty icons: 1.9 s (component) and 3.8 s (C4) in WebKit, 0.7 and 1.6 s in Chromium, 0.8 and 2.4 s in Firefox. The 30 s render timeout is not near.

A regression test runs in every browser: `20 distinct icons render in a bounded time` fails if 20 icons take over 10 s from the edit or the SVG exceeds 450 KB.

### 10.6 What is left

- **I7c**: licence decisions and notices, unchanged.
- **I7d and I7e** (packed buckets, include resolution): the render path is ready for them. Plan for C4 plus 40 icons at about 3.8 s in WebKit, of which about 0.9 s is the C4 library and the engine takes about 24 ms per icon. Nothing in the app is worth changing before then; measure with `SPRITE_BENCH` once real icon sets are included.
- A diagram taller than about 4,000 px is refused by the size limit, which a chain of 40 icons hits; the fixtures are laid out in rows of five for that reason.
- Typing a very large source with Playwright's WebKit driver is slow (10 s per 12 KB). For large sources in e2e tests, dispatch through `EditorView` in `page.evaluate`.
- The sanitiser allow-list for `<image>` hrefs (section 9.2) is still open.

## 11. I7c: licence decisions

Decided 2026-11-28:

| Icon set                                                    | Licence                           | Decision     | What it requires                                                                            |
| ----------------------------------------------------------- | --------------------------------- | ------------ | ------------------------------------------------------------------------------------------- |
| tupadr3 `plantuml-icon-font-sprites` (the PlantUML wrapper) | MIT                               | Bundle       | Keep its copyright notice                                                                   |
| Font Awesome 5                                              | CC BY 4.0                         | Bundle first | Credit Font Awesome, link the licence, and say the icons were converted to PlantUML sprites |
| Material Design icons                                       | Apache 2.0                        | Bundle first | Include the licence text and notice                                                         |
| Font Awesome 4, Devicon, Gov Icons, Weather Icons           | FA4 unconfirmed; MIT; SIL OFL 1.1 | Later        | FA4's licence must be confirmed first                                                       |
| AWS cloud icons                                             | CC BY-ND 2.0                      | Not bundled  | No modified versions; converting to sprites arguably is one                                 |
| Bootstrap Icons (stdlib `bootstrap`, twbs/icons)            | MIT                               | Bundled      | Keep the copyright notice and licence text (2026-12-03, see I7g)                            |

AWS, Azure, Google Cloud and Office stay blocked (I7f review).

How credit is given:

- `THIRD_PARTY_NOTICES.md` at the repository root, with each source's copyright, licence, link and full licence text. It is generated by `node scripts/third-party-notices.mjs` from `apps/web/src/third-party-credits.json`, the bundled theme headers and each source's licence file, and a unit test fails when it is out of date. The same text is served as `third-party-notices.txt`.
- Help → **Credits and licences** lists every source with its licence and links to the full notices.
- I7e adds a credit next to the icon picker, and adds each icon set to `third-party-credits.json` (with its licence file) when it is bundled, then regenerates the notices.

The notices already cover what was bundled before I7: the engine (`@plantuml/core`, MIT), C4-PlantUML (MIT) and the 44 PlantUML themes. 31 themes are MIT, 3 Apache 2.0, one (`sunlust`) GPL 3+, and 9 declare no licence of their own (they come from the PlantUML project). The GPL theme was flagged for the owner's review, and on 2026-11-30 the owner decided to remove it: `sunlust` is no longer bundled, and `!theme sunlust` gets a warning and draws the diagram without a theme. 43 themes remain.

## 12. I7d landed

`scripts/update-tupadr3-stdlib.mjs <tag>` packs the tupadr3 sets into `apps/web/src/render/stdlib/tupadr3/`. Data only: nothing imports the buckets except tests, nothing is fetched at runtime, and the main bundle did not change. Run at tag `v3.0.0` (the latest tupadr3 release) on 2026-11-28.

**What was generated.** `font-awesome-5` (1,457 icons) and `material` (933 icons). Per set: `index.json` (`name -> bucket`), 14 files `bucket-<id>.json` and the set's licence file (FA5 `LICENSE.txt` at tag 5.15.3, Material `LICENSE` at tag 3.0.2). At the top: `common.puml` (as is), `LICENSE` (tupadr3, MIT), `manifest.json` (tag, date, counts, bucket sizes) and a `README.md` like the C4 one. tupadr3 takes Font Awesome 5 from the branch `5.x`, not a tag; 5.15.3 is the final 5.x release and the tag the licence was read at.

**Bucketing rule.** By the first character of the icon name, with small letters merged: digits and `a` go to `0a`, then `b`, `c`, `de`, `f`, `gh`, `ik`, `l`, `mo`, `p`, `qr`, `s`, `tu`, `vz`. Anything else falls into `0a`. The rule is fixed, not derived from the data, so a refresh never moves an icon. It exists in the script and in `tupadr3Bucket()` (`render/tupadr3-icons.ts`); a test checks that the committed files follow it. The largest bucket (`s` of Font Awesome 5) is 64 KB raw.

**The macro pattern holds.** All 2,390 files have the shape: `@startuml`, one 48x48/16 sprite named like the file, two blank lines, four `!define PREFIX_NAME(...)` lines, one `skinparam folderBackgroundColor<<PREFIX NAME>> White` line, `@enduml`, and no trailing newline. There were no exceptions. The script still stores any deviation (other size, other sprite name, other tail) as an object with only the deviating fields, and a file that does not even parse as sprite-then-macros whole as `{ "raw": ... }`, so nothing is dropped. For every icon the script regenerates the text from the entry and compares it with the upstream file before writing anything.

**`z` rows: yes.** A sprite is stored as PlantUML `z` data: one byte per pixel, raw deflate (level 9), PlantUML's 6-bit alphabet, the same encoding the e2e fixtures use and the engine reads. Decoding gives back the original hex rows exactly (proved for every icon by the script, and for five committed upstream files by the unit tests). The regenerated text still uses plain hex rows, so it is byte-identical to upstream.

**Sizes** (JSON files, bytes):

| Set            | Icons | Buckets raw | Buckets gzip | Index raw / gzip | Total raw | Total gzip |
| -------------- | ----- | ----------- | ------------ | ---------------- | --------- | ---------- |
| font-awesome-5 | 1,457 | 533,261     | 395,769      | 26,178 / 6,801   | 559,439   | 402,647    |
| material       | 933   | 219,718     | 156,611      | 18,603 / 4,861   | 238,321   | 157,117    |
| Both           | 2,390 | 752,979     | 552,380      | 44,781 / 11,662  | 797,760   | 564,042    |

The `z` text is base64-like and does not compress much more, so the saving against plain rows is modest after gzip (about 0.17 KB per icon gzipped, against the spike's estimate of about a third). It still avoids shipping and parsing 2.3 KB of hex per icon. A diagram with five icons from one set loads one bucket, 25 to 65 KB raw, 18 to 48 KB gzipped.

**Regenerating.** `regenerateTupadr3Icon(set, name, entry)` in `render/tupadr3-icons.ts` returns the exact upstream `.puml`. It is synchronous (it uses `fflate`'s `inflateSync`), so it can run inside the include expander. It also exports `tupadr3Bucket`, `TUPADR3_SETS` and `TUPADR3_BUCKETS`.

**Tests.** `render/tupadr3-icons.test.ts` (tag and licences against the README and manifest, index and bucket consistency, rule, every icon regenerates into a well-formed file, five upstream icons committed verbatim under `render/tupadr3-fixtures/` compared exactly, z round trip, exceptions). `tests/e2e/sprites-tupadr3.spec.ts` renders a regenerated icon through the real engine (Chromium, Firefox, WebKit). No test reads the network.

**What I7e must do.**

- Resolve `!include <tupadr3/common>` (copy of `common.puml`) and `!include <tupadr3/font-awesome-5/user>` / `<tupadr3/material/...>` through `index.json`, lazily load the bucket with `import.meta.glob("./stdlib/tupadr3/*/bucket-*.json", { import: "default" })` and call `regenerateTupadr3Icon`. Keep includes blocked for anything not in the index. Note `common.puml` and each icon are `@startuml` files: extract the body as the C4 expander does, and include `common` once.
- Add both sets and tupadr3 to `third-party-credits.json` (licence files are in the stdlib folders; FA5 needs the CC BY credit and the "converted to PlantUML sprites" note), regenerate `THIRD_PARTY_NOTICES.md`, and add the credit next to the picker and in Help.
- Completion of icon names from `index.json`, and the help section.
- The index is about 45 KB raw for both sets; load it lazily when the user types `<tupadr3/`.

## 13. I7e landed

`!include <tupadr3/common>`, `<tupadr3/font-awesome-5/<name>>` and `<tupadr3/material/<name>>` now resolve through the include expander, in every diagram kind, offline.

**How.** `render/tupadr3-library.ts` parses the target (`tupadr3Target`: `common`, or a bundled set plus a name; names are case-insensitive like the C4 library) and keeps the loaded text in a map. The expander stays synchronous, as for C4: `resolveIcon` in `render/includes.ts` answers from the map or returns a pending load, and `prepareIncludes` runs `loadTupadr3` (set index, then the one bucket, then `regenerateTupadr3Icon`) until nothing is pending. Icons and `common` are `library` origin files, so the existing body extraction (`@startuml` to `@enduml`) and once-only rule apply: `common` is expanded once however many icons are included (upstream icon files do not include it themselves; the user does). A name that is not in the set's index becomes the same `blocked` diagnostic as any other unbundled standard library file; other tupadr3 sets, other paths and URLs are untouched. The blocked message now reads "Only the C4 library and the tupadr3 Font Awesome 5 and Material icons are available offline." All callers (render, export, the include list, diagnostics) go through `expandIncludes`, so icons work wherever a C4 include does.

**Sizes** (production build, main chunk `index-*.js`): 1,292.54 kB raw / 393.74 kB gzip before, 1,299.34 kB / 395.56 kB after (+6.8 kB / +1.8 kB: expander glue, completion, Help text, credits JSON). The data is lazy: 28 bucket chunks (7 to 68 kB raw each), one index chunk per set, a 1.1 kB `common` chunk and a 2.1 kB `tupadr3-icons` chunk. A diagram with icons from one set loads that set's index, the buckets it needs and `common`. Nothing is fetched at runtime.

**Completion.** `icon-include-completion.ts` handles `!include <tupadr3/` in every diagram kind (tried before the kind's own completions): `common`, the two sets, then the icon names of the typed set, loaded from its index on demand. Each icon shows "Font Awesome 5 Free, CC BY 4.0" or "Material Design Icons, Apache 2.0" as its detail and the macro as its info.

**Credits and Help.** `third-party-credits.json` has entries for tupadr3 (MIT), Font Awesome 5 Free (CC BY 4.0, converted to PlantUML sprites by tupadr3) and Material Design Icons (Apache 2.0); the notices were regenerated. Help has an "Icon libraries" section (common plus an icon, an `FA5_USER(alias, "label")` example, bundled sets, everything else blocked). There is still no picker; the credit lives in the completion detail and Help.

**Tests.** `render/tupadr3-includes.test.ts`, `icon-include-completion.test.ts`, and `tests/e2e/icons-tupadr3-includes.spec.ts` (component diagram with two icons, C4 `$sprite`, blocked sets, completion, SVG export, Help search) on Chromium, Firefox and WebKit.

**Remaining.** Other tupadr3 sets (govicons, weather, ...) need their own packing and credits; the include path takes new sets by adding them to `TUPADR3_SET_CREDITS` and the icon module's `TUPADR3_SETS`. The icon picker covers the four tupadr3 sets and the Kubernetes sprites (see I7f below). `bootstrap` (twbs/icons, MIT) was packed afterwards (I7g).

**I7 follow-up: Devicons.** `devicons` (191 icons, prefix `DEV`, vorillaz/devicons, MIT stated in its README only, so its licence file is a copy of that statement with the commit) and `devicons2` (965 icons, prefix `DEV2`, devicons/devicon v2.16.0, MIT, Copyright konpa) are bundled the same way as the first two sets. Both are exposed as `<tupadr3/devicons/...>` and `<tupadr3/devicons2/...>` by upstream PlantUML too. Added about 73 KB and 464 KB of bucket JSON (plus 3 KB and 22 KB indexes), all lazy.

**I7f: Kubernetes.** The stdlib `kubernetes` files (Apache 2.0, artwork from octo-technology/kubernetes-icons, now kubernetes/community icons, Apache-2.0 or CC-BY-4.0) are bundled unpacked under `stdlib/kubernetes/` (about 306 KB in six sprite files plus a skinparam file, each lazy) and resolve as `<kubernetes/...>` through the library glob in `render/include-library.ts`. Details and the licence chain: [includes-c4-plan.md](includes-c4-plan.md) section 6. The icon picker lists the sprites too (2026-12-02): it parses the names and `z` data from the unlabeled 25pct file when it opens, previews them like the other sets, and inserts `rectangle "<$name>\nLabel" as name_icon` plus the 25pct unlabeled include when no Kubernetes sprite file is included yet.

**I7g: Bootstrap Icons.** The PlantUML stdlib's `bootstrap` set (`stdlib/bootstrap1.13.1/bootstrap.puml` at plantuml-stdlib commit 6a9993f, linked as `<bootstrap/bootstrap>`) holds the 2,078 Bootstrap Icons 1.13.1 (twbs/icons, MIT, Copyright The Bootstrap Authors; the stdlib README declares MIT too) as one 1.08 MB include file of SVG sprites `bi-NAME`. It is not a tupadr3 set, so it has its own script (`node scripts/update-bootstrap-stdlib.mjs`, pinned commit, checks that every icon regenerates byte for byte) and its own packing under `render/stdlib/bootstrap/`: an index (name to bucket, 43 KB) and 14 alphabetic bucket files (0a to vz, 23 to 140 KB each, 951 KB in all), each lazy. An icon is the `d` of its single path or a short element list. `!include <bootstrap/bootstrap>` (or `<bootstrap1.13.1/bootstrap>`) expands to the sprite blocks of only the `bi-` names the diagram (or a document it can include) mentions, so a diagram using three icons loads one to three buckets and the engine sees a few hundred bytes instead of 1 MB. Per-icon include paths do not exist upstream, so none are offered. Completion: `!include <bootstrap/` and `<$bi-` names; the icon picker lists the set (inserting `rectangle "<$bi-NAME>\nLabel" as name_icon` and the include); Help and the notices credit it; the include hints know `bootstrap` (a misspelt `<bootsrap/bootstrap>` suggests the right path). The main chunk does not grow beyond the few lines of wiring.

**I7g engine limit (found while testing).** The engine's SVG sprite reader recurses over the characters of a path's `d`. In the renderer worker, Chromium's stack overflows from about 700 characters ("RangeError: Maximum call stack size exceeded", which fails the whole preview); the same path draws on the main thread, and Firefox and WebKit took 805 characters in a probe (their limit was not found). It is the engine alone, not the include: an inline sprite with the same path fails the same way, and splitting the path over lines, adding spaces, changing the attribute order or quoting made no difference. 261 of the 2,078 icons have a path over 680 characters (gear, puzzle, tux ...). Rather than let one such icon fail the preview, the expansion replaces a sprite whose path is longer than `BOOTSTRAP_MAX_PATH_CHARS` (640, with margin) by a hollow square and adds a `simplified` warning to the include line that names the icons (289 of the 2,078 icons). Splitting a long path into several elements is not safe in general (a hole needs the outline in the same path). Lifting the limit needs a larger worker stack or the engine on the main thread; neither is in scope here.

**I7g follow-up: hidden from the picker and completion.** The 289 icons over the limit are left out of Insert, Icon and of the `<$bi-` suggestions (1,789 are listed). `loadBootstrapDrawable()` in `render/bootstrap-library.ts` reads only the index: `scripts/update-bootstrap-stdlib.mjs` applies the limit (shared in `render/bootstrap-limit.json`) while packing and marks each such icon with a trailing `!` in `index.json` (43,522 to 43,811 bytes), so no bucket is loaded for the picker or completion. A unit test applies `bootstrapTooDetailed` to every bucket and fails if the marks and the rule disagree, so there is one rule; the include expansion still checks at run time. Typing such a name by hand still expands to the hollow square with the `simplified` warning.
