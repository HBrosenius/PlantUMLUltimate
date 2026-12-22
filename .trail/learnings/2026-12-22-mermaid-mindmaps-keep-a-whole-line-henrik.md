---
title: Mermaid mindmaps keep a whole line even where Mermaid hides the text before a bracket
author: Henrik
date: 2026-12-22
branch: mermaid-mindmap-import
id: l-539cc63b
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/OpenWorkDialog.test.tsx
  - apps/web/src/mermaid-events.ts
  - apps/web/src/mermaid-import.test.ts
  - apps/web/src/mermaid-import.ts
  - docs/improvement-audit-2026-12-19.md
  - package-lock.json
  - packages/mermaid-import/package.json
  - packages/mermaid-import/src/detect.ts
---

## Decided
- In Mermaid, everything before the first bracket is a hidden id, spaces included, so `Uses (advanced)` shows only "advanced". We keep the whole line and say so in the report, because authors usually mean all of it and no text should be lost.
- Extra roots are kept and reported. Mermaid treats a second root as an error; PlantUML draws both.
- All nodes use PlantUML's boxed form. Circle, bang, cloud and hexagon are reported as drawn as boxes.

## Watch out
- The Mermaid reader trims every line for all diagram kinds. A mindmap's structure is its indentation, so the widths are carried beside the lines. A tab counts as one character, as in Mermaid.
- Checked against Mermaid's own lexer and parser source, not only its documentation.
- PlantUML's engine refuses very large mindmaps (images over 4096 px); the converted source is still valid.

In the code: packages/mermaid-import/src/mindmap.ts and `indents` in detect.ts.
