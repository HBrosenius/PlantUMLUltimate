---
title: "Context menus opened from a diagram preview must be portalled out of it, or they open under side panels"
author: HBrosenius
date: 2026-12-01
branch: ux/u2-initial-fit
cost: { minutes: 22, tokens: 40296 }
id: l-61b2d8ba
scope: repo
status: active
src: agent
touches:
  - apps/web/src/SequenceDiagramPreview.tsx
  - tests/e2e/ai-edit-providers.spec.ts
---

## Decided
The sequence preview's right-click "Ask AI to change this…" menu renders through a portal into the .app element, not inside the preview.

## Tried and ruled out
Raising its z-index (it was already 50, position: fixed). The preview is its own stacking context, so no z-index inside it can lift a menu above the side inspector.

## Watch out
Portal into .app, not document.body. The theme variables that menus are styled with are defined on .app. The bug showed up only once diagrams opened at a larger zoom put messages next to the inspector, so a layout change elsewhere can surface it in other previews' menus too.

In the code: apps/web/src/SequenceDiagramPreview.tsx (aiMenu, createPortal), tests/e2e/ai-edit-providers.spec.ts askFromMessage.
