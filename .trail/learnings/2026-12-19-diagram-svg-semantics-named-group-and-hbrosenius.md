---
title: "Diagram SVG semantics: named group and one tab stop per element (A1 slice 1)"
author: HBrosenius
date: 2026-12-19
branch: a11y-a1-diagram-semantics
cost: { minutes: 30, tokens: 56751 }
id: l-60a7a659
scope: repo
status: active
src: agent
touches:
  - apps/web/src/ClassDiagramPreview.tsx
---

Decided: the rendered root svg is role=group with an aria-label built from counts the preview already holds (diagramSummaryName/useDiagramSvgName in render/diagram-svg-name.ts), set in a passive useEffect with no deps. Why passive: Class, Mindmap, Wbs and Sequence replace host.innerHTML inside their own layout effects, so a layout effect declared earlier in the component would run first and lose the attributes; passive effects run after every layout effect, wherever the hook call sits. One tab stop per element: the Class and Component entity and package g no longer carry tabindex/role/name (the text hit rect carries aria-pressed and selection, and the multi-select e2e now focuses it); a relationship drawn as several paths (line plus arrowhead) is one stop, the extra hit paths are aria-hidden; an activity object with several texts (an if's condition and its yes label) is one stop; a sequence participant's foot box is aria-hidden so only the head box is a stop. The Class and Component 'Connect from X' circle was a tab stop whose Enter did nothing (keyboardSelect ignores it; the keyboard path is C on the element), so it is now aria-hidden. Ruled out: tab stops counted by rect alone (packages and notes would lose theirs). Watch out: relationship names now contain both endpoint names, so e2e locators like aria-label*=One can match a hidden relationship path before the element; exclude relationship-hit. Gantt day cells (the 50 highlight stops) are untouched here, they belong to the A3 keyboard work.
