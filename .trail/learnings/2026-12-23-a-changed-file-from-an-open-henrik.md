---
title: "A changed file from an open repository is kept when its tab closes, instead of asking"
author: Henrik
date: 2026-12-23
branch: w2-pr
id: l-815ae5ea
scope: repo
status: active
src: agent
touches:
  - tests/e2e/repository-workspace.spec.ts
  - apps/web/src/app/RepositorySlot.tsx
  - docs/repository-workspace-plan.md
---

## Decided
Closing a changed tab of the open repository asks nothing, because the workspace keeps the text and the version it started from. The text of an open file lives only in its tab; the workspace takes it over when the tab closes. A tab belongs to the workspace when its Git origin names the same host, repository and branch, however it was opened.

Only changed files are stored, inside the recovery record, not the whole repository.

## Tried and ruled out
A size limit on kept text: a text over it was dropped without a word after the app had said it was kept. Anything the workspace stores must come back unchanged when it is read, and a test checks that.

Working out the diagram type of kept files on every keystroke: about 12 ms with 15 files. The type is stored with the text.

## Watch out
The workspace code loads on demand. A tab closed before it has loaded is held in memory and handed over, and the "without saving" question stays in that case.

A control that acts at once after typing sees the previous text, because typed text renders a moment later. The editor renders it first for clicks outside it and for Ctrl/Cmd shortcuts.

Several of the browser tests take 20 to 29 of their 30 seconds in WebKit on Windows. Don't make them longer, and don't judge a timeout from a run on a busy computer.

In the code: `apps/web/src/features/repository/`, `apps/web/src/app/RepositorySlot.tsx`, `use-document-tab-lifecycle.ts`, `CodeEditor.tsx`; `docs/repository-workspace-plan.md`, section 12.
