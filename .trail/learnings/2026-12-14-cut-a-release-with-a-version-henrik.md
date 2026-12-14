---
title: "Cut a release with a version-bump pull request first, then tag the merged commit"
author: Henrik
date: 2026-12-14
branch: release-1.2.0
cost: { minutes: 3, tokens: 20209 }
id: l-cd97b88b
scope: repo
status: active
src: agent
touches:
  - CHANGELOG.md
  - apps/collaboration-worker/package.json
  - apps/integration-worker/package.json
  - apps/web/package.json
  - package-lock.json
  - package.json
  - packages/diagram-activity/package.json
  - packages/diagram-c4/package.json
  - packages/diagram-class/package.json
  - packages/diagram-gantt/package.json
---

## Decided
A release is two steps: a "Release X.Y.Z" pull request that bumps every workspace package from the old version to the new one, refreshes the lockfile and dates the changelog's Unreleased section; then, once that is merged, an annotated tag vX.Y.Z on main. The tag push starts the release workflow.

## Watch out
- The release workflow fails if package.json's version does not equal the tag name, so never tag main before the bump is merged.
- main only merges branches that are up to date with it: merge open pull requests one at a time (update branch, wait for CI, merge), and expect each merge to make the next one stale again.
- v1.1.0 was released in the changelog and package versions but never tagged.

In the code: .github/workflows/release.yml ("Verify release version" step); bump with sed on the package.json files at the old version (one package stays at 0.1.0), then `npm install --package-lock-only --ignore-scripts`; previous example: "Release 1.1.0 (#253)".
