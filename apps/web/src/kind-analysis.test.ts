import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/document-format";
import { hasKindDiagnostics, supportsFormatSource } from "@plantuml-studio/review-core";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { diagramBulkItems } from "./diagram-bulk-operations";
import { kindUi } from "./diagram-kinds";
import { formatRulesFor } from "./source-format";
import type { KindBulk, KindFormat } from "./kind-analysis-types";

const analysis = (kind: (typeof DIAGRAM_KIND_ORDER)[number]) => kindUi(kind).analysis;
const bulk = (kind: (typeof DIAGRAM_KIND_ORDER)[number]): KindBulk => {
  const slot = analysis(kind).bulk;
  if (slot === "none") throw new Error(`${kind} has no bulk slot`);
  return slot;
};
const formats = {} as Record<(typeof DIAGRAM_KIND_ORDER)[number], KindFormat | undefined>;
const format = (kind: (typeof DIAGRAM_KIND_ORDER)[number]): KindFormat => {
  const rules = formats[kind];
  if (!rules) throw new Error(`${kind} has no formatter`);
  return rules;
};
beforeAll(async () => {
  for (const kind of DIAGRAM_KIND_ORDER) {
    const rules = await formatRulesFor(kind);
    formats[kind] = "unavailable" in rules ? undefined : rules;
  }
});

describe("analysis slots of the kind registry", () => {
  it("gives every kind an editor language", () => {
    const names = new Set<string>();
    for (const kind of DIAGRAM_KIND_ORDER) {
      const { mode, highlights, completions } = analysis(kind).language;
      expect(typeof completions, kind).toBe("function");
      expect(highlights, kind).toBeTruthy();
      names.add(String(mode.name));
    }
    // component shares the class language: ten parsers for eleven kinds
    expect(names.size).toBe(10);
  });

  it("shares the class analysis with the component kind", () => {
    expect(analysis("component")).toBe(analysis("class"));
  });

  it("has diagnostics exactly where the capability table says a kind has them", () => {
    for (const kind of DIAGRAM_KIND_ORDER)
      expect(analysis(kind).diagnostics !== "none", kind).toBe(hasKindDiagnostics(kind));
  });

  it("has a formatter exactly where the capability table says a kind has one", () => {
    for (const kind of DIAGRAM_KIND_ORDER)
      expect("unavailable" in analysis(kind).format, kind).toBe(!supportsFormatSource(kind));
  });

  it("gives the generic kind explicit none slots and every other kind its own", () => {
    const generic = analysis("plantuml");
    expect([generic.diagnostics, generic.symbols, generic.aiRange, generic.bulk]).toEqual([
      "none",
      "none",
      "none",
      "none",
    ]);
    // Kanban has its own diagnostics and the AI ranges of its tree; it has no symbols or bulk operations.
    const kanban = analysis("kanban");
    expect([kanban.symbols, kanban.bulk]).toEqual(["none", "none"]);
    expect(kanban.aiRange).not.toBe("none");
    expect(kanban.diagnostics).not.toBe("none");
    for (const kind of DIAGRAM_KIND_ORDER.filter((item) => item !== "plantuml" && item !== "kanban")) {
      expect(analysis(kind).diagnostics, kind).not.toBe("none");
      expect(typeof analysis(kind).symbols, kind).toBe("function");
      expect(analysis(kind).aiRange, kind).not.toBe("none");
    }
  });

  it("has bulk operations for every kind except Gantt, which has its own task selection, Kanban so far, and the generic kind", () => {
    expect(DIAGRAM_KIND_ORDER.filter((kind) => analysis(kind).bulk === "none").sort()).toEqual([
      "gantt",
      "kanban",
      "plantuml",
    ]);
  });

  it("builds bulk items through the slot", () => {
    const source = "@startwbs\n* Project\n** Plan\n@endwbs";
    expect(diagramBulkItems("wbs", source).map((item) => item.key)).toEqual(
      bulk("wbs")
        .items(source)
        .map((item) => item.key),
    );
    expect(diagramBulkItems("wbs", source).map((item) => item.id)).toHaveLength(2);
    expect(diagramBulkItems("plantuml", "@startuml\nA -> B\n@enduml")).toEqual([]);
  });

  it("limits the tag, restyle, materialize and paste hooks to the kinds that use them", () => {
    const hooks = (name: keyof KindBulk) =>
      DIAGRAM_KIND_ORDER.filter((kind) => {
        const slot = analysis(kind).bulk;
        return slot !== "none" && slot[name] !== undefined;
      }).sort();
    expect(hooks("changeTags")).toEqual(["c4"]);
    expect(hooks("restyle")).toEqual(["mindmap"]);
    expect(hooks("materialize")).toEqual(["usecase"]);
    expect(hooks("stereotype")).toEqual(["activity", "wbs"]);
    expect(hooks("copyWhole")).toEqual(["c4", "state"]);
    expect(hooks("pasteTree")).toEqual(["mindmap", "wbs"]);
  });

  it("reads the AI range of a Gantt task and of a missing symbol", () => {
    const slot = analysis("gantt").aiRange;
    if (slot === "none") throw new Error("gantt has an AI range");
    const document = parseGantt("@startgantt\n[A] lasts 2 days\n@endgantt").document;
    const context = { selectedTaskRange: { from: 1, to: 2 }, ganttTaskRanges: document.symbols.tasks } as never;
    expect(slot.selected(context)).toEqual({ from: 1, to: 2 });
    expect(slot.symbol("a", context)).toEqual(document.symbols.tasks.get("a")?.sourceRange);
    expect(slot.symbol("missing", context)).toBeUndefined();
  });

  it("filters Gantt diagnostics for preserved syntax through the diagnostics slot", () => {
    const slot = analysis("gantt").diagnostics;
    if (slot === "none") throw new Error("gantt has diagnostics");
    const source = "@startgantt\n[A] lasts 2 days\n@endgantt";
    expect(slot.diagnostics(source, parseGantt)).toEqual([]);
    expect(slot.quickFixes(source, parseGantt)).toEqual([]);
  });

  it("describes which formatter syntax each kind owns", () => {
    expect(format("sequence").controlBlocks).toBe(true);
    expect(
      DIAGRAM_KIND_ORDER.filter((kind) => !("unavailable" in analysis(kind).format) && format(kind).controlBlocks),
    ).toEqual(["sequence"]);
    expect(format("gantt").looseBraces).toBe(true);
    expect(format("gantt").declarations).toBe(false);
    expect(format("wbs").statement?.("** Plan")).toBe("keep");
    expect(format("wbs").statement?.("note left")).toBeUndefined();
    expect(format("mindmap").statement?.("** Left")).toBe("keep");
    expect(format("mindmap").statement?.("left side")).toBe("indent");
    expect(format("gantt").statement?.("Project starts 2026-01-05")).toBe("indent");
    expect(format("gantt").statement?.("[A] lasts 2 days")).toBe("indent");
    expect(format("gantt").statement?.("A -> B")).toBeUndefined();
    expect(format("gantt").tidy?.("[A]    lasts 2 days")).toBe("[A] lasts 2 days");
    expect(analysis("activity").format).toEqual({ unavailable: "Activity" });
  });

  it("asks for the formatter rules to be loaded before it formats", async () => {
    vi.resetModules();
    const fresh = await import("./source-format");
    const source = "@startwbs\n   * A\n@endwbs";
    expect(() => fresh.formatSource("wbs", source)).toThrow("not loaded");
    await fresh.formatRulesFor("wbs");
    expect(fresh.formatSource("wbs", source).source).toBe(source);
  });
});
