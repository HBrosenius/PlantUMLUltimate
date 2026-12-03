---
title: "A typed editor change must be rendered before an outside control acts, without flushing every keystroke"
author: Henrik
date: 2026-12-02
branch: fix-editor-sync-race
cost: { minutes: 150, tokens: 1451708 }
id: l-92a45c59
scope: repo
status: active
src: agent
touches:
  - "apps/web/src/CodeEditor.tsx#CodeEditor"
---

Decided: CodeEditor marks a typed change (a transaction with a CodeMirror userEvent) as published but not yet rendered, and clears the mark in a layout effect once the value prop equals the editor document. A capture-phase window listener (pointerdown, mousedown, touchstart, keydown, focusin, input, change, click) renders that change synchronously with flushSync before React's root listener handles a discrete event whose target is outside the editor. It does so by calling onRenderPending, which writes the editor text into the workspace source absolutely. Why: CodeMirror reports typed input from its DOM observer, which on WebKit runs outside any discrete browser event, so React renders it at default priority. An inspector control handled first renders its own sync lane from the previous source and its absolute write replaces the typed text. Undo stays as two steps: Edit source, then the inspector edit. Ruled out: flushSync on every typed transaction (it worked but made typing 15 to 25 percent slower in benchmarks/responsiveness.mjs), a debounce or timeout (the delay is React scheduling, not a timer), a latest-source ref (inspectors compute the new source before calling commitSource), and an empty flushSync (it renders only the sync lane, which skips the pending default-lane update, so it has to carry an absolute write). Watch out: CodeEditor.sync-race.test.tsx reproduces the ordering with fake timers; the Playwright test cannot, because Playwright's own delay lets the render happen first. The Calendar Project starts date fill loses its value about 1 run in 8 on WebKit even with no typing, which is a separate flake; use the Saturday checkbox for Calendar e2e checks.
