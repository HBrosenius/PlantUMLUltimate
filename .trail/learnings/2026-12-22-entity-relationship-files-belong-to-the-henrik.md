---
title: "Entity-relationship files belong to the Class editor, and class keywords can also be class names"
author: Henrik
date: 2026-12-22
branch: class-keywords-pr
id: l-5d185c05
scope: repo
status: active
src: agent
touches:
  - CHANGELOG.md
  - README.md
  - apps/web/src/ClassDiagramPreview.tsx
  - apps/web/src/ClassEditors.test.tsx
  - apps/web/src/ClassEditors.tsx
  - apps/web/src/__snapshots__/kind-analysis-golden.test.tsx.snap
  - apps/web/src/__snapshots__/official-plantuml-audit.test.ts.snap
  - apps/web/src/block-repair-safety.ts
  - apps/web/src/class-language.ts
  - apps/web/src/diagram-brace-issues.ts
---

## Decided
Entity-relationship sources (an `entity` with a body, or crow's-foot arrows) are Class documents, because the engine draws them with the class engine. They stay generic only when the source also has declarations of another family. A document already stored as generic keeps that kind.

Editing changes only the parts of a line that changed. Crow's-foot ends count as "association", and only choosing another relationship type replaces them.

`*` before a field is a "mandatory" flag, not part of its name. A field with parentheses in its type is written with `{field}`, since PlantUML otherwise draws it as a method.

## Tried and ruled out
Reading every line that starts with a keyword as a declaration: `record --> A`, `Exception <|-- MyError` and `entity "1" --> "2" A` are relationships of classes with those names. The older keywords (`interface`, `node`) had the same fault.

Letting a bare `struct Foo` line decide the kind on its own: the words also start prose in notes and Sequence text, so without a body it only counts when nothing says Sequence.

## Watch out
Several other lists name the declaration keywords (highlighting, formatting, brace, quote and statement checks). A new keyword must be added to those too.

The relationship pattern backtracks on long runs of spaces, so test for an arrow first.

`entity "1" --> "2" "Two words"` is an error in PlantUML itself, so don't look for the fault in our output.

In the code: `packages/diagram-class/src/keywords.ts`, `matchClassDeclaration` in `parser.ts`, `headerEdits` and `restyleArrow` in `operations.ts`, `hasErSignal` in `packages/review-core/src/diagram-kind.ts`.
