import { describe, expect, it } from "vitest";
import {
  type DiagramKind,
  detectDiagramKind,
  hasStateTransitionSignal,
  normalizeDiagramKind,
  reclassifyStoredKind,
  redetectDiagramKind,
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
    const started = Date.now();
    detectDiagramKind(long);
    expect(Date.now() - started).toBeLessThan(1000);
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

describe("generic PlantUML detection", () => {
  const uml = (body: string) => `@startuml\n${body}\n@enduml`;

  it("treats every non-uml family as the generic kind", () => {
    for (const family of [
      "json",
      "yaml",
      "salt",
      "ditaa",
      "ebnf",
      "regex",
      "creole",
      "chen",
      "files",
      "nwdiag",
      "wire",
      "chronology",
      "chart",
      "math",
      "latex",
      "dot",
      "board",
      "git",
      "flow",
    ]) {
      expect(detectDiagramKind(`@start${family}\nbody\n@end${family}`), family).toBe("plantuml");
    }
    expect(detectDiagramKind('@startjson\n{"a": [1, 2]}\n@endjson')).toBe("plantuml");
    expect(detectDiagramKind("  @startyaml\nfruit: Apple\n@endyaml")).toBe("plantuml");
  });

  it("keeps the dedicated families when their tag comes first", () => {
    expect(detectDiagramKind("@startgantt\n[A] lasts 2 days\n@endgantt")).toBe("gantt");
    expect(detectDiagramKind("@startwbs\n* A\n@endwbs")).toBe("wbs");
    expect(detectDiagramKind("@startmindmap\n* A\n@endmindmap")).toBe("mindmap");
  });

  it("detects Timing diagrams", () => {
    expect(detectDiagramKind(uml('robust "Web" as W\n@0\nW is Idle\n@100\nW is Busy'))).toBe("plantuml");
    expect(detectDiagramKind(uml('concise "Signal" as S\nS is low\n@+10\nS is high'))).toBe("plantuml");
    expect(detectDiagramKind(uml('clock clk with period 50\nbinary "Enable" as EN\n@0\nEN is 0'))).toBe("plantuml");
    expect(detectDiagramKind(uml('analog "Voltage" as V\n@0\nV is 0'))).toBe("plantuml");
    expect(detectDiagramKind(uml("robust WB\n@0\nWB is Idle"))).toBe("plantuml");
  });

  it("detects Object, Map and deployment shapes that no editor owns", () => {
    expect(detectDiagramKind(uml('object user {\n  name = "Dummy"\n}\nobject order\nuser --> order'))).toBe("plantuml");
    expect(detectDiagramKind(uml("map CapitalCity {\n UK => London\n}"))).toBe("plantuml");
    expect(detectDiagramKind(uml('storage "Disk" as D\nagent "Agent" as A\nA --> D'))).toBe("plantuml");
    expect(detectDiagramKind(uml('card "Card"\nframe "Frame"'))).toBe("plantuml");
  });

  const erSource = "entity User {\n  * id : int\n  name : text\n}\nentity Order {\n  * id : int\n}\nUser ||--o{ Order";

  it("gives entity-relationship documents to the Class editor", () => {
    expect(detectDiagramKind(uml(erSource))).toBe("class");
    expect(detectDiagramKind(uml("User }o--|| Order : places"))).toBe("class");
    expect(detectDiagramKind(uml('class A\nentity "B" as b <<t>> #red {\n}'))).toBe("class");
    expect(detectDiagramKind(uml("database db\nA ||--o{ B"))).toBe("class");
  });

  it("keeps ER evidence generic next to another family", () => {
    for (const other of [
      'robust "W" as W',
      "nwdiag {\n}",
      "archimate #Technology a",
      "component c",
      "node n",
      "usecase u",
      "state s",
      "[*] --> s",
      "start\n:x;",
      "object o",
      "salt",
    ])
      expect(detectDiagramKind(uml(`${erSource}\n${other}`)), other).toBe("plantuml");
  });

  it("detects the other class keywords", () => {
    for (const word of ["struct", "record", "exception", "protocol", "dataclass", "metaclass", "stereotype"]) {
      expect(detectDiagramKind(uml(`${word} X {\n  a : int\n}`)), word).toBe("class");
      expect(detectDiagramKind(uml(`${word} "X y" as X <<s>> #red`)), word).toBe("class");
      expect(detectDiagramKind(uml(`${word} --> A : hi`)), word).toBe("sequence");
      expect(detectDiagramKind(uml(`participant A\n${word} -> A`)), word).toBe("sequence");
      expect(detectDiagramKind(uml(`note over A\n${word} handling\nend note\nA -> B`)), word).toBe("sequence");
      expect(detectDiagramKind(uml(`A -> B\nlegend\n${word} handling\nendlegend`)), word).toBe("sequence");
    }
    expect(detectDiagramKind(uml("static class X"))).toBe("class");
    expect(detectDiagramKind(uml("struct X {\n}\nstate : String"))).toBe("class");
    expect(detectDiagramKind(uml("component c\nentity e"))).toBe("component");
    expect(detectDiagramKind(uml("entity a\na -> b"))).toBe("sequence");
  });

  it("detects hostile class-like lines in linear time", () => {
    const spaces = " ".repeat(20_000);
    const started = Date.now();
    detectDiagramKind(uml(`record a extends b${spaces}x!`));
    detectDiagramKind(uml(`record a${spaces}!`));
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("moves stored Sequence and Gantt ER documents to Class and leaves stored generic ones", () => {
    const source = uml(erSource);
    expect(reclassifyStoredKind("sequence", source)).toBe("class");
    expect(reclassifyStoredKind("gantt", source)).toBe("class");
    expect(normalizeDiagramKind("plantuml", source)).toBe("plantuml");
    expect(normalizeDiagramKind("class", source)).toBe("class");
    expect(redetectDiagramKind("plantuml", source)).toBe("plantuml");
    expect(redetectDiagramKind("sequence", source)).toBe("class");
    expect(redetectDiagramKind("class", source)).toBe("class");
  });

  it("detects ER-free Archimate, Network and Salt documents", () => {
    expect(
      detectDiagramKind(
        uml('!include <archimate/Archimate>\narchimate #Technology "Server" as srv <<technology-node>>'),
      ),
    ).toBe("plantuml");
    expect(detectDiagramKind(uml('nwdiag {\n  network dmz {\n    web01 [address = "10.0.0.1"];\n  }\n}'))).toBe(
      "plantuml",
    );
    expect(detectDiagramKind(uml('salt\n{\n  Login | "MyName"\n  [Cancel] | [  OK  ]\n}'))).toBe("plantuml");
    expect(detectDiagramKind(uml('json J {\n  "a": 1\n}'))).toBe("plantuml");
  });

  it("calls any other non-empty document with no sequence evidence generic", () => {
    expect(detectDiagramKind(uml("title Just a title\nskinparam monochrome true"))).toBe("plantuml");
    expect(detectDiagramKind(uml("!include <awslib/AWSCommon>"))).toBe("plantuml");
    expect(detectDiagramKind(uml("!include shared.iuml"))).toBe("plantuml");
  });

  it("leaves an empty document undetected, as before", () => {
    expect(detectDiagramKind("@startuml\n@enduml")).toBeUndefined();
    expect(detectDiagramKind("@startuml\n' only a comment\n\n@enduml")).toBeUndefined();
    expect(detectDiagramKind("no diagram here")).toBeUndefined();
    expect(detectDiagramKind("")).toBeUndefined();
  });

  it("does not take Sequence diagrams for the generic kind", () => {
    expect(detectDiagramKind("@startuml\nA -> B: hi\n@enduml")).toBe("sequence");
    expect(detectDiagramKind(uml("Alice -> Bob"))).toBe("sequence");
    expect(detectDiagramKind(uml("Alice ->> Bob: async\nBob --> Alice: reply"))).toBe("sequence");
    expect(detectDiagramKind(uml("autonumber\nA -> B: one\nB -> C: two"))).toBe("sequence");
    expect(detectDiagramKind(uml("participant A\nparticipant B"))).toBe("sequence");
    expect(detectDiagramKind(uml("database DB\nqueue Q\nA -> DB: write"))).toBe("sequence");
    expect(detectDiagramKind(uml("entity Gateway\nA -> Gateway: call"))).toBe("sequence");
    expect(detectDiagramKind(uml("actor User\nUser -> System: go\nalt ok\nSystem -> User: yes\nend"))).toBe("sequence");
    expect(detectDiagramKind(uml("clock -> bob: tick"))).toBe("sequence");
    expect(detectDiagramKind(uml("participant clock\nclock -> bob: tick"))).toBe("sequence");
    expect(detectDiagramKind(uml("Alice -o Bob\nBob -x Alice"))).toBe("sequence");
  });

  it("keeps the ten kinds when they also contain generic-looking lines", () => {
    expect(detectDiagramKind(uml("class Order\nobject order1\norder1 --> Order"))).toBe("class");
    expect(detectDiagramKind(uml('component Web\nnode Host\nstorage "Disk"'))).toBe("component");
    expect(detectDiagramKind(uml('state A\n[*] --> A\njson J {\n  "a": 1\n}'))).toBe("state");
    expect(detectDiagramKind(uml("start\n:Work;\nstop"))).toBe("activity");
    expect(detectDiagramKind(uml('Person(u, "User")\nobject x'))).toBe("c4");
    expect(detectDiagramKind(uml("actor User\nusecase Login\nUser --> Login"))).toBe("usecase");
  });

  it("normalises a stored generic kind and moves only decisive stored Sequence documents", () => {
    expect(normalizeDiagramKind("plantuml", "@startjson\n{}\n@endjson")).toBe("plantuml");
    expect(normalizeDiagramKind(undefined, "@startjson\n{}\n@endjson")).toBe("plantuml");
    expect(reclassifyStoredKind("sequence", '@startuml\nrobust "W" as W\n@0\nW is Idle\n@enduml')).toBe("plantuml");
    expect(reclassifyStoredKind("sequence", "@startjson\n{}\n@endjson")).toBe("plantuml");
    expect(reclassifyStoredKind("gantt", "@startjson\n{}\n@endjson")).toBe("plantuml");
    // A Sequence diagram emptied while editing, or with a title only, keeps its tools.
    expect(reclassifyStoredKind("sequence", "@startuml\n@enduml")).toBe("sequence");
    expect(reclassifyStoredKind("sequence", "@startuml\ntitle Draft\n@enduml")).toBe("sequence");
    expect(reclassifyStoredKind("gantt", "@startgantt\n[A] lasts 1 day\n@endgantt")).toBe("gantt");
    expect(reclassifyStoredKind("sequence", "@startuml\nA -> B\n@enduml")).toBe("sequence");
    expect(reclassifyStoredKind("class", '@startuml\nrobust "W" as W\n@enduml')).toBe("class");
  });
});

describe("redetectDiagramKind", () => {
  const titleOnly = "@startuml\ntitle X\n@enduml";
  it("keeps the current kind when the source loses its evidence", () => {
    expect(redetectDiagramKind("sequence", titleOnly)).toBe("sequence");
    expect(redetectDiagramKind("class", "@startuml\nskinparam monochrome true\n@enduml")).toBe("class");
    expect(redetectDiagramKind("sequence", "@startuml\n@enduml")).toBe("sequence");
    expect(redetectDiagramKind("plantuml", titleOnly)).toBe("plantuml");
  });
  it("switches on an editor kind or decisive generic evidence", () => {
    expect(redetectDiagramKind("sequence", "@startuml\nclass A\n@enduml")).toBe("class");
    expect(redetectDiagramKind("sequence", '@startuml\nrobust "W" as W\n@0\nW is Idle\n@enduml')).toBe("plantuml");
    expect(redetectDiagramKind("class", "@startjson\n{}\n@endjson")).toBe("plantuml");
  });
  it("falls back as before without a current kind", () => {
    expect(redetectDiagramKind(undefined, "@startuml\n@enduml")).toBe("gantt");
    expect(redetectDiagramKind(undefined, "@startuml\n@enduml", "state")).toBe("state");
    expect(redetectDiagramKind(undefined, titleOnly)).toBe("plantuml");
  });
});
