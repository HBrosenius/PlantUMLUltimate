---
title: "What-if zoom e2e flake: wheel zoom easing was frame-count based"
author: Henrik
date: 2026-12-07
branch: fix/e2e-touchpad-whatif
cost: { minutes: 27, tokens: 142776 }
id: l-b159a63b
scope: repo
status: active
src: agent
touches:
  - apps/web/src/useDiagramNavigation.ts
  - tests/e2e/touchpad-navigation.spec.ts
---

The WebKit what-if test (touchpad-navigation) failed on 'diagram-wheel-zooming' still set and on the linked zoom poll. Cause: the wheel zoom easing moved 32 percent of the remaining distance per animation frame, so it needed about 17 frames. With 6 WebKit workers on a loaded Windows machine rAF ran at 3-6 fps (measured with a frame counter), so the gesture took several seconds and outlasted the 8 s expect timeout. It is not an initial-fit issue; the scenario dialog never sets data-initial-fit. Fix in the app: ease per elapsed time (0.32 per 16 ms), so a throttled frame rate finishes in the same wall time. Separately, the linked-zoom poll captured the scenario label once as the expected value (expect.poll(...).toBe(await x)); read both labels inside the poll function instead. To diagnose similar flakes, log a requestAnimationFrame counter next to the class and transform before suspecting app logic.
