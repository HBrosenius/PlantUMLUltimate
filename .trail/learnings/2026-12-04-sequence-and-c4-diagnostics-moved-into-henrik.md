---
title: Sequence and C4 diagnostics moved into diagram-sequence and diagram-c4
author: Henrik
date: 2026-12-04
branch: worktree-agent-ad01c1bd5297b7dba
cost: { minutes: 1668, tokens: 9307995 }
id: l-377acaaa
scope: repo
status: active
src: agent
touches:
  - apps/web/src/c4-language.ts
  - apps/web/src/diagnostics-parity.fixture.json
  - apps/web/src/diagnostics-parity.test.ts
  - apps/web/src/diagram-c4-issues.ts
  - apps/web/src/include-hints.test.ts
  - apps/web/src/render/tupadr3-library.ts
  - apps/web/src/sequence-language.ts
  - packages/diagram-c4/src/diagnostics.test.ts
  - packages/diagram-c4/src/diagnostics.ts
  - packages/diagram-c4/src/includes.ts
---

## Decided
sequenceDiagnostics moved verbatim to packages/diagram-sequence/src/diagnostics.ts and c4Problems/c4Diagnostics to packages/diagram-c4/src/diagnostics.ts, returning plain {from,to,severity,message,source} objects that CodeMirror accepts structurally, so apps/web only re-exports them and keeps the quick-fix adapters. c4 checks needed c4IncludeEffect, which needed tupadr3Target and TUPADR3_SET_CREDITS from render/tupadr3-library.ts; that file also holds import.meta.glob loaders, so only the pure naming half moved (diagram-c4/src/tupadr3-target.ts) and tupadr3-library re-exports it. Identical behaviour is pinned by apps/web/src/diagnostics-parity.fixture.json, recorded from the old code over every @startuml string literal in the repo plus line-deletion and truncation variants.

## Tried and ruled out
- Moving the generic statement, quote, brace and terminator checks for the CLI: they take the app's DiagramKind, depend on block-repair-safety, diagram-c4-issues and diagram-state-issues, and are only trustworthy after analyzeDiagram's repair-consistency filtering, so raw use in the CLI would add false positives.
