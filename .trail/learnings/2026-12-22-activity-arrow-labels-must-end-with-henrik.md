---
title: Activity arrow labels must end with a semicolon or PlantUML swallows the following steps
author: Henrik
date: 2026-12-22
branch: claude/peaceful-blackwell-e2bd14
cost: { minutes: 5, tokens: 114692 }
id: l-0aeac618
scope: repo
status: active
src: agent
touches:
  - packages/cli/src/render/browser.ts
  - packages/diagram-activity/src/parser.ts
  - apps/web/src/block-repair-safety.ts
---

## Decided
- A labelled flow arrow is written `-> label;`. A label ends at the first line whose trimmed text ends in `;`, so it can span lines; newlines are written as a literal \n.
- The older `-> [label]` form stays readable (saved documents contain it) with a warning and a quick fix. Documents are never rewritten on open.

- A plain arrow is `->`. Never write `-->`: PlantUML draws the second `-` and `>` as a label (`--> x;` shows `-> x;`), though it does not swallow later lines.
- A multi-line construct finds its closing line from a table built once, bottom up, not by scanning forward from every opening line.
- The source repair scanners take multi-line arrow label spans from the parser instead of guessing them with their own line rules, so they cannot disagree with it.

## Tried and ruled out
- `-> [label]` without `;`: renders wrong, the next step becomes label text. `-> [label];` renders but shows the brackets.
- A comment after the `;` does not end the label; the comment and the following lines are swallowed.
- Scanning forward from each opening line until the closer: an opener that never closes reads to the end of the file, and the next one repeats it. About 96 KB of such lines took many seconds.
- Separate hand-written open-label checks in each scanner: an unfinished label made them skip everything below it and hide real issues.

## Watch out
- Check label syntax in the real engine, not the documentation. The CLI's headless renderer can be driven from a small script for this.
- In the code: packages/diagram-activity (writer and parser); probe with createRenderer from packages/cli/src/render/browser.ts (bundle with esbuild, run after `npm run build -w plantuml-studio`, inside packages/cli so playwright-core resolves).
- A git worktree here has no node_modules of its own; run `npm ci` first, or workspace packages resolve to the main checkout.
- Test hostile input (thousands of unfinished openers) whenever a parser or scanner looks ahead. Copying the rest of the source once per line is quadratic too.
- Numbering each parsed node by filtering all earlier nodes is quadratic; use a running counter.
- In the code: packages/diagram-activity/src/parser.ts (closers table); apps/web/src/block-repair-safety.ts (arrowLabelSpans).
