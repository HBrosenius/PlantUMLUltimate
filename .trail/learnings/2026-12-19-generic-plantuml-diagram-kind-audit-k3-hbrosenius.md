---
title: Generic plantuml diagram kind (audit K3)
author: HBrosenius
date: 2026-12-19
branch: k3-generic-plantuml-kind
cost: { minutes: 58, tokens: 155920 }
id: l-11e322f2
scope: repo
status: active
src: agent
touches:
  - packages/review-core/src/diagram-kind.ts
  - packages/review-core/src/diagram-capabilities.ts
  - apps/web/src/import-source.ts
---

Decided: one generic DiagramKind "plantuml" (label PlantUML) for every document no editor owns, instead of falling back to sequence. Row in DIAGRAM_CAPABILITIES with semanticReview, symbolRename, kindDiagnostics, formatSource, aiEdit and personalStarter all off. kindDiagnostics is a new flag: analyzeDiagram returns no diagnostics or quick fixes for it, because the shared statement/brace/quote/keyword checks would guess at syntax they do not know; only engine render errors show. Version history uses the Source (line) view; buildReviewGroups uses lineReviewer (all hunks unclassified). Preview is the lazy PlantUmlPreview (SVG, zoom, fit); AddMenu shows one disabled item; commands, stage dock, inspectors and AI are gated by their own kind checks and a missing case. Detection (detectDiagramKind): any @start<word> other than uml/gantt/wbs/mindmap -> plantuml. In @startuml, after C4, tier A is decisive before state/activity: timing declarations (robust/concise/clock/binary/analog name [as|with]) or @<time> markers, archimate, nwdiag/network blocks, ER entity with brace, crow's-foot relations. Tier B counts only after the ten kinds fail: object/map, storage/frame/card/agent/stack/hexagon, salt, json/yaml blocks (these can be embedded in a state diagram: official state example 35 has a json block, which is why they are tier B). A non-empty @startuml with no sequence evidence is plantuml; an EMPTY one stays undetected (callers default to Sequence/Gantt as before, the mindmap-source test pins this). reclassifyStoredKind moves stored sequence/gantt to plantuml only on decisive evidence (non-uml tag or tier A), never on 'no evidence', so an emptied Sequence diagram keeps its tools. Ruled out: no-evidence reclassification of stored docs; offering the kind in the new-document chooser, project 'new diagram' list or personal starters (needs previews, examples, starters; not cheap); a per-kind AI rule set. Gotcha: .pumlu files and workspace backups now contain diagramKind plantuml, which older app versions reject (validate.ts and workspace-backup.ts kind sets). Gotcha: App.tsx budget went 2784 -> 2783 because preservedSyntaxFor now ends in default: instead of listing sequence and c4.
