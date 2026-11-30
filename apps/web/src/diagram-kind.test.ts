import { describe, expect, it } from "vitest";
import {
  detectDiagramKind,
  hasStateTransitionSignal,
  normalizeDiagramKind,
  reclassifyStoredKind,
} from "./diagram-kind";
import activityExamples from "../../../tests/fixtures/official-plantuml/activity.json";
import classExamples from "../../../tests/fixtures/official-plantuml/class.json";
import componentExamples from "../../../tests/fixtures/official-plantuml/component.json";
import ganttExamples from "../../../tests/fixtures/official-plantuml/gantt.json";
import mindmapExamples from "../../../tests/fixtures/official-plantuml/mindmap.json";
import sequenceExamples from "../../../tests/fixtures/official-plantuml/sequence.json";
import stateExamples from "../../../tests/fixtures/official-plantuml/state.json";
import usecaseExamples from "../../../tests/fixtures/official-plantuml/usecase.json";
import wbsExamples from "../../../tests/fixtures/official-plantuml/wbs.json";
import type { DiagramKind } from "./model";

describe("state detection", () => {
  it("detects a transition with [*] on either side as State", () => {
    expect(detectDiagramKind("@startuml\n[*] --> Idle\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nIdle --> [*]\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nIdle -> [*] : done\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nIdle -down-> [*]\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nIdle -[#red,dashed]-> [*]\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\n[*] <-- Idle\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nIdle <-- [*]\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\r\n  [*] --> Idle\r\n@enduml")).toBe("state");
  });

  it("detects state declarations when nothing else claims them", () => {
    expect(detectDiagramKind("@startuml\nstate Idle\nstate Busy\nIdle --> Busy\n@enduml")).toBe("state");
    expect(detectDiagramKind('@startuml\nstate "Waiting for review" as Waiting\n@enduml')).toBe("state");
    expect(detectDiagramKind("@startuml\nstate Parent {\n  state Child\n}\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nstate choice1 <<choice>>\n@enduml")).toBe("state");
    expect(detectDiagramKind("@startuml\nState S1\nS1 -[#DD00AA]-> S2\n@enduml")).toBe("state");
  });

  it("does not read a class field called state as a state diagram", () => {
    expect(detectDiagramKind("@startuml\nclass Order {\n  state : String\n}\n@enduml")).toBe("class");
    expect(detectDiagramKind("@startuml\nclass Order {\n  state : String\n  state Status\n}\n@enduml")).toBe("class");
    expect(detectDiagramKind("@startuml\ncomponent Web\nstate Idle\n@enduml")).toBe("component");
    expect(detectDiagramKind("@startuml\nactor User\nstate Idle\nusecase Login\n@enduml")).toBe("usecase");
  });

  it("keeps plain arrows without [*] as Sequence", () => {
    expect(detectDiagramKind("@startuml\nA --> B\n@enduml")).toBe("sequence");
    expect(detectDiagramKind("@startuml\nA -> B : hello\n@enduml")).toBe("sequence");
    expect(detectDiagramKind("@startuml\nA -> B : [*] note\n@enduml")).toBe("sequence");
    expect(detectDiagramKind("@startuml\n' [*] --> A\nA -> B\n@enduml")).toBe("sequence");
  });

  it("scans long inputs in linear time", () => {
    const long = `@startuml\n${"state ".repeat(20000)}\n${"-".repeat(50000)}\n${" ".repeat(50000)}[*]\n@enduml`;
    const started = performance.now();
    detectDiagramKind(long);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("is checked after C4 and before Activity", () => {
    expect(
      detectDiagramKind('@startuml\n!include <C4/C4_Container>\nPerson(user, "User")\n[*] --> user\n@enduml'),
    ).toBe("c4");
    expect(detectDiagramKind("@startuml\nstart\n:Work;\nstate Idle\nstop\n@enduml")).toBe("state");
  });
});

describe("reclassifying saved documents (Q1)", () => {
  const source = "@startuml\n[*] --> Idle\nIdle --> Busy\n@enduml";
  it("moves a stored sequence or gantt document to State only on the [*] transition signal", () => {
    expect(normalizeDiagramKind("sequence", source)).toBe("state");
    expect(normalizeDiagramKind("gantt", source)).toBe("state");
    expect(reclassifyStoredKind("sequence", source)).toBe("state");
    expect(normalizeDiagramKind("state", "@startuml\n@enduml")).toBe("state");
  });

  it("leaves other stored kinds, and state diagrams without the strong signal, alone", () => {
    expect(normalizeDiagramKind("class", source)).toBe("class");
    expect(normalizeDiagramKind("activity", source)).toBe("activity");
    expect(normalizeDiagramKind("sequence", "@startuml\nstate Idle\nIdle --> Busy\n@enduml")).toBe("sequence");
    expect(normalizeDiagramKind("gantt", "@startgantt\n[*] --> A\n@endgantt")).toBe("gantt");
    expect(normalizeDiagramKind("sequence", "@startuml\nA -> B\n@enduml")).toBe("sequence");
    expect(hasStateTransitionSignal("@startuml\nstate Idle\n@enduml")).toBe(false);
  });

  it("detects a missing stored kind as State", () => {
    expect(normalizeDiagramKind(undefined, source)).toBe("state");
  });
});

describe("official corpus detection", () => {
  const corpora: Array<[DiagramKind, { examples: string[] }]> = [
    ["activity", activityExamples],
    ["class", classExamples],
    ["component", componentExamples],
    ["gantt", ganttExamples],
    ["mindmap", mindmapExamples],
    ["sequence", sequenceExamples],
    ["usecase", usecaseExamples],
    ["wbs", wbsExamples],
  ];

  // The State rules only ever return "state" ahead of the older rules, so a corpus keeps its detection exactly
  // when none of its examples is detected as State.
  it.each(corpora)("adding State changes no %s example", (kind, corpus) => {
    const changed = corpus.examples
      .map((source, index) => ({ index, detected: detectDiagramKind(source) }))
      .filter((item) => item.detected === "state");
    expect(changed, `${kind} examples detected as state`).toEqual([]);
  });

  it("detects every state example as State", () => {
    const detected = stateExamples.examples.map((source) => detectDiagramKind(source));
    const misses = detected.flatMap((kind, index) => (kind === "state" ? [] : [{ example: index, kind }]));
    expect(misses).toEqual([]);
  });
});

describe("diagram kind detection", () => {
  it("detects all supported diagram sources", () => {
    expect(detectDiagramKind("@startgantt\n@endgantt")).toBe("gantt");
    expect(detectDiagramKind("@startwbs\n* Project\n@endwbs")).toBe("wbs");
    expect(detectDiagramKind("@startuml\nactor User\nUser -> API: Request\n@enduml")).toBe("sequence");
    expect(detectDiagramKind("@startuml\nactor User\nusecase Login\nUser --> Login\n@enduml")).toBe("usecase");
    expect(detectDiagramKind("@startuml\n:User: --> (Log in)\n@enduml")).toBe("usecase");
    expect(detectDiagramKind("@startuml\nclass User\ninterface Repository\n@enduml")).toBe("class");
    expect(detectDiagramKind('@startuml\ncomponent "Web app" as Web\ndatabase Orders\nWeb --> Orders\n@enduml')).toBe(
      "component",
    );
    expect(detectDiagramKind("@startuml\ndatabase DB\nAPI -> DB: Query\n@enduml")).toBe("sequence");
    expect(detectDiagramKind("@startuml\nstart\n:Validate order;\nstop\n@enduml")).toBe("activity");
    expect(detectDiagramKind("@startuml\nclass Job {\n+start(): void\n}\n@enduml")).toBe("class");
  });

  it("does not mistake sequence blocks or use-case rectangles for other kinds", () => {
    expect(
      detectDiagramKind("@startuml\nA -> B : try\nalt ok\nB --> A : done\nelse failed\nB --> A : error\nend\n@enduml"),
    ).toBe("sequence");
    expect(detectDiagramKind("@startuml\ngroup Login\nA -> B : credentials\nend\n@enduml")).toBe("sequence");
    expect(
      detectDiagramKind(
        "@startuml\nactor Customer\nrectangle Shop {\n  (Checkout)\n}\nCustomer --> (Checkout)\n@enduml",
      ),
    ).toBe("usecase");
    expect(detectDiagramKind("@startuml\nrectangle Backend\nrectangle Frontend\nFrontend --> Backend\n@enduml")).toBe(
      "component",
    );
    expect(
      detectDiagramKind("@startuml\nstart\nif (valid?) then (yes)\n:Ship;\nelse (no)\n:Reject;\nendif\nend\n@enduml"),
    ).toBe("activity");
  });

  it("preserves an explicit hint for ambiguous @startuml documents", () => {
    expect(normalizeDiagramKind("sequence", "@startuml\n@enduml")).toBe("sequence");
    expect(normalizeDiagramKind("usecase", "@startuml\nactor User\n@enduml")).toBe("usecase");
    expect(normalizeDiagramKind("class", "@startuml\n@enduml")).toBe("class");
    expect(normalizeDiagramKind("component", "@startuml\n@enduml")).toBe("component");
    expect(normalizeDiagramKind("activity", "@startuml\n@enduml")).toBe("activity");
    expect(normalizeDiagramKind("wbs", "@startwbs\n@endwbs")).toBe("wbs");
  });
});
