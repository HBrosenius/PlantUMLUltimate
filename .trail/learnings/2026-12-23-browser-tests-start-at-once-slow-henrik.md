---
title: "Browser tests start at once, slow browsers get more parts, and one combined check guards main"
author: Henrik
date: 2026-12-23
branch: faster-ci
id: l-b5068262
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/ci.yml"
  - README.md
  - docs/release-and-recovery.md
---

## Decided
The browser tests start together with the unit tests instead of after them. WebKit is split in 8 parts, Firefox in 6 and Chromium in 4, because the slowest WebKit part decided how long a pull request waited. Branch protection requires one combined check, so the number of parts can change without changing the merge rule. Coverage runs on main only, because its four jobs held machines for 27 to 42 minutes and are not required.

## Tried and ruled out
Running only Chromium on pull requests: Firefox and WebKit have found real faults before a merge.

## Watch out
The combined check must always run and accept only "success": GitHub counts a skipped required check as passed.

In the code: .github/workflows/ci.yml (jobs browser, browsers, coverage-browser). Required part of a run before this, measured 23 December 2026: 29 minutes.
