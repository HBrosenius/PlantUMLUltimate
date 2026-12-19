---
title: K1 draft handoff waits for the new document
author: HBrosenius
date: 2026-12-19
branch: k1-ai-drafts-copy-prompt
cost: { minutes: 30, tokens: 7949 }
id: l-cbf60f15
scope: repo
status: active
src: agent
touches:
  - apps/web/src/features/ai-edits/use-ai-edit-launcher.ts
  - apps/web/src/NewDocumentDialog.tsx
---

decided: the Describe it draft dialog opens from a launcher effect when a different document than the one active at request time becomes active and has the requested kind (draftDecision), with a 5 s timeout, instead of a fixed timer. ruled out: matching on the created document id, because createDocument and addProjectDiagram return no id (void and boolean); changing those across the app was not worth it. watch out: the chooser must call requestAiDraft before creating the starter, since after an awaited add-to-project the new document may already be active and the baseline id would be the new one; the launcher gets the active document id through the grouped document value in useAiRangeActions, because App.tsx is at its line budget.
