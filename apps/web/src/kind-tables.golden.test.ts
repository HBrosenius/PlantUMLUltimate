import { DIAGRAM_CAPABILITIES, DIAGRAM_KIND_ORDER, type DiagramKind } from "@plantuml-studio/review-core";
import { describe, expect, it } from "vitest";
import { diagramTagSuffix } from "./diagram-tags";
import { DIAGRAM_NOUN } from "./stage/stage-selection";

/**
 * Golden copies of the per-kind data tables as they were before they moved into the `KindMeta` registry in
 * review-core (C1, PR 1). Every kind is compared, so a table that changes while it moves fails here.
 */
const GOLDEN: Record<DiagramKind, { label: string; noun: string; tag: string }> = {
  sequence: { label: "Sequence", noun: "Sequence", tag: "uml" },
  gantt: { label: "Gantt", noun: "Gantt", tag: "gantt" },
  c4: { label: "C4", noun: "C4", tag: "uml" },
  state: { label: "State", noun: "State", tag: "uml" },
  mindmap: { label: "Mindmap", noun: "Mindmap", tag: "mindmap" },
  wbs: { label: "WBS", noun: "WBS", tag: "wbs" },
  kanban: { label: "Kanban", noun: "Kanban", tag: "kanban" },
  class: { label: "Class", noun: "Class", tag: "uml" },
  usecase: { label: "Use Case", noun: "Use case", tag: "uml" },
  activity: { label: "Activity", noun: "Activity", tag: "uml" },
  component: { label: "Component", noun: "Component", tag: "uml" },
  plantuml: { label: "PlantUML", noun: "PlantUML", tag: "uml" },
};

describe("per-kind tables (golden)", () => {
  it("lists every kind in display order", () => {
    expect([...DIAGRAM_KIND_ORDER]).toEqual(Object.keys(GOLDEN));
  });

  it.each(Object.keys(GOLDEN) as DiagramKind[])("%s keeps its names and tag suffix", (kind) => {
    const golden = GOLDEN[kind];
    expect(DIAGRAM_CAPABILITIES[kind].label).toBe(golden.label);
    expect(DIAGRAM_NOUN[kind]).toBe(golden.noun);
    expect(diagramTagSuffix(kind)).toBe(golden.tag);
  });
});
