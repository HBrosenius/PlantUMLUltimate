---
title: "B6 R2 CLI: review head defaults to the working tree; includes are never read"
author: Henrik
date: 2026-12-04
branch: worktree-agent-ac290d8600f625194
cost: { minutes: 1692, tokens: 9791764 }
id: l-809bb273
scope: repo
status: active
src: agent
---

## Decided
The CLI runs from an esbuild bundle because workspace packages export TypeScript that Node cannot run; bin/plantuml-ultimate.mjs only imports dist/cli.mjs. review --head defaults to the working tree (tracked changes plus untracked, not ignored files) so local runs show current work and CI, where the working tree is the head checkout, behaves the same; --head <ref> compares commits. Refs are validated, resolved with rev-parse --verify --end-of-options to full commit ids, and only the ids reach later git calls. Includes are never read or fetched, because checks look at one file's text only; URL includes are a warning. Class diagrams go to buildReviewGroups as component, because review-core only builds class items under that kind. Kinds without an in-depth review print not reviewed: <kind>, with no line-diff fallback. Manifest (project.pumlproject) findings in review show only for manifests that changed or list a removed or renamed document, so an old broken manifest does not appear in every pull request.

## Tried and ruled out
- Copying the web app's editor diagnostics for Sequence and C4: they live in apps/web with CodeMirror types, so those kinds report syntax as not available until the diagnostics move into a package.
- Team rules: section 3 of the plan defines no format for R2, so they wait for R6.
