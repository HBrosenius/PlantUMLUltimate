---
title: Make room in the main bundle by finding small helpers that hold large content in it
author: Henrik
date: 2026-12-23
branch: main-bundle-room
cost: { minutes: 1, tokens: 1106 }
id: l-b32ccb81
scope: repo
status: active
src: agent
---

## Decided
When the main bundle is near its limit, first look for a large module that only a lazy window needs but that startup code still imports for one small helper. Move the helper to its own file. Nothing new is loaded on demand, so first render, offline use and load failures behave as before.

In the code: `exampleFileName` moved from `starter-examples.ts` to `example-file-name.ts`. Measured 395,178 to 390,517 bytes gzip (4,661 saved). To see what the chunk holds, build with `npx vite build --sourcemap --outDir <temp folder>` and add up the bytes per source from the source map.

## Tried and ruled out
Loading the board's engine transform or the board notice and fixes on demand: the code runs synchronously, so behaviour would change for a gain of a few hundred bytes.

In the code: `render/board-look.ts` (about 220 bytes), `wbs-language.ts` (about 440 bytes).

## Watch out
A type import from a large module is free; a single value import brings the whole module in. `c4-starters.ts` stays in the main bundle because new C4 documents need its source synchronously.
