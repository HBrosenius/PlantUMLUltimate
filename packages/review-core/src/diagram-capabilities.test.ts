import { describe, expect, it } from "vitest";
import {
  DIAGRAM_CAPABILITIES,
  describeKindsWith,
  hasSemanticReview,
  hasTreeMarkers,
  hasWorkList,
  joinWithAnd,
  kindsWith,
  supportsAiEdit,
  supportsFormatSource,
  supportsPersonalStarter,
  supportsSymbolRename,
  usesClassModel,
} from "./diagram-capabilities";
import type { DiagramKind } from "./diagram-kind";
import { DIAGRAM_KIND_ORDER } from "./diagram-kinds";

describe("the capability table", () => {
  it("has one row for every kind and an order that lists each kind once", () => {
    const rows = Object.keys(DIAGRAM_CAPABILITIES).sort();
    expect([...DIAGRAM_KIND_ORDER].sort()).toEqual(rows);
    expect(new Set(DIAGRAM_KIND_ORDER).size).toBe(DIAGRAM_KIND_ORDER.length);
    for (const kind of DIAGRAM_KIND_ORDER) expect(DIAGRAM_CAPABILITIES[kind].label.length, kind).toBeGreaterThan(0);
  });

  it("pins what each kind can do today", () => {
    const withEditors = DIAGRAM_KIND_ORDER.filter((kind) => kind !== "plantuml");
    expect(kindsWith("semanticReview")).toEqual(withEditors);
    expect(kindsWith("symbolRename")).toEqual(withEditors.filter((kind) => kind !== "kanban"));
    expect(kindsWith("kindDiagnostics")).toEqual(withEditors);
    expect(kindsWith("aiEdit")).toEqual([
      "sequence",
      "gantt",
      "c4",
      "state",
      "mindmap",
      "wbs",
      "kanban",
      "class",
      "usecase",
      "activity",
      "component",
    ]);
    expect(supportsAiEdit("component")).toBe(true);
    expect(supportsAiEdit("activity")).toBe(true);
    expect(hasSemanticReview("component")).toBe(true);
    expect(supportsSymbolRename("sequence")).toBe(true);
  });

  it("pins the structural capabilities and keeps their helpers in step with the table, for every kind", () => {
    expect(kindsWith("workList")).toEqual(["gantt", "wbs"]);
    expect(kindsWith("classModel")).toEqual(["class", "component"]);
    expect(kindsWith("treeMarkers")).toEqual(["mindmap", "wbs", "kanban"]);
    expect(kindsWith("personalStarter")).toEqual(DIAGRAM_KIND_ORDER.filter((kind) => kind !== "plantuml"));
    expect(kindsWith("formatSource")).toEqual(
      DIAGRAM_KIND_ORDER.filter((kind) => kind !== "activity" && kind !== "plantuml"),
    );
    for (const kind of DIAGRAM_KIND_ORDER) {
      expect(supportsFormatSource(kind), kind).toBe(kind !== "activity" && kind !== "plantuml");
      const caps = DIAGRAM_CAPABILITIES[kind];
      expect(hasWorkList(kind), kind).toBe(caps.workList);
      expect(usesClassModel(kind), kind).toBe(caps.classModel);
      expect(hasTreeMarkers(kind), kind).toBe(caps.treeMarkers);
      expect(supportsPersonalStarter(kind), kind).toBe(caps.personalStarter);
    }
  });

  it("names the AI edit kinds the way the assistant's message does", () => {
    expect(describeKindsWith("aiEdit")).toBe(
      "Sequence, Gantt, C4, State, Mindmap, WBS, Kanban, Class, Use Case, Activity and Component",
    );
  });

  it("joins labels with commas and a final and", () => {
    expect(joinWithAnd([])).toBe("");
    expect(joinWithAnd(["A"])).toBe("A");
    expect(joinWithAnd(["A", "B"])).toBe("A and B");
    expect(joinWithAnd(["A", "B", "C"])).toBe("A, B and C");
    const kinds: DiagramKind[] = ["gantt", "wbs"];
    expect(joinWithAnd(kinds.map((kind) => DIAGRAM_CAPABILITIES[kind].label))).toBe("Gantt and WBS");
  });
});
