---
title: "CodeMirror's forceLinting does nothing once the scheduled lint has run"
author: Henrik
date: 2026-12-22
branch: include-warning-refresh
id: l-894ea721
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/include-editor.ts
---

## Decided
- When something the linters read outside the document changes (include results, read-only), dispatch an effect that `needsRefresh` recognises and then call `forceLinting`, because `forceLinting` only runs a lint that is still waiting; the effect schedules one.

## Ruled out
- `forceLinting` alone: it fails when include results arrive more than 120 ms after the last edit, because that lint has already run. The line then stayed unmarked until the next edit.

## Watch out
- It showed up as a WebKit failure of `include-hints.spec.ts` on slow CI machines and looked like a flaky test.
- `delay` is the largest of all the linters' delays, and `needsRefresh` of any linter reruns them all.

In the code: `refreshLinting` and `includeLinter` in apps/web/src/render/include-editor.ts.
