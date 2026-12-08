---
title: "Review modules must not have top-level Set or Map constants, or they leave the lazy chunk"
author: Henrik
date: 2026-12-06
branch: main
cost: { minutes: 25, tokens: 283616 }
id: l-4358e130
scope: repo
status: active
src: agent
---

## Decided
Keep review-core review modules free of module-level `new Set(...)` / `new Map(...)` constants, because the bundler treats them as side effects and moves the whole module into the app's main chunk. Use plain arrays or strings with `.includes`, or build the set inside the function.
When a PR has auto-merge on, every check passes, but GitHub still reports it as BLOCKED, look for unresolved review threads first. main requires conversation resolution, and the CodeQL bot (github-advanced-security) posts its findings as review threads. One unresolved thread holds the merge even when the rollup is SUCCESS.

## Tried and ruled out
Raising the bundle budget: ruled out, because the size came from a misplaced module, not real growth. Fixing the constants took the main chunk from 388.1 KiB gzip back to 381.3 KiB (budget 385 KiB).

## Watch out
A top-level `new Set(...)` in class-review.ts hoisted it out of the lazy semantic-review chunk, which added about 6.8 KiB gzip and failed `check:bundle-size`. state-review and tree-review stayed lazy because they have no such constants.

In the code: packages/review-core/src/class-review.ts (FATAL_CODES, ARROW_CHARACTERS became arrays and strings in PR #244), scripts/check-bundle-size.mjs, `npm run check:bundle-size` in validate.
- The thread doesn't resolve itself when the code is fixed. Fix the code, push, then resolve the thread.
- A PR built on another PR's branch carries that PR's threads too. Resolve them there as well.

In the code: branch protection on main has required_conversation_resolution enabled. To find open threads, query the GraphQL field pullRequest.reviewThreads with isResolved; to resolve one, use the resolveReviewThread mutation.
