---
title: "Firefox tupadr3 completion flake: CodeEditor wrote a stale value back"
author: Henrik
date: 2026-12-05
branch: worktree-agent-a0d29eb5c830903d7
cost: { minutes: 90, tokens: 3412197 }
id: l-502edab7
scope: repo
status: active
src: agent
touches:
  - "apps/web/src/CodeEditor.tsx,apps/web/src/stale-echo.ts"
  - tests/e2e/icons-tupadr3-includes.spec.ts
---

Cause: in CodeEditor the value-sync effect replaced the whole doc whenever the value prop differed from the editor doc. Under load in Firefox a render of an earlier keystroke committed after newer typing, so the effect wrote the older source back, dropped the newer text and moved the cursor to offset 0. The e2e failure screenshot showed the typed include text split across line 1 and line 2 and the generic keyword list open, not the tupadr3 list. It was never a lazy icon bucket or completion debounce problem. Fix: CodeEditor remembers the sources it reported via onChange and isStaleEcho skips a value that is an older reported source with a newer one pending; a value it never reported is external and still syncs, so undo and collaboration are unaffected. Reproduced locally with PW_WORKERS=6 --repeat-each=30 on firefox: about 10 failures before, 0 of 30 after. Ruled out: waits or retries in the spec.
