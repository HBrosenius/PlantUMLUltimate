---
title: CLI report gate for the npm package and publish workflow (K6 PR 9)
author: HBrosenius
date: 2026-12-22
branch: k6-pr9-publish-workflow
cost: { minutes: 7, tokens: 9073 }
id: l-f41f6aa6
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
`report` from the installed npm package (no dist/render) exits 2 with REPORT_NEEDS_BUILD_MESSAGE, checked first in run(), before the Git-root check, so it also helps outside a repository. Io.harnessDirectory lets tests simulate presence or absence.

## Tried and ruled out
Putting the gate after the Git check: the tarball smoke project has no Git, and inputs.test.ts ("keeps report Git-only") then depends on whether the CLI was built before the run (validate runs tests before build). inputs.test.ts now passes a fake harness.

## Watch out
The publish workflow is tag-only (cli-v*) and uses NPM_TOKEN for 0.2.0; trusted publishing switch is described in its header and docs/releasing-cli.md.
