---
title: Keyboard selection sends focus to the inspector; the keystroke must be the latest key
author: HBrosenius
date: 2026-12-19
branch: a11y-a3-a2-keyboard-focus
cost: { minutes: 25, tokens: 62780 }
id: l-e94b512d
scope: repo
status: active
src: agent
touches:
  - apps/web/src/CodeEditor.tsx
  - apps/web/src/InspectorPanel.tsx
---

Decided: Enter or Space on a diagram element (capture keydown in keyboard-selection-focus.ts) arms a one-shot flag; CodeEditor's reveal-in-source effect and a freshly mounted InspectorPanel then focus the inspector heading instead of the editor. Pointer selection still focuses the editor on purpose. Escape or Close returns focus to the remembered element (re-found by selector if the SVG re-rendered). Gantt date strips are one roving tab stop each, and the footer strip is moved to the end of the SVG so it comes after the bars. Ruled out: a time window alone. The flag must be cleared by any later keydown or pointerdown, otherwise pressing C (keyboard connect) within 1.5 s of an Enter re-selects and steals focus into the inspector (editor-usecase 'selects and reorders Use Case objects with the keyboard' caught it). Watch out: window.getSelection() no longer shows the editor selection after a keyboard selection because the editor is not focused; e2e reads it with readEditorSelection() in tests/e2e/editor-helpers.ts. DiagramPreview.tsx is at its line budget: add logic to render/gantt-date-strip.ts instead.
