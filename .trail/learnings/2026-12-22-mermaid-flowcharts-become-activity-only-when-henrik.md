---
title: "Mermaid flowcharts become Activity only when they nest cleanly, otherwise Component"
author: Henrik
date: 2026-12-22
branch: mermaid-flowchart-import
id: l-5a5d7329
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/OpenWorkDialog.test.tsx
  - apps/web/src/mermaid-events.ts
  - apps/web/src/mermaid-import.test.ts
  - apps/web/src/mermaid-import.ts
  - docs/improvement-audit-2026-12-19.md
  - package-lock.json
  - packages/mermaid-import/package.json
  - packages/mermaid-import/src/detect.test.ts
---

## Decided
- PlantUML Activity is strictly nested, while a flowchart may link any box to any other. A chart becomes Activity only if every box appears once and every link is kept. Any other becomes a Component diagram, and the report says why.
- Text on a plain link, or on the way out of a repeat loop, sends the chart to Component, because the app's Activity editor could not read those labels at the time.

## Tried and ruled out
- Duplicating a step or dropping a link to force Activity: it changes what the chart says.
- Writing `-> [text]` for arrow labels: PlantUML then draws the next step as part of the label. `-> text;` renders, but the app's parser did not read it.

## Watch out
- When the Activity editor reads `-> text;` and `repeat while (a) is (b) not (c)`, the two label rules above can be lifted.
- `left to right direction` is a syntax error in Activity.
- A Component result with only databases or queues is detected as Sequence, so one of them is written as a component.

In the code: packages/mermaid-import/src/flowchart-activity.ts, flowchart-component.ts; flowchart-testing.ts turns Activity text back into a graph for the tests.
