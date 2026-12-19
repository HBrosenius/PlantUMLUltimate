---
title: "Service worker shell: the entry chunk is app-<hash>.js, not index-"
author: HBrosenius
date: 2026-12-19
branch: load-quick-fixes
cost: { minutes: 43, tokens: 136037 }
id: l-d6ee959b
scope: repo
status: active
src: agent
touches:
  - packages/cli/src/report/output.test.ts
  - packages/cli/src/review-limit.test.ts
  - docs/improvement-audit-2026-11-30.md
  - apps/web/src/render/renderer-frame.test.ts
  - apps/web/src/render/renderer-frame.ts
  - benchmarks/renderer-memory.mjs
  - package.json
  - tests/e2e/editor-gantt-navigation.spec.ts
  - apps/web/src/App.tsx
  - apps/web/src/app/AppOverlays.tsx
---

Vite names lazy chunks index-<hash>.js too, so a SHELL_ASSET pattern on index matched seven lazy chunks and precached ~0.2 MB gzip the comment said it skipped. Fixed by naming the entry chunk distinctly (rollupOptions.output.entryFileNames = assets/app-[hash].js) and matching app- in SHELL_ASSET; the entry CSS keeps index-<hash>.css (no lazy chunk has its own CSS). Precache went from 12 hashed assets to 5. Anything that must find the entry should read it from dist/index.html (as scripts/check-bundle-size.mjs does) or use app-. Also: the engine-boot notice already existed (PreviewRenderNotice + renderer-download); its byte counter was inside role=status and re-announced several times a second, so the progress line is now aria-hidden. Graphviz is warmed from useRenderer (prewarm, graphviz kind) in parallel with the engine; loadRendererAssets shares promises by URL so nothing downloads twice.
