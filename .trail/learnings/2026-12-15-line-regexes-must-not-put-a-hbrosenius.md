---
title: "Line regexes must not put a lazy capture before trailing-space matching, and GitLab review tokens are readable by every branch pusher"
author: HBrosenius
date: 2026-12-15
branch: security-audit-2026-12-15
cost: { minutes: 22, tokens: 160306 }
id: l-b5e5f9c3
scope: repo
status: active
src: agent
touches:
  - apps/web/src/render/includes.test.ts
  - apps/web/src/render/includes.ts
  - docs/security-audit-2026-12-15.md
  - packages/cli/README.md
  - templates/gitlab/diagram-review.gitlab-ci.yml
---

## Decided
- Line-matching regexes capture the rest of the line greedily and trim in code, instead of a lazy `(.*?)` followed by `\s*$`. The lazy form backtracks over every run of spaces, so time grows with the square of the line length: 80,000 spaces took 2.2 s on the main thread, and the tab froze again on reload because the workspace is restored.
- The GitLab review template's note token is documented as readable by anyone who can push a branch. The advice is a Reporter role, a short expiry, or no token (review in job log/artifacts only).

## Tried and ruled out
- Relying on "Mask variable" or the fork check to protect the GitLab token: a merge request pipeline takes its CI config from the source branch, so a member can replace the job and read an unprotected variable. Masking only hides it in logs; the fork check runs inside the replaced job. "Protect variable" would hide it from MR pipelines entirely.

## Watch out
- When adding a regex that runs on user lines, time it on a line with ~100k spaces (the Gantt arrow-chain and include tests do this).

In the code:
- apps/web/src/render/includes.ts INCLUDE_DIRECTIVE: `/^(\s*)!\s*(include(?:_once|_many|url|sub|def)?)\b(.*)$/i`, target `.trim()`ed at the call.
- apps/web/src/render/includes.test.ts "reads an include line with a long run of spaces in linear time".
- templates/gitlab/diagram-review.gitlab-ci.yml SECURITY section; packages/cli/README.md Token bullet.
- Audit: docs/security-audit-2026-12-15.md (S1, S2).
