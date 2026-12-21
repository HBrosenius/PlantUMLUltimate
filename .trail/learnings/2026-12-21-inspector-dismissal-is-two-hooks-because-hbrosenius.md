---
title: Inspector dismissal is two hooks because useSidePanelState needs prepareUtilityPanel
author: HBrosenius
date: 2026-12-21
branch: c2-step5-inspector-dismissal
cost: { minutes: 27, tokens: 130456 }
id: l-f2e2ad4d
scope: repo
status: active
src: agent
touches:
  - docs/k6-cli-mcp-plan.md
  - packages/cli/README.md
  - packages/cli/src/args.ts
  - packages/cli/src/check.ts
  - packages/cli/src/cli.ts
  - packages/cli/src/inputs.test.ts
  - packages/cli/src/inputs.ts
  - packages/cli/src/run.ts
  - packages/cli/src/source.ts
  - scripts/smoke-cli-tarball.mjs
---

## Decided
use-inspector-dismissal.ts exports two hooks. useInspectorDismissal (dismissPropertyInspectors, prepareUtilityPanel, openTasksView) runs before useSidePanelState; useInspectorOutsideClick (dismissAllInspectors and the document click listener) runs after it.

## Tried and ruled out
One hook: useSidePanelState takes prepareUtilityPanel and returns setProjectInspectorOpen, which dismissAllInspectors needs, so a single call would be circular.

## Watch out
The click listener ignores events stamped before it registered (the click that opened the inspector); keep that check when editing it.
