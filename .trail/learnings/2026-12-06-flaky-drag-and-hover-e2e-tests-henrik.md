---
title: "Flaky drag and hover e2e tests: the diagram is still moving, not the old SVG"
author: Henrik
date: 2026-12-06
branch: fix/e2e-flakes
cost: { minutes: 120, tokens: 22834 }
id: l-71bb591d
scope: repo
status: active
src: agent
touches:
  - tests/e2e/editor-helpers.ts
  - apps/web/src/useDiagramNavigation.ts
  - tests/e2e/editor-wbs.spec.ts
  - tests/e2e/gantt-conflict-fixes.spec.ts
  - tests/e2e/touchpad-navigation.spec.ts
---

The WBS drag tests, the Firefox Gantt slack hover and the WebKit touchpad test did not fail because of a retained old SVG (the 2026-12-03 learning). They measured geometry while the diagram was still being fitted: the first automatic fit (useDiagramNavigation) and the zoom transition after the options panel opens land some frames after setSource returns, so a boundingBox() or hover taken then points at where things were (100 percent zoom, 77x32 hit box, instead of 200 percent, 155x64). Reproduce it with Emulation.setCPUThrottlingRate rate 6 on chromium (a temporary spec copy with a CDP session in beforeEach): the WBS drags failed 9 and 11 of 20 before the fix. Plain repeat-each with 4 workers on a fast machine never failed. Wait with waitForInitialFit (viewport data-initial-fit=done, set when the fit zoom has rendered) after setSource, and settleDiagramZoom before hovering after a panel opens; do not click Fit as a substitute, Fit zooms to 684 percent there and pushes targets out of the pane.
