---
title: "The loading outline lives in two copies that must match, and testing it means holding the main script back"
author: HBrosenius
date: 2026-12-01
branch: main
cost: { minutes: 9, tokens: 99131 }
id: l-91ca2a22
scope: repo
status: active
src: agent
touches:
  - apps/web/index.html
  - apps/web/src/App.tsx
  - apps/web/src/AppShellSkeleton.test.tsx
  - apps/web/src/AppShellSkeleton.tsx
  - apps/web/src/styles/01-shell-and-collaboration.css
  - tests/e2e/preview/production-smoke.spec.ts
---

## Decided
The first-paint outline is static HTML inside the root element, styled inline, and React's restoring state renders the same outline from a component, so the screen doesn't jump between "loading" and "restoring". A unit test keeps the two copies identical.

## Tried and ruled out
Waiting for the page's normal "load" in the smoke test while the main script is held back: it never fires, because module scripts block it, and the test times out.

## Watch out
Prettier reflows the HTML copy over several lines, so the comparison strips whitespace between tags. Change markup or class names in both copies, and give every new class an inline style rule (the second test checks that).

In the code: apps/web/index.html (#root markup + inline <style>), apps/web/src/AppShellSkeleton.tsx, AppShellSkeleton.test.tsx; tests/e2e/preview/production-smoke.spec.ts holds /assets/index-*.js with page.route and uses page.goto("/", { waitUntil: "commit" }).
