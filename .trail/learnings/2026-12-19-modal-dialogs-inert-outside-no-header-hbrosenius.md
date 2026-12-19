---
title: "Modal dialogs: inert outside, no header/footer landmarks, dialog role on a wrapper (audit A10, A12)"
author: HBrosenius
date: 2026-12-19
branch: a11y-a10-a12
cost: { minutes: 30, tokens: 46516 }
id: l-08075abb
scope: repo
status: active
src: agent
touches:
  - apps/web/src/OpenWorkDialog.tsx
  - apps/web/src/PasteLinkOffer.tsx
  - apps/web/src/app/DiagramDialogs.tsx
  - apps/web/src/render/diagram-link-decode.test.ts
  - apps/web/src/render/diagram-link-decode.ts
  - apps/web/src/render/diagram-link-hint.ts
  - apps/web/src/styles.css
  - apps/web/src/styles/25-paste-link-offer.css
  - apps/web/vite.config.test.ts
  - apps/web/vite.config.ts
---

Dialogs render inside the .app element, so making the app root inert would inert the dialog too. use-dialog-focus calls modal-inert.makeOutsideInert, which inerts the other children of each ancestor up to body (counted per element, so nested dialogs and out-of-order closes restore correctly) and releases it before focus returns to the opener. A header or footer inside a dialog is a banner or contentinfo landmark in Chromium, Firefox and WebKit alike, even inside a section with role=dialog, so the hook sets role=presentation on them (and on ones added later) rather than editing ~25 dialogs. A form cannot carry role=dialog: Settings and Document settings put role, aria-modal and the label on the .modal-backdrop wrapper and keep the form inside. Hit areas: the split divider keeps its 5 px grid track and grows through margin-inline -10px, padding-inline 10px and background-clip content-box (the hover and focus rules re-set the clip, since their background shorthand resets it); the Activity move handle is a 24 px transparent aria-hidden rect plus a separate 12 px glyph rect. Checkbox targets are the label, not the 16 px input. WebKit lets focus rest on body when Tab leaves an inert page, so a Tab test must allow body.
