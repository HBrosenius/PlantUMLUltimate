import { describe, expect, it } from "vitest";
import { KIND_LABEL, kindLabel } from "./model";

/** The CLI's kind names before they moved into the `KindMeta` registry (C1, PR 1). "Use case" is lower-case here. */
const GOLDEN = {
  sequence: "Sequence",
  gantt: "Gantt",
  c4: "C4",
  state: "State",
  mindmap: "Mindmap",
  wbs: "WBS",
  kanban: "Kanban",
  class: "Class",
  usecase: "Use case",
  activity: "Activity",
  component: "Component",
  plantuml: "PlantUML",
};

describe("CLI kind labels (golden)", () => {
  it("keeps every label", () => {
    expect(Object.fromEntries(Object.entries(KIND_LABEL).sort())).toEqual(
      Object.fromEntries(Object.entries(GOLDEN).sort()),
    );
  });
  it("names an unknown kind", () => {
    expect(kindLabel(null)).toBe("unknown diagram kind");
    expect(kindLabel("usecase")).toBe("Use case");
  });
});
