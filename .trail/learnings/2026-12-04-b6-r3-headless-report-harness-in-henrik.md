---
title: "B6 R3 headless report: harness in apps/web, Playwright-only e2e"
author: Henrik
date: 2026-12-04
branch: b6-r3-report
cost: { minutes: 28, tokens: 16020 }
id: l-9d379d67
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/diagram-review.yml"
  - apps/web/headless.html
  - apps/web/src/headless/entry.ts
  - apps/web/src/headless/report-sanitizer.test.ts
  - apps/web/src/headless/session.ts
  - apps/web/tsconfig.json
  - apps/web/vite.config.ts
  - apps/web/vite.headless.config.ts
  - docs/diagram-review-ci-plan.md
  - packages/cli/src/render/browser.ts
---

The report renders through apps/web/src/headless (the useRenderer protocol without React), built by vite.headless.config.ts into packages/cli/dist/render, because the render modules use import.meta.glob/?url which esbuild cannot bundle. The page origin must be https (crypto.randomUUID needs a secure context); it is answered by a Playwright route on plantuml-report.invalid. The app sanitiser needs a DOM, so it runs in the harness page and the builder takes an injected async sanitize; its real-sanitiser test lives in apps/web (jsdom), not packages/cli (no DOM lib). Chromium tests are a Playwright spec (tests/e2e/cli-report.spec.ts) because only the browser CI jobs have browsers. Engine SVG repeats ids inside one picture; ids are prefixed per picture to avoid cross-picture collisions. Switching a Gantt tab to sequence source in place errors in the app (); use the chooser to make a tab of the right kind in parity tests. Do not use heredocs or node -e one-liners in this sandbox; write scripts with the Write tool.
