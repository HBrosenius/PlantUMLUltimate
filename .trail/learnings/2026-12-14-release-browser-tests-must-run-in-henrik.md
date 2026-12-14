---
title: Release browser tests must run in the same Playwright container as CI
author: Henrik
date: 2026-12-14
branch: release-browser-container
cost: { minutes: 5, tokens: 28293 }
id: l-208192be
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/release.yml"
  - CHANGELOG.md
  - apps/collaboration-worker/package.json
  - apps/integration-worker/package.json
  - apps/web/package.json
  - package-lock.json
  - package.json
  - packages/diagram-activity/package.json
  - packages/diagram-c4/package.json
  - packages/diagram-class/package.json
---

## Decided
The release workflow's browser matrix uses the same Playwright container image (and HOME=/root) as the CI browser matrix, instead of installing browsers on the plain ubuntu runner.

## Tried and ruled out
Re-running the failed release run: a tag's workflow run always uses the workflow file as it was at the tagged commit, so a fix on main needs the tag moved (or a new version) to take effect.

## Watch out
- The host runner's fonts lay out the phone header and mobile inspector differently: v1.2.0's first release run failed phone-tabs-header (header 127 px > 100), the Mindmap bottom-sheet test and WebKit initial-fit, while the same commit passed CI and local runs.
- When the CI container image is bumped, bump the release one too, or the two drift apart again.

In the code: .github/workflows/release.yml job `browser` and .github/workflows/ci.yml job `browser`, image mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e…; CI moved into the container in October (commits 1b156e7, 170fda8, 3601cf4) without touching release.yml.
