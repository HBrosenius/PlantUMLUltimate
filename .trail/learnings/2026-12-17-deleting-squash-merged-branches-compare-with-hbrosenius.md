---
title: "Deleting squash-merged branches: compare with the PR's merged head, and pass branch lists as arrays in zsh"
author: HBrosenius
date: 2026-12-17
branch: learning-delete-squashed-branches
cost: { minutes: 12, tokens: 151344 }
id: l-2b0a8f7c
scope: repo
status: active
src: agent
---

## Decided
- PRs here are squash-merged, so `git branch -d` and `git branch --merged` never treat their branches as merged. A branch is safe to delete when the remote branch is still at the commit the PR merged (`gh pr list --state merged --head <branch> --json headRefOid`) and the local branch is that commit or an ancestor of it (`git merge-base --is-ancestor`). Then delete with `git branch -D` and `git push origin :<branch>`.
- Local copies are often older than the remote: GitHub's "update branch" merges main into the PR branch on the server. An older local copy is fine to drop if it is an ancestor of the remote one; one with its own commits is not.

## Tried and ruled out
- Building the list as a plain string (`B="a b c"`) and using `$B` or `$(for b in $B; do echo ":$b"; done)`: zsh does not word-split `$B`, so the loop ran once. Only the first name got the `:` delete prefix, and the rest went to `git push` as ordinary pushes of the local branches. The older local copies were rejected as non-fast-forward, so nothing was overwritten, but that was luck. Use an array: `B=(a b c)`, `"${B[@]}"`, and build the `:<branch>` refspecs in an array too.

## Watch out
- Check that the remote head equals the PR's merged head before deleting. If someone pushed after the merge, those commits exist only on that branch.

In the code: no code; this is about the git and gh commands used after a batch of PRs merges.
