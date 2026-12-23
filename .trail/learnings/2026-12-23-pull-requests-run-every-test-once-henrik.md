---
title: Pull requests run every test once; main repeats only the quick checks and runs everything at night
author: Henrik
date: 2026-12-23
branch: nightly-full-tests
id: l-cc2e2c1e
scope: repo
status: active
replaces: l-b5068262
src: agent
touches:
  - ".github/workflows/ci.yml"
  - README.md
  - docs/release-and-recovery.md
---

## Decided
Browser tests start together with the unit tests on a pull request, with WebKit in 8 parts, Firefox in 6 and Chromium in 4, and one combined check is required. After a merge, main runs only the unit tests and code checks and publishes the app. Everything, with coverage, runs once a night and on request. GitHub runs at most 20 jobs at once here, and pull requests must be up to date, so testing main again only made the next pull request wait.

## Tried and ruled out
Repeating all tests on main after each merge: parts of the next pull request waited up to 11 minutes for a machine. Running only Chromium on pull requests: Firefox and WebKit have found real faults before a merge.

## Watch out
This is safe only while branch protection requires pull requests to be up to date. The combined check must always run on pull requests and accept only "success": GitHub counts a skipped required check as passed. The event is part of the concurrency group, or a merge would cancel the nightly run.

In the code: .github/workflows/ci.yml (on.schedule, concurrency, jobs browser, browsers, coverage-browser).
