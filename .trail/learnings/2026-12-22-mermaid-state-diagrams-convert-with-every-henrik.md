---
title: "Mermaid state diagrams convert with every state declared, and links across concurrent regions are left out"
author: Henrik
date: 2026-12-22
branch: mermaid-state-import
id: l-13a4712f
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/mermaid-events.ts
  - apps/web/src/mermaid-import.test.ts
  - apps/web/src/mermaid-import.ts
  - docs/improvement-audit-2026-12-19.md
  - package-lock.json
  - packages/mermaid-import/package.json
  - packages/mermaid-import/src/detect.ts
  - packages/mermaid-import/src/mermaid-converter.ts
---

## Decided
- The first `id : text` in Mermaid replaces the shown name, but PlantUML shows both, so the first text becomes the label and only later ones become description lines.
- Every state is declared in its own composite and region before the transitions. That keeps the document detected as State even without a start point, and keeps states in the right region.
- Links from a second or later concurrent region to anything outside it are left out and reported. PlantUML refuses the whole diagram otherwise ("The state y cannot be used here").
- A composite on one line is split into statements before the main loop, so it goes through the same code as the multi-line form.

## Tried and ruled out
- Writing a transition where Mermaid wrote it: a link between two first-region states placed after `--` made the engine fail. Random diagrams rendered in the engine found this. It is now written at the top level.
- Guessing where one statement ends when a line has no `;` between them. How Mermaid splits these was not confirmed, so unreadable ones are reported.

## Watch out
- PlantUML does not draw text on choice, fork and join. It is kept in the source and reported.
- Crow's-foot marks such as `||--` inside any text make the app detect another diagram kind, so those characters are escaped.
- Which composite a state belongs to when it is only mentioned, never declared, is our reading of Mermaid and was not checked against Mermaid itself.

In the code: packages/mermaid-import/src/state.ts, state-statements.ts, state.test.ts.
