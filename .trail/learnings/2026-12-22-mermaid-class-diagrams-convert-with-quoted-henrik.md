---
title: "Mermaid class diagrams convert with quoted names, field markers and lollipops on the right"
author: Henrik
date: 2026-12-22
branch: mermaid-class-import
id: l-175da60a
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/MermaidImportPanel.tsx
  - apps/web/src/mermaid-events.ts
  - apps/web/src/mermaid-import.ts
  - docs/improvement-audit-2026-12-19.md
  - package-lock.json
  - packages/mermaid-import/package.json
  - packages/mermaid-import/src/detect.ts
  - packages/mermaid-import/src/mermaid-converter.ts
  - packages/mermaid-import/src/types.ts
---

## Decided
Every class is declared, even one only named in a relationship, because "A --> B" alone is detected as a Sequence diagram. Names with dots, dashes or spaces get an alias with the original shown as the label: PlantUML reads a dot as a package. Relationship ends that start like another statement (Node, File, HeaderRow) are quoted. Members that start like one (start, split(x), file) or like a separator (__slots__) get a {field} or {method} marker. Lollipops are always written with the class first. Declarations come first, then relationships and notes, so a class mentioned early can still land in its namespace.

In the code: `packages/mermaid-import/src/class.ts`, word list in `class-members.ts`.

## Tried and ruled out
Leaving Node --> Leaf unquoted: PlantUML draws it, but the app's Class parser reads "node" as a declaration. Quoting a lollipop's name: PlantUML shows the quotes, so an odd name is simplified and reported instead. The <U+005F> escape for __slots__ also renders, but is unreadable in the source.

## Watch out
Checked by rendering in the app's own engine, not from PlantUML's documentation. Mermaid styles, links and right-to-left or bottom-to-top directions are reported, not converted.
