---
title: "Launched files close the start screen, and native files are not retried as plain documents"
author: Henrik
date: 2026-12-22
branch: start-screen-launch
id: l-12443751
scope: repo
status: active
src: agent
touches:
  - apps/web/src/App.tsx
  - apps/web/src/MermaidImportHost.test.tsx
  - apps/web/src/MermaidImportHost.tsx
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/app/use-project-state.test.tsx
  - apps/web/src/app/use-project-state.ts
  - apps/web/src/file-service.ts
  - apps/web/src/mermaid-events.ts
  - apps/web/src/projects/use-single-file-project.hook.test.tsx
  - apps/web/src/projects/use-single-file-project.ts
---

## Decided
- A file opened by the operating system closes the start screen once it has opened, because the document was otherwise hidden behind it. The screen stays if it holds typed text, because closing would lose it.
- A native `.pumlu` ends with the project handler. Trying it again as a plain document after a cancel brought up a second password prompt, and opened the file even after the user chose not to leave the project.
- Launched projects open one at a time, because a second password question silently cancels the first.
- Launch failures show in the panel that Mermaid files use, because the status bar is dimmed and inert behind the start screen.

## Ruled out
- A guard for a file that arrives before the start screen: it cannot happen, because the effect that opens the screen runs before the launch consumer is registered, and both wait for `hydrated`.

In the code: close-start-screen.ts, use-document-files.ts, mermaid-events.ts (`reportLaunchFailure`) and app/use-project-state.ts in apps/web/src.
