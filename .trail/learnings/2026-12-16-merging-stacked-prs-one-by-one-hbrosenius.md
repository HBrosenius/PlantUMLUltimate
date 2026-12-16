---
title: "Merging stacked PRs one by one: retarget to main before pushing the rebase, and expect resolved conflicts to come back"
author: HBrosenius
date: 2026-12-16
branch: learning-serial-merges
cost: { minutes: 51, tokens: 386709 }
id: l-cdc9ed49
scope: repo
status: active
src: agent
touches:
  - docs/security-audit-2026-12-15.md
  - apps/web/src/App.tsx
  - apps/web/src/render/stage-recolor.sanitize.test.ts
  - apps/web/src/render/stage-recolor.test.ts
  - apps/web/src/render/stage-recolor.ts
  - packages/cli/src/format.test.ts
  - packages/cli/src/format.ts
  - packages/cli/src/report/build.test.ts
  - packages/cli/src/report/build.ts
  - packages/review-core/src/display-text.test.ts
---

## Decided
- `main` needs an up-to-date branch with passing checks, so a batch of PRs merges one at a time: update from main, wait for CI, squash-merge, next. After each merge, wait for GitHub to finish computing the next PR's merge state (it reads UNKNOWN for a while) before deciding whether it needs an update, and update again if main moved while checks ran.
- For a PR stacked on another branch: after the base squash-merges, rebase only its own commits onto main (`git rebase --onto origin/main <old base head> <branch>`), retarget the PR to main FIRST, then force-push.

## Tried and ruled out
- Pushing the rebased stacked branch and retargeting afterwards: the push's checks ran against the old base, so CodeQL (default setup runs only for PRs into main) never ran and the merge was blocked by the base branch policy. A new commit SHA after retargeting (amend with a new date and push) re-runs everything.

## Watch out
- A conflict resolved on one PR's branch by merging another PR's branch into it comes back once that other PR is squash-merged: git no longer sees a shared commit. Resolve it again the same way.
- PRs green on their own can fail together. The per-IP `/oauth/start` limit (10 a minute) broke a test file that ran more OAuth flows from one address; tests that call `/oauth/start` must send their own `CF-Connecting-IP` for each start.

In the code: `apps/integration-worker/wrangler.jsonc` (OAUTH_START_LIMITER), `apps/integration-worker/test/session-lifecycle.test.ts` (`connect`), `apps/integration-worker/test/integration-worker.test.ts` (same pattern).
