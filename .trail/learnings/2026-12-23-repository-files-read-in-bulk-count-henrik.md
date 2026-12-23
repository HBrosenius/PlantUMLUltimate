---
title: Repository files read in bulk count only when their Git blob ID matches
author: Henrik
date: 2026-12-23
branch: w1-pr
id: l-e1652950
scope: repo
status: active
src: agent
touches:
  - apps/web/src/features/github/github-workspace.ts
  - docs/repository-workspace-plan.md
---

## Decided
Text read in bulk from GitHub or GitLab is kept only when its Git blob ID, worked out in the browser, is the one in the file list. Otherwise the file is read again on its own or reported. A cut-off text could otherwise be proposed as somebody's change and delete the rest of the file.

A commit with several files writes nothing when one file or the branch has moved, and it needs the default branch to be readable: guessing it could allow a commit straight to it.

A failed batch from GitLab is split in half, because its file list has no sizes to plan by.

## Tried and ruled out
Downloading the repository as an archive: GitHub redirects to an address the browser may not read.

GitLab's `Retry-After` and `RateLimit-*` headers: gitlab.com does not expose them to browsers, so the wait is 15 seconds, then 30, then the call stops.

## Watch out
A network error during a commit does not say whether the commit was made. Read the branch before trying again.

GitLab's behaviour for a commit with several files is assumed, not tried with a real token.

In the code: `apps/web/src/features/git/git-workspace*.ts`, `gitlab-workspace.ts`, `apps/web/src/features/github/github-workspace.ts`; limits and open checks in `docs/repository-workspace-plan.md`, sections 10 and 11.
