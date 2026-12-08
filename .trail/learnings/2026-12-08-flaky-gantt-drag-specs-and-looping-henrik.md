---
title: "Flaky Gantt drag specs and looping WebKit tests: wait for the first fit, one test per kind"
author: Henrik
date: 2026-12-08
branch: stabilise-flaky-e2e-1208
cost: { minutes: 240, tokens: 1176369 }
id: l-03d486f2
scope: repo
status: active
src: agent
touches:
  - tests/e2e/editor-helpers.ts
  - tests/e2e/help-search.spec.ts
  - tests/e2e/command-coverage.spec.ts
  - tests/e2e/coverage.ts
---

## Decided
The Gantt drag specs (editor-gantt-creation, -source-drag, -milestones) call setSourceAndFit (setSource plus waitForInitialFit) because the first automatic fit of the default template can land after the new source has rendered, so bars move and rescale under a pointer aimed at old geometry. help-search and command-coverage looped over six to nine diagram kinds in one test and timed out (75 s on WebKit); they are now one test per kind. PW_CPU_THROTTLE=<rate> (tests/e2e/coverage.ts) slows Chromium via CDP for local repro.

## Tried and ruled out
Could not reproduce the instrumented Gantt first-attempt failures locally: 60 of 60 and 30 of 30 runs passed on Chromium with E2E_COVERAGE=1, even with CPU throttle 3 and CI timeouts; throttle 6 plus instrumentation just times every test out at 30 s. The Gantt fix is therefore the same cause as the WBS one (2026-12-06 learning) by inference, not by reproduction. Do not raise timeouts or retries for these.

## Watch out
Another agent's e2e run on the same machine uses port 5199 and loads the CPU: pick your own PW_PORT, and start the instrumented dev server yourself (E2E_COVERAGE=1 npm --workspace @plantuml-studio/web run dev -- --port N --strictPort), because Playwright's 30 s webServer timeout is too short for it when the machine is busy. New diagram kinds added to a looping test grow it past the timeout; make it a per-kind test.
