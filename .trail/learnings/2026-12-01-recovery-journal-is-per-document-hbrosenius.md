---
title: Recovery journal is per document
author: HBrosenius
date: 2026-12-01
branch: perf/p4-recovery-journal
cost: { minutes: 25, tokens: 47752 }
id: l-a70e33f7
scope: repo
status: active
src: agent
touches:
  - tests/e2e/ai-edit-state.spec.ts
  - apps/web/src/ActivityDiagramPreview.tsx
  - apps/web/src/C4DiagramPreview.tsx
  - apps/web/src/ClassDiagramPreview.tsx
  - apps/web/src/DiagramPreview.tsx
  - apps/web/src/MindmapDiagramPreview.tsx
  - apps/web/src/PreviewToolbar.tsx
  - apps/web/src/SequenceDiagramPreview.tsx
  - apps/web/src/StateDiagramPreview.tsx
  - apps/web/src/UseCaseDiagramPreview.tsx
---

Browser recovery is a per-document journal in localStorage: recovery.v7:<scope> holds tab order and layout, recovery-doc.v1:<scope>:<id> holds one document each, and an edit writes only the edited document. The unscoped recovery.v6 copy (what a new browser tab starts from) is rewritten only on pagehide, when hidden, and every 30 s, so e2e specs that watch edits land must read the scoped journal (tests/e2e/recovery-journal.ts), not the unscoped key. IndexedDB keeps one whole-session record per tab (current:<scope>); the unscoped current record is the second put and is refreshed only with the shared copy. Pruning runs on a timer after saves, never on the write path. Old v6 scoped copies still restore and are removed on the first journal write.
