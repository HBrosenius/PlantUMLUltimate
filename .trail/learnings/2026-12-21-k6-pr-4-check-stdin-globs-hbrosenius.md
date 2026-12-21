---
title: "K6 PR 4: check stdin, globs and no-repo mode decisions"
author: HBrosenius
date: 2026-12-21
branch: k6-pr4-check-inputs
cost: { minutes: 376, tokens: 1645208 }
id: l-8d2a0728
scope: repo
status: active
src: agent
touches:
  - apps/web/src/AddSequenceStructureDialog.test.tsx
  - apps/web/src/AddSequenceStructureDialog.tsx
  - apps/web/src/DeliveryScenarioDialog.test.tsx
  - apps/web/src/VersionHistoryDialog.interactions.test.tsx
  - apps/web/src/app/DiagramInspectors.test.tsx
  - apps/web/src/app/GanttSideInspectors.test.tsx
  - apps/web/src/app/NavigationChrome.test.tsx
  - apps/web/src/app/build-source-editor.test.tsx
  - apps/web/src/app/lazy-diagram-dialogs.test.tsx
  - apps/web/src/app/use-outline-mode-effects.test.tsx
---

## Decided
- stdin is explicit (`check -`, `--stdin-name`, default `<stdin>`); piped stdin is not auto-detected, because a CI step with an inherited empty stdin must not change meaning. A terminal on stdin is exit 2.
- Globs use `fs.promises.glob` with `.git` and `node_modules` excluded. A glob arg that is an existing file is a plain path. Glob matches are not "explicit": ignore rules and Git listing apply; zero matches is exit 2.
- Outside Git, `check` needs at least one input; names are cwd-relative (realpath'd cwd, macOS /private) or absolute when outside cwd.
## Tried and ruled out
- Could not measure Node 22.0 to 22.16 offline; only 22.23.2 was measured (no ExperimentalWarning). engines stays >=22 with a clear error if glob is missing.
## Watch out
- A symlink argument is resolved by realpath before reading, so the "symbolic link" skip never triggers for named paths (same as in repo mode).
