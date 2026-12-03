---
title: A DOM listener below the React root can drop typed input in a controlled field
author: Henrik
date: 2026-12-03
branch: worktree-agent-afa1ad830a145a6e8
cost: { minutes: 28, tokens: 193289 }
id: l-45e1ff3f
scope: repo
status: active
src: agent
touches:
  - apps/web/src/App.tsx
  - apps/web/src/DividerInspector.tsx
  - apps/web/src/GanttAutoApplyInspectors.test.tsx
  - apps/web/src/LegendInspector.tsx
  - apps/web/src/MilestoneInspector.tsx
  - apps/web/src/SequenceAutoApplyInspectors.test.tsx
  - apps/web/src/SequenceMessageInspector.tsx
  - apps/web/src/SequenceParticipantInspector.tsx
  - apps/web/src/SequenceSettingsInspector.tsx
  - apps/web/src/SequenceStructureInspector.tsx
---

A native input/change listener on an element inside the React root runs before React's own root listener. If it schedules a state update in a microtask (queueMicrotask), React classifies the update as discrete (window.event is the input event) and flushes it synchronously between the two. That render writes the controlled field's old value back over the keystroke, so React then sees no change and onChange never fires. InspectorPanel did this (status refresh on input/change), which lost the Link label typed right after a Link URL apply in tests/e2e/editor-gantt-creation 'edits pauses and links' on WebKit (about 40 percent of runs under 4 workers). Fix: defer with setTimeout so the update runs after React handled the event. Diagnose by wrapping HTMLInputElement.prototype.value's setter and logging window.event and the stack: a commit under processRootScheduleInMicrotask during an 'input' event is the signature. Also: tests that read editor source once right after a dialog hides (AI apply) race the CodeMirror sync; use expect.poll. And Playwright hover({position}) near a rounded SVG hit rect (rx) can land outside the corner on WebKit and hit the shape beneath; hover well inside.
