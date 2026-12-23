import { describe, expect, it } from "vitest";
import { DIAGRAM_CAPABILITIES } from "./diagram-capabilities";
import type { DiagramKind } from "./diagram-kind";
import {
  DIAGRAM_KIND_ORDER,
  KIND_META,
  kindCliLabel,
  kindMeta,
  kindNoun,
  kindTagMarkers,
  kindTagSuffix,
} from "./diagram-kinds";

/** Golden copies of the tables that moved into the registry (C1, PR 1): the old `markers` table of the web app. */
const OLD_MARKERS: Record<DiagramKind, [string, string]> = {
  gantt: ["@startgantt", "@endgantt"],
  wbs: ["@startwbs", "@endwbs"],
  kanban: ["@startkanban", "@endkanban"],
  mindmap: ["@startmindmap", "@endmindmap"],
  sequence: ["@startuml", "@enduml"],
  usecase: ["@startuml", "@enduml"],
  class: ["@startuml", "@enduml"],
  component: ["@startuml", "@enduml"],
  activity: ["@startuml", "@enduml"],
  c4: ["@startuml", "@enduml"],
  state: ["@startuml", "@enduml"],
  plantuml: ["@startuml", "@enduml"],
};
/** The old help dialog names (equal to the capability labels). */
const OLD_HELP_NAMES: Record<DiagramKind, string> = {
  gantt: "Gantt",
  sequence: "Sequence",
  wbs: "WBS",
  kanban: "Kanban",
  mindmap: "Mindmap",
  usecase: "Use Case",
  class: "Class",
  component: "Component",
  activity: "Activity",
  c4: "C4",
  state: "State",
  plantuml: "PlantUML",
};

describe("the KindMeta registry", () => {
  it("has a row for exactly the kinds in the display order", () => {
    expect(Object.keys(KIND_META)).toEqual([...DIAGRAM_KIND_ORDER]);
  });

  it.each([...DIAGRAM_KIND_ORDER])("%s matches the tables it replaced", (kind) => {
    expect(kindTagMarkers(kind)).toEqual(OLD_MARKERS[kind]);
    expect(kindMeta(kind).capabilities.label).toBe(OLD_HELP_NAMES[kind]);
    expect(DIAGRAM_CAPABILITIES[kind]).toBe(KIND_META[kind].capabilities);
    expect(kindTagSuffix(kind)).toBe(OLD_MARKERS[kind][0].slice("@start".length));
  });

  it("keeps the two spellings of Use case", () => {
    expect(kindNoun("usecase")).toBe("Use case");
    expect(kindCliLabel("usecase")).toBe("Use case");
    expect(KIND_META.usecase.capabilities.label).toBe("Use Case");
  });
});

describe("kind text", () => {
  it("has a theme preview framed by the kind's own tags and an error example for every kind but the generic one", () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const { themePreview, errorExample } = kindMeta(kind).text;
      const [start, end] = kindTagMarkers(kind);
      expect(themePreview.startsWith(start), kind).toBe(true);
      expect(themePreview.endsWith(end), kind).toBe(true);
      expect(errorExample === "", kind).toBe(kind === "plantuml");
    }
  });
});
