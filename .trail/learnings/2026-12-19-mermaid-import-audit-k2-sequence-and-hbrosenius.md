---
title: "Mermaid import (audit K2, sequence and Gantt)"
author: HBrosenius
date: 2026-12-19
branch: k2-mermaid-import
cost: { minutes: 36, tokens: 90254 }
id: l-78b2ec75
scope: repo
status: active
src: agent
touches:
  - apps/web/src/OpenWorkDialog.tsx
---

Decided: hand-written converter in packages/mermaid-import, no mermaid dependency. Its entry file is named mermaid-converter.ts (not index.ts) so the lazy Vite chunk is called mermaid-converter-*.js and cannot pass for another chunk named index-*. Only detect.ts (header detection, subpath @plantuml-studio/mermaid-import/detect) is statically importable, and even that stays out of the main chunk: App keeps just a paste listener with a cheap regex sniff (MermaidImportHost); detection, the offer and the report are in lazy MermaidImportPanel and MermaidOpenOffer (main chunk grew 0.7 KiB gzip). Mermaid semantics worth knowing: an end date is exclusive (a start, end pair becomes 'starts S' plus 'lasts N days', N counted over working days when weekends are excluded); the '-' activation suffix deactivates the SENDER, '+' activates the target; 'after a b' becomes a start after the dependency that ends last, judged from the dates the chart gives; Gantt sections become '-- Name --' separators (parsed as dividers); Mermaid '->' and '-->' have no arrowhead, PlantUML always draws one, so they are reported once. Every unhandled line goes to dropped with its Mermaid line number; UI text must never call the conversion lossless. Gotcha: the Open dialog textarea's accessible name includes its value once filled, so e2e must use locator('textarea'), not getByLabel with exact, after filling it. Ruled out: converting Mermaid automatically on open or paste (it is always an offer); putting create/destroy lifecycles into PlantUML (create is reported and shown as an ordinary participant).
