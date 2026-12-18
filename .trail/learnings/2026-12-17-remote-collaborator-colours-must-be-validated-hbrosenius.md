---
title: Remote collaborator colours must be validated before reaching CSS
author: HBrosenius
date: 2026-12-17
branch: fix-remote-colour-validation
cost: { minutes: 30, tokens: 151083 }
id: l-301f6f00
scope: repo
status: active
src: agent
touches:
  - apps/web/index.html
  - apps/web/public/guide/index.html
  - apps/web/public/manifest.webmanifest
  - apps/web/src/App.tsx
  - apps/web/src/HelpDialog.tsx
  - apps/web/src/StorageStatus.tsx
  - apps/web/src/features/git/OpenFromLinkDialog.test.tsx
  - apps/web/src/features/git/open-link-startup.ts
  - apps/web/src/render/preview-status.test.ts
  - apps/web/src/render/preview-status.ts
---

DOMPurify does not validate CSS inside style attributes, so a peer colour like red;background:url(javascript:...) survives sanitising. Colours are validated with safeCssColor (apps/web/src/safe-css-color.ts, strict hex or numeric rgb/hsl) at ingestion: the collaboration worker (participantFrom, #rrggbb), CollaborationSession.safeParticipant, workspace backup import, and loadDocumentVersions (stored version authors). CodeEditor, VersionHistoryDialog and CollaborationDialog re-validate at the sink. The Gantt remote-edit marker in DiagramPreview.tsx reads remoteEditFlash.color from validated participants, so it needs no own check. Any new place a peer colour enters must go through safeCssColor/colorOrFallback.
