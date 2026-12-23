// @vitest-environment jsdom
/**
 * Golden record of the per-kind analysis functions (C1 step 8): diagnostics and quick fixes, the editor language
 * extension (language name, token shape and the linter's output through a real editor view), the semantic symbol
 * provider, AI edit ranges, every bulk operation, and the source formatter. The snapshot was recorded from the
 * switch-on-kind code before it moved into the kind registry; it records data only (codes, ranges, names, source
 * text), so the same snapshot proves the registry-supplied analysis behaves identically.
 */
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { forceLinting, forEachDiagnostic } from "@codemirror/lint";
import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/document-format";
import { beforeAll, describe, expect, it } from "vitest";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { parseState } from "@plantuml-studio/diagram-state";
import { applicationGanttAdapter, applicationWbsAdapter } from "./diagram-adapters";
import { parseC4 } from "./c4-source";
import { createSemanticSymbolProvider, type SemanticSymbolOccurrence } from "./semantic-symbol-provider";
import { analyzeDiagram, diagnosticsForDiagram, quickFixesForDiagram } from "./diagram-diagnostics";
import { languageExtensions } from "./diagram-language-extensions";
import { selectedAiRange, symbolAiRange, type AiRangeContext } from "./ai-ranges";
import {
  changeDiagramItems,
  copyDiagramItems,
  deleteC4Items,
  deleteMindmapItems,
  deleteStateItems,
  diagramBulkItems,
  pasteDiagramItems,
  setMindmapItemsBoxless,
  setMindmapItemsSide,
  type BulkDiagramKind,
} from "./diagram-bulk-operations";
import { formatRulesFor, formatSource } from "./source-format";
import type { DiagramKind } from "./model";

beforeAll(async () => {
  await Promise.all(DIAGRAM_KIND_ORDER.map(formatRulesFor));
});

const SOURCES: Record<DiagramKind, string> = {
  gantt: [
    "@startgantt",
    "Project starts 2026-01-05",
    "[Design] lasts 5 days",
    "[Build] lasts 10 days",
    "[Launch] happens at 2026-02-20",
    "[Build] starts at [Design]'s end",
    "-- Phase two --",
    "[Test] lasts 3 days",
    "[Test] starts at [Build]'s end",
    "Separator just at [Test]'s end",
    "@endgantt",
  ].join("\n"),
  sequence: [
    "@startuml",
    "participant Alice",
    "participant Bob",
    "Alice -> Bob: Hello",
    "alt ok",
    "Bob --> Alice: fine",
    "else fail",
    "Bob --> Alice: bad",
    "end",
    "note over Alice: remember",
    "activate Bob",
    "deactivate Bob",
    "@enduml",
  ].join("\n"),
  usecase: [
    "@startuml",
    "actor User",
    "package Shop {",
    '  usecase "Buy" as Buy',
    '  usecase "Pay" as Pay',
    "}",
    "User --> Buy",
    "Buy ..> Pay : <<include>>",
    "note right of Buy : checkout",
    "@enduml",
  ].join("\n"),
  class: [
    "@startuml",
    "package model {",
    "  class Order {",
    "    +id: int",
    "    +total(): int",
    "  }",
    "  class Item",
    "}",
    'Order "1" *-- "many" Item : contains',
    "note right of Order : aggregate",
    "@enduml",
  ].join("\n"),
  component: ["@startuml", "component API", "component DB", "API --> DB : uses", "@enduml"].join("\n"),
  activity: [
    "@startuml",
    "|Customer|",
    "start",
    ":Order;",
    "if (in stock?) then (yes)",
    "  :Ship;",
    "else (no)",
    "  :Notify;",
    "endif",
    "note right: check",
    "stop",
    "@enduml",
  ].join("\n"),
  c4: [
    "@startuml",
    "!include <C4/C4_Container>",
    'Person(user, "User")',
    'System_Boundary(sys, "Shop") {',
    '  Container(web, "Web", "React")',
    '  ContainerDb(db, "DB", "Postgres")',
    "}",
    'Rel(user, web, "Uses")',
    'Rel(web, db, "Reads")',
    "@enduml",
  ].join("\n"),
  state: [
    "@startuml",
    "[*] --> Idle",
    "state Idle",
    "state Working {",
    "  [*] --> Busy",
    "  Busy --> [*]",
    "}",
    "Idle --> Working : start",
    "note right of Idle : waiting",
    "@enduml",
  ].join("\n"),
  wbs: ["@startwbs", "* Project", "** Plan", "*** Scope", "** Build", "@endwbs"].join("\n"),
  kanban: ["@startwbs", "* Board <<kanban>>", "** To do (max 1)", "*** Scope", "*** Build", "** Done", "@endwbs"].join(
    "\n",
  ),
  mindmap: ["@startmindmap", "* Root", "** Left", "*** Leaf", "** Right", "@endmindmap"].join("\n"),
  plantuml: ["@startuml", "Alice -> Bob", "@enduml"].join("\n"),
};
const KINDS = Object.keys(SOURCES) as DiagramKind[];

