---
title: "Short-viewport reflow, light-theme contrast and keyboard moves (audit A7, A8, A11)"
author: HBrosenius
date: 2026-12-19
branch: a11y-a7-a11-a8
cost: { minutes: 30, tokens: 62118 }
id: l-742e5a2c
scope: repo
status: active
src: agent
touches:
  - apps/web/src/AddMenu.tsx
  - apps/web/src/App.tsx
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/PlantUmlPreview.tsx
  - apps/web/src/VersionHistoryDialog.tsx
  - apps/web/src/ai-ranges.ts
  - apps/web/src/app/WorkspaceDiagramPane.tsx
  - apps/web/src/app/lazy-previews.tsx
  - apps/web/src/app/use-active-document-model.test.tsx
  - apps/web/src/app/use-app-commands.ts
---

Decided: below 500px of viewport height the page itself scrolls (chunk 25-short-viewport.css: html/body/#root height auto, .app workspace row max(300px, 100dvh)) instead of collapsing the ribbon, so every control stays reachable and nothing is hidden; use-workspace-layout.ts re-measures --workspace-top on scroll. The .app grid has four rows (ribbon, file line, workspace, status bar): a 5-row template silently gives the workspace height to the wrong row. Ruled out: collapsing chrome (hides controls at 200 % zoom). Found: Class/Component inspectors already had a Package select using the drag operation, so A11 there was only a rename to 'Move to package/container'. The 'amber Gantt bar' and '#989898' closed-day text are PlantUML SVG attributes, not app CSS: fixed with attribute selectors in chunk 03 (the diagram is white paper in dark theme too). Watch out: the 320x200 chooser dialog is itself nearly unusable (sticky tabs cover the list), so e2e creates the document at normal size and then resizes; tests/e2e/contrast.ts is a computed-colour scanner (no axe in repo) that skips disabled controls.
