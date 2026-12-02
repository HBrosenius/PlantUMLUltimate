---
title: "Typed editor changes render at default priority, so an inspector click can build on a stale source"
author: Henrik
date: 2026-12-02
branch: fix-editor-sync-race
cost: { minutes: 90, tokens: 1419306 }
id: l-a930d371
scope: repo
status: active
src: agent
touches:
  - "apps/web/src/CodeEditor.tsx#CodeEditor"
---

Decided: the CodeEditor update listener publishes user-event transactions (typing, paste, delete; CodeMirror annotates them with a userEvent) inside flushSync. CodeMirror reports typed input from its DOM observer, which on WebKit runs outside any discrete browser event, so React gives the setWorkspace update default priority. A discrete event handled before that render (an inspector control) renders its own sync lane first from the previous source, computes its edit from that source, and its absolute write replaces the typed text. Flushing keeps every commit based on the latest typed text and keeps Undo as two steps: Edit source, then the inspector edit. Ruled out: a debounce or timeout (there is none to cancel; the delay is React scheduling), and a latest-source ref (inspectors compute the new source before calling commitSource, so a ref cannot restore the typed text). Watch out: apps/web/src/CodeEditor.sync-race.test.tsx reproduces it deterministically with fake timers, but the Playwright test cannot, because Playwright's own delay between steps lets the render happen first. The Calendar 'Project starts' date field loses a fill about 1 run in 8 on WebKit even with no typing before it; that is a separate flake, so use the Saturday checkbox for Calendar e2e checks.
