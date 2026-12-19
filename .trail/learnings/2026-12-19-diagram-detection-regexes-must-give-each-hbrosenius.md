---
title: "Diagram detection regexes must give each character to one part, and CodeQL re-flags old regexes when new code feeds them"
author: HBrosenius
date: 2026-12-19
branch: k3-generic-plantuml-kind
cost: { minutes: 10, tokens: 131271 }
id: l-a260b97d
scope: repo
status: active
src: agent
touches:
  - packages/review-core/src/diagram-kind.ts
  - apps/web/src/ActivityDiagramPreview.tsx
  - apps/web/src/C4DiagramPreview.tsx
  - apps/web/src/ClassDiagramPreview.tsx
  - apps/web/src/CodeEditor.tsx
  - apps/web/src/DiagramPreview.tsx
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/MindmapDiagramPreview.tsx
  - apps/web/src/MobileWorkList.test.tsx
  - apps/web/src/MobileWorkList.tsx
---

## Decided
The use case and sequence detection regexes were rewritten so no two neighbouring parts can match the same characters: names cannot end in `.`, a leading `o`/`x` only decorates an arrow after a space, the arrow head takes every adjacent `o`/`x`, arrows match from the start of their `-`/`.` run (lookbehind), and use case names hold no parentheses. Each runs in about 1 ms on 40k-character attack lines that took up to 3 s before.

## Tried and ruled out
Leaving the two old alerts open as "already known on main": CodeQL counted them as new on the K3 PR because the new re-detection path (collaboration text) reached them, and the PR check failed.

## Watch out
Before changing a detection regex, diff old against new on a few hundred thousand random short strings over the arrow/name alphabet, and time it on pumped strings (`"[" + ".."*20000`, `"-"*20000`, `"a->" + " "*20000 + "x"`). The rewrite changed only lines whose name starts with `.` and nested `((..))` use case names.

In the code: packages/review-core/src/diagram-kind.ts (SEQUENCE_MESSAGE, USECASE_RELATION, TIMING_DECLARATION).
