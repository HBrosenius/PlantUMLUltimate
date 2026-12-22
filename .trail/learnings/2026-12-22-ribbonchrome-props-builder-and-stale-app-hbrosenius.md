---
title: RibbonChrome props builder and stale App skeleton
author: HBrosenius
date: 2026-12-22
branch: c2-stepH3-ribbon-chrome-props
cost: { minutes: 30, tokens: 706260 }
id: l-e57410e5
scope: repo
status: active
src: agent
touches:
  - apps/web/src/App.tsx
  - apps/web/src/app/diagram-dialogs-props.test.ts
  - apps/web/src/app/diagram-dialogs-props.ts
  - docs/c2-app-split-plan.md
  - scripts/check-file-size.mjs
  - README.md
  - docs/adding-a-diagram-kind.md
  - docs/c1-diagram-kind-registry-plan.md
  - package.json
  - scripts/check-kind-switches.mjs
---

## Decided
RibbonChrome props are built by a pure builder (app/ribbon-chrome-props.ts) from whole hook results; RibbonChrome is not memoised, so identity only matters for its inner memoised menus, which keep their own useStableHandlers.

## Watch out
trail skeleton on App.tsx can be stale (indexed an older file at L2784); measure App with a line scan instead.
