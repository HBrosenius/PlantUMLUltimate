---
title: "The live cursor is a per-document store, not session state (P3)"
author: HBrosenius
date: 2026-12-17
branch: fix-p3-cursor-rerenders
cost: { minutes: 120, tokens: 294238 }
id: l-e316a152
scope: repo
status: active
src: agent
touches:
  - apps/web/src/use-persisted-workspace.ts
  - apps/web/src/app/build-source-editor.tsx
---

Decided: onCursorChange writes the cursor to app/cursor-store.ts (keyed by document id, with the session cursor object it was read against as base) instead of update('cursor'), so a cursor move no longer replaces the session and re-renders App (36 -> 3 component renders per arrow key in dev). The status bar (CursorPosition), rename command (read lazily through a getter on the command), tab-switch restore and collaboration start read it through resolveCursor; use-persisted-workspace writes it into the saved session with withLiveCursors (navigation save 150 ms after the last move, pagehide, visibilitychange, each journal write). Why the base object: any other writer of a document's session cursor (file replaced, restore, new document) creates a new object, so the stale live entry stops applying and the session value wins; this is what answers the earlier worry that a throttled write could attribute a cursor to the wrong document. Ruled out: a debounced setSession of the cursor (still one App render per pause) and memoising the ribbon (it no longer re-renders on cursor moves; typing still renders App about 4 times per keystroke, which this did not change). Watch out: counting renders with a devtools hook must compare each fiber with its alternate and descend only where child !== alternate.child, otherwise bailed-out subtrees keep a stale PerformedWork flag and are counted; and CodeEditor's own cursorPosition state still renders CodeEditor per move.
