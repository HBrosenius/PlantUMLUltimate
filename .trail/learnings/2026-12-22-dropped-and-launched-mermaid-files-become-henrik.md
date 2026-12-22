---
title: Dropped and launched Mermaid files become new documents without a file handle
author: Henrik
date: 2026-12-22
branch: mermaid-file-open
id: l-e14d5422
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/public/manifest.webmanifest
  - apps/web/src/MermaidImportHost.offline.test.tsx
  - apps/web/src/MermaidImportHost.test.tsx
  - apps/web/src/MermaidImportHost.tsx
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/NewDocumentDialog.test.tsx
  - apps/web/src/app/DiagramDialogs.tsx
  - apps/web/src/app/lazy-diagram-dialogs.test.tsx
  - apps/web/src/app/lazy-diagram-dialogs.tsx
---

## Decided
- A `.mmd` or `.mermaid` file dropped on the window or launched by the operating system is converted into a new document that keeps no handle to it, because saving would otherwise overwrite the Mermaid file with PlantUML.
- The drop is caught on the window in the capture phase, because CodeMirror otherwise inserts the file's text into the source.
- Refused files show their message in the Mermaid panel, because the status bar hides messages while the document has problems.
- `OpenFromGitDialog` now loads on demand, because the main chunk was 8 bytes over its 386 KiB gzip budget with the other pending changes.

## Ruled out
- Converting several dropped files at once: it opens a pile of tabs without asking, so the drop asks for one file. Files launched together are all opened, as with `.puml`.

## Watch out
- Reports and failures wait in `pendingMermaidReports`, because a launch can finish before the panel is mounted.
- Any open modal keeps its own drops, except the start screen (`.new-document-dialog`).

In the code: MermaidImportHost.tsx, MermaidImportPanel.tsx, mermaid-import.ts and mermaid-events.ts in apps/web/src.
