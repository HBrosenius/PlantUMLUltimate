---
title: Memoising the shared diagram components (D5)
author: HBrosenius
date: 2026-12-18
branch: d5-memoisation
cost: { minutes: 150, tokens: 111344 }
id: l-224aa983
scope: repo
status: active
src: agent
---

Decided: wrap six of the seven shared components in memoStable (WorkspaceMain stays plain) (memo-stable.tsx), which runs the props through useStableActions (use-stable-value.ts) before React.memo, instead of useCallback in App. Why: App.tsx sits exactly on its line budget and builds ~60 callbacks inline per render, so stabilising them in App would have grown it; inside the wrapper it costs no App lines, and the wrapper renders cheaply with App while memo skips the heavy body. useStableActions gives every function member one identity that calls the latest closure (latest set during render, for children that call it while rendering, and again in useInsertionEffect, which runs before any child layout effect, so no stale closure), and returns the same object until a non-function member changes. Ruled out: a stable-by-getter object (it hid data changes from memo); a ref-only wrapper with no insertion effect (a child layout effect would call a stale function). Watch out: never memoStable a component that calls a function prop while rendering when that closure holds data that is not also a prop. WorkspaceMain gets renderSourceEditor, a render function over ~50 App values; with a stable wrapper the source editor lost its symbol highlights (e2e editor-class/activity/c4 failed), so Main is left unmemoised. Memo only helps when the remaining object props are stable too, so the sources were fixed where built (editors, multi-selection, single-file project, resource capacities fallback `?? {}`, project WBS-Gantt lists, command items, presentation lists, empty link list); an inline [] or {} default in App or a hook defeats it. Typing still re-renders each component once per source change because workspace, tabs and parseResult follow the source, so the win is the second App render per keystroke and every non-typing render (palette open/close: 9 to 0 renders). Measure with a render probe inside memo, remembering StrictMode doubles dev counts.
