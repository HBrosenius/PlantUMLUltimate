// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import type { DiagramKind } from "../model";
import type { DocumentSnapshot } from "../workspace-storage";
import { useActiveDocumentModel, type ActiveDocumentModelInputs } from "./use-active-document-model";

const SOURCES: Record<DiagramKind, string> = {
  gantt: "@startgantt\n[Design] lasts 3 days\n[Build] lasts 5 days\n[Build] starts at [Design]'s end\n@endgantt",
  sequence: "@startuml\nAlice -> Bob : hi\nactivate Bob\n@enduml",
  usecase: "@startuml\nactor User\nusecase (Login)\nUser --> (Login)\n@enduml",
  class: "@startuml\nclass A {\n  +x: int\n}\nclass B\nA --> B\n@enduml",
  component: "@startuml\ncomponent A\ncomponent B\nA --> B\n@enduml",
  activity: "@startuml\nstart\n:Step;\nstop\n@enduml",
  wbs: "@startwbs\n* Root\n** Child\n@endwbs",
  kanban: "@startwbs\n* Root <<kanban>>\n** Column\n*** Card\n@endwbs",
  mindmap: "@startmindmap\n* Root\n** Child\n@endmindmap",
  c4: '@startuml\nPerson(u, "User")\n@enduml',
  state: "@startuml\n[*] --> Idle\n@enduml",
  plantuml: '@startuml\nrobust "Web" as W\n@0\nW is Idle\n@enduml',
};

function document(id: string, kind: DiagramKind, source: string, extra: Partial<DocumentSnapshot> = {}) {
  return { id, diagramKind: kind, source, fileName: `${id}.puml`, ...extra } as DocumentSnapshot;
}

function inputsFor(kind: DiagramKind, source = SOURCES[kind]): ActiveDocumentModelInputs {
  const active = document("active", kind, source);
  return {
    workspace: { source, diagramKind: kind },
    activeDocument: active,
    documents: [active],
    activeId: "active",
    renderedSource: source,
  };
}

describe("useActiveDocumentModel", () => {
  it.each(Object.keys(SOURCES) as DiagramKind[])("derives the %s model from the active source", (kind) => {
    const { result } = renderHook((props) => useActiveDocumentModel(props), { initialProps: inputsFor(kind) });
    const model = result.current;
    expect(model.sequenceDocument.messages.length).toBe(kind === "sequence" ? 1 : 0);
    expect(model.classDocument.entities.length > 0).toBe(kind === "class" || kind === "component");
    // A board is a WBS and shares its tree.
    expect(model.wbsDocument.nodes.length > 0).toBe(kind === "wbs" || kind === "kanban");
    expect(model.parseResult.document.tasks.length > 0).toBe(kind === "gantt");
    expect(model.previewSequence !== undefined).toBe(kind === "sequence");
    expect(model.previewClass !== undefined).toBe(kind === "class" || kind === "component");
    expect(model.previewWbs !== undefined).toBe(kind === "wbs");
    expect(model.linkedGantt).toBeUndefined();
    expect(model.linkedWbs).toBeUndefined();
  });

  it("matches the direct parsers for gantt, sequence and class sources", () => {
    const gantt = renderHook((props) => useActiveDocumentModel(props), { initialProps: inputsFor("gantt") }).result
      .current;
    expect(gantt.parseResult.document.tasks).toEqual(parseGantt(SOURCES.gantt).document.tasks);
    expect(gantt.resolvedTaskDates.size).toBe(2);
    const sequence = renderHook((props) => useActiveDocumentModel(props), { initialProps: inputsFor("sequence") })
      .result.current;
    expect(sequence.sequenceDocument.messages).toEqual(parseSequence(SOURCES.sequence).messages);
    expect(sequence.sequenceStructures).toHaveLength(sequence.previewSequence!.structures.length);
    const cls = renderHook((props) => useActiveDocumentModel(props), { initialProps: inputsFor("class") }).result
      .current;
    expect(cls.classDocument.entities).toEqual(parseClassDiagram(SOURCES.class).entities);
  });

  it("keeps outputs referentially stable across re-renders and for kinds that are not active", () => {
    const { result, rerender } = renderHook((props) => useActiveDocumentModel(props), {
      initialProps: inputsFor("sequence"),
    });
    const first = result.current;
    rerender(inputsFor("sequence"));
    expect(result.current.sequenceDocument).toBe(first.sequenceDocument);
    expect(result.current.parsed).toBe(first.parsed);
    expect(result.current.ganttParse).toBe(first.ganttParse);
    expect(result.current.legendEntries).toBe(first.legendEntries);
    rerender(inputsFor("sequence", `${SOURCES.sequence.replace("@enduml", "Bob -> Alice\n@enduml")}`));
    expect(result.current.sequenceDocument).not.toBe(first.sequenceDocument);
    // Gantt and class models stay on the shared empty documents while another kind is edited.
    expect(result.current.parsed).toBe(first.parsed);
    expect(result.current.classDocument).toBe(first.classDocument);
    expect(result.current.wbsDocument).toBe(first.wbsDocument);
  });

  it("derives the WBS to Gantt link models from the open tabs", () => {
    const wbsSource = "@startwbs\n* Root\n** Design <<design>>\n@endwbs";
    const gantt = document("gantt", "gantt", SOURCES.gantt, {
      linkedWbsDocumentId: "wbs",
      wbsGanttLinks: [{ wbsAlias: "design", ganttAlias: "design" }],
    } as Partial<DocumentSnapshot>);
    const wbs = document("wbs", "wbs", wbsSource);
    const { result, rerender } = renderHook((props) => useActiveDocumentModel(props), {
      initialProps: {
        workspace: { source: wbsSource, diagramKind: "wbs" as DiagramKind },
        activeDocument: wbs,
        documents: [wbs, gantt],
        activeId: "wbs",
        renderedSource: wbsSource,
      },
    });
    expect(result.current.linkedGantt).toBe(gantt);
    expect(result.current.linkedGanttModel?.tasks.length).toBe(2);
    expect(result.current.linkedGanttSchedule).toBeDefined();
    const model = result.current.linkedGanttModel;
    rerender({
      workspace: { source: `${wbsSource}\n`, diagramKind: "wbs" as DiagramKind },
      activeDocument: wbs,
      documents: [wbs, gantt],
      activeId: "wbs",
      renderedSource: wbsSource,
    });
    // The linked Gantt is not re-parsed when only the WBS source changes.
    expect(result.current.linkedGanttModel).toBe(model);
  });
});