/** The same fixture with errors: a stray brace, a half-written statement and a missing closing tag. */
function broken(source: string): string {
  const lines = source.split("\n");
  lines.pop();
  lines.splice(2, 0, "}");
  if (lines[3]) lines[3] = lines[3].replace(/\s+\S+$/, " ->");
  lines.push("unknwn statement (((");
  return lines.join("\n");
}
const ERRORS: Record<DiagramKind, string> = Object.fromEntries(
  KINDS_OF(SOURCES).map((kind) => [kind, broken(SOURCES[kind])]),
) as Record<DiagramKind, string>;
function KINDS_OF(sources: Record<DiagramKind, string>) {
  return Object.keys(sources) as DiagramKind[];
}

const run = <T,>(fn: () => T): T | { error: string } => {
  try {
    return fn();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
};
const summary = (items: readonly { from: number; to: number; message: string }[]) => items.length;

function diagnosticsRecord(kind: DiagramKind, source: string) {
  const analysis = analyzeDiagram(kind, source);
  return {
    diagnostics: analysis.diagnostics.map((d) => ({
      from: d.from,
      to: d.to,
      severity: d.severity,
      message: d.message,
      source: d.source,
      actions: d.actions?.map((a) => a.name),
    })),
    quickFixes: analysis.quickFixes.map((f) => ({ ...f })),
    viaHelpers: [diagnosticsForDiagram(kind, source).length, quickFixesForDiagram(kind, source).length],
  };
}

async function languageRecord(kind: DiagramKind, source: string) {
  const extension = languageExtensions(kind);
  const state = EditorState.create({ doc: source, extensions: extension });
  const language = (Array.isArray(extension) ? extension[0] : undefined) as { name?: string } | undefined;
  const tokens: Record<string, number> = {};
  syntaxTree(state).iterate({
    enter(node) {
      tokens[node.name] = (tokens[node.name] ?? 0) + 1;
    },
  });
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  forceLinting(view);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const linted: unknown[] = [];
  forEachDiagnostic(view.state, (d, from, to) =>
    linted.push({ from, to, severity: d.severity, message: d.message, actions: d.actions?.map((a) => a.name) }),
  );
  view.destroy();
  parent.remove();
  return { name: language?.name, length: Array.isArray(extension) ? extension.length : -1, tokens, linted };
}

const range = (r: { from: number; to: number } | undefined) => (r ? `${r.from}-${r.to}` : undefined);

function docsFor(kind: DiagramKind, source: string) {
  const own = (on: boolean) => (on ? source : "");
  const parseResult = applicationGanttAdapter.parse(kind === "gantt" ? source : "@startgantt\n@endgantt");
  const sequenceDocument = parseSequence(own(kind === "sequence"));
  const useCaseDocument = parseUseCase(own(kind === "usecase"));
  const classDocument = parseClassDiagram(own(kind === "class" || kind === "component"));
  const activityDocument = parseActivity(own(kind === "activity"));
  const wbsDocument = applicationWbsAdapter.parse(own(kind === "wbs")).document;
  return { parseResult, sequenceDocument, useCaseDocument, classDocument, activityDocument, wbsDocument };
}

function symbolRecord(kind: DiagramKind, source: string) {
  const docs = docsFor(kind, source);
  const provider = createSemanticSymbolProvider({
    diagramKind: kind,
    source,
    gantt: docs.parseResult.document,
    sequence: docs.sequenceDocument,
    useCase: docs.useCaseDocument,
    classDiagram: docs.classDocument,
    activity: docs.activityDocument,
    wbs: docs.wbsDocument,
  });
  const occurrences = provider.occurrences.map((o: SemanticSymbolOccurrence) => ({
    kind: o.kind,
    key: o.key,
    value: o.value,
    range: range(o.range),
    role: "role" in o ? o.role : undefined,
  }));
  const seen = new Set<string>();
  const renames = provider.occurrences
    .filter((o) => !seen.has(`${o.kind}:${o.key}`) && seen.add(`${o.kind}:${o.key}`))
    .slice(0, 8)
    .map((o) => {
      const request = provider.renameRequest(o);
      return {
        key: `${o.kind}:${o.key}`,
        mode: request?.mode,
        count: request ? provider.renameOccurrenceCount(request) : undefined,
        invalid: request ? provider.validateRename(request, "Renamed") : undefined,
        empty: request ? provider.validateRename(request, "") : undefined,
        result: request ? run(() => provider.rename(request, "Renamed")) : undefined,
      };
    });
  const at = provider.occurrenceAt(Math.floor(source.length / 2));
  return { occurrences, renames, at: at ? `${at.kind}:${at.key}` : undefined };
}

function aiContext(kind: DiagramKind, source: string): AiRangeContext {
  const docs = docsFor(kind, source);
  const c4 = parseC4(kind === "c4" ? source : "");
  const state = parseState(kind === "state" ? source : "");
  const mindmap = parseMindmap(kind === "mindmap" ? source : "");
  return {
    selectedTaskRange: { from: 3, to: 9 },
    ganttTaskRanges: docs.parseResult.document.symbols.tasks,
    c4: { document: c4, selectedKey: c4.elements[0]?.id },
    state: { document: state, selectedKey: state.states[0]?.id },
    mindmap: { document: mindmap, selectedNodeId: mindmap.nodes[1]?.id },
    wbs: { document: docs.wbsDocument, selectedNodeId: docs.wbsDocument.nodes[1]?.id },
    classDocument: docs.classDocument,
    classSelection: { entity: docs.classDocument.entities[0], package: docs.classDocument.packages[0] },
    useCaseDocument: docs.useCaseDocument,
    useCaseSelection: { element: docs.useCaseDocument.elements[0], note: docs.useCaseDocument.notes[0] },
    activityDocument: docs.activityDocument,
    activitySelection: { node: docs.activityDocument.nodes[0] },
    sequence: {
      messages: docs.sequenceDocument.messages,
      participants: docs.sequenceDocument.participants,
      selectedMessageId: docs.sequenceDocument.messages[0]?.id,
      selectedParticipantId: docs.sequenceDocument.participants[1]?.id,
    },
  } as AiRangeContext;
}

function aiRecord(kind: DiagramKind, source: string) {
  const context = aiContext(kind, source);
  const keys = new Set<string>(["missing-key"]);
  const provider = createSemanticSymbolProvider({
    diagramKind: kind,
    source,
    gantt: docsFor(kind, source).parseResult.document,
    sequence: context.sequence as never,
    useCase: context.useCaseDocument,
    classDiagram: context.classDocument,
    activity: context.activityDocument,
    wbs: docsFor(kind, source).wbsDocument,
  });
  for (const o of provider.occurrences) keys.add(o.key);
  for (const e of context.c4.document.elements) keys.add(e.id);
  keys.add("rel:0");
  return {
    selected: range(selectedAiRange(kind, context)),
    selectedNone: range(
      selectedAiRange(kind, {
        ...context,
        selectedTaskRange: undefined,
        c4: { ...context.c4, selectedKey: undefined },
        state: { ...context.state, selectedKey: undefined },
        mindmap: { ...context.mindmap, selectedNodeId: undefined },
        wbs: { ...context.wbs, selectedNodeId: undefined },
        classSelection: {},
        useCaseSelection: {},
        activitySelection: {},
        sequence: { ...context.sequence, selectedMessageId: undefined, selectedParticipantId: undefined },
      } as AiRangeContext),
    ),
    symbols: [...keys].map((key) => [key, range(symbolAiRange(kind, key, context))]),
  };
}

function bulkRecord(kind: DiagramKind, source: string) {
  const bulkKind = kind as BulkDiagramKind;
  const items = diagramBulkItems(bulkKind, source);
  const keys = items.map((item) => item.key);
  const first = items[0];
  const stripped = items.map((item) => ({
    key: item.key,
    id: item.id,
    attribute: item.attribute,
    label: item.label,
    range: range(item.range),
    copyRange: range(item.copyRange),
    color: item.color,
    stereotype: item.stereotype,
    boxless: item.boxless,
    deletable: item.deletable,
    side: item.side,
    canChangeColor: typeof item.changeColor === "function" ? item.changeColor("#abc123") : undefined,
  }));
  const copyAll = run(() => copyDiagramItems(bulkKind, source, keys));
  const copyOne = run(() => copyDiagramItems(bulkKind, source, first ? [first.key] : []));
  const pasteAll =
    copyAll && !("error" in copyAll) && copyAll ? run(() => pasteDiagramItems(bulkKind, source, copyAll)) : undefined;
  const pasteUnder =
    copyOne && !("error" in copyOne) && copyOne
      ? run(() => pasteDiagramItems(bulkKind, source, copyOne, items[1]?.id))
      : undefined;
  return {
    items: stripped,
    color: run(() => changeDiagramItems(bulkKind, source, keys, "color", "red")),
    colorClear: run(() => changeDiagramItems(bulkKind, source, keys, "color", "")),
    colorBad: run(() => changeDiagramItems(bulkKind, source, keys, "color", "no way!")),
    stereotype: run(() => changeDiagramItems(bulkKind, source, keys, "stereotype", "svc")),
    tags: run(() => changeDiagramItems(bulkKind, source, keys, "tags", "t1")),
    copyAll,
    copyOne,
    pasteAll,
    pasteUnder,
    pasteWrongKind: run(() =>
      pasteDiagramItems(bulkKind, source, { kind: kind === "wbs" ? "class" : "wbs", text: "x" }),
    ),
    mindmapBoxless: kind === "mindmap" ? run(() => setMindmapItemsBoxless(source, keys, false)) : undefined,
    mindmapSide: kind === "mindmap" ? run(() => setMindmapItemsSide(source, keys, "left")) : undefined,
    mindmapDelete: kind === "mindmap" ? run(() => deleteMindmapItems(source, keys.slice(2, 3))) : undefined,
    c4Delete: kind === "c4" ? run(() => deleteC4Items(source, keys.slice(1, 3))) : undefined,
    stateDelete: kind === "state" ? run(() => deleteStateItems(source, keys.slice(1, 3))) : undefined,
  };
}

const FORMAT_VARIANTS = (source: string) => [
  source,
  source
    .split("\n")
    .map((line, index) => (index === 0 || line.startsWith("@") ? line : `    ${line}`))
    .join("\n"),
  source.replace(/\n/g, "\r\n"),
];

describe("analysis golden (C1 step 8)", () => {
  for (const kind of KINDS) {
    for (const [label, sources] of [
      ["valid", SOURCES],
      ["errors", ERRORS],
    ] as const) {
      const source = sources[kind];
      it(`${kind} (${label}): diagnostics and quick fixes`, () => {
        expect(diagnosticsRecord(kind, source)).toMatchSnapshot();
      });
      it(`${kind} (${label}): language extension`, async () => {
        expect(await languageRecord(kind, source)).toMatchSnapshot();
      });
      it(`${kind} (${label}): symbols and rename`, () => {
        expect(run(() => symbolRecord(kind, source))).toMatchSnapshot();
      });
      it(`${kind} (${label}): AI ranges`, () => {
        expect(run(() => aiRecord(kind, source))).toMatchSnapshot();
      });
      it(`${kind} (${label}): bulk operations`, () => {
        expect(run(() => bulkRecord(kind, source))).toMatchSnapshot();
      });
      it(`${kind} (${label}): formatter`, () => {
        expect(FORMAT_VARIANTS(source).map((variant) => formatSource(kind, variant))).toMatchSnapshot();
      });
    }
  }

  it("records every kind", () => {
    expect(KINDS).toHaveLength(12);
    expect(summary([])).toBe(0);
  });
});
