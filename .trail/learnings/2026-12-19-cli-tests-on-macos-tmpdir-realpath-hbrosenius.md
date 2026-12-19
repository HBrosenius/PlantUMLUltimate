---
title: "CLI tests on macOS: tmpdir realpath and review-limit timeout"
author: HBrosenius
date: 2026-12-19
branch: fix-cli-tests-macos
cost: { minutes: 358, tokens: 1877449 }
id: l-b83097da
scope: repo
status: active
src: agent
touches:
  - packages/cli/src/report/output.test.ts
  - packages/cli/src/review-limit.test.ts
---

On macOS os.tmpdir() is /var/... but resolveOutputPath realpaths to /private/var/...; production realpaths on purpose (symlink escape check), so tests build temp dirs with realpathSync(tmpdir()). review-limit.test.ts reviewed 200 real files (~3s alone, over 5s under load); it now mocks MAX_REVIEWED_FILES to 8 and pins the real value 200 in a separate test.
