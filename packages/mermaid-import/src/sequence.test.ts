import { sequenceDiagnostics, parseSequence } from "@plantuml-studio/diagram-sequence";
import { describe, expect, it } from "vitest";
import { convertMermaid } from "./mermaid-converter";

function sequence(text: string) {
  const result = convertMermaid(text);
  if (!("source" in result) || result.kind !== "sequence") throw new Error(`not converted: ${JSON.stringify(result)}`);
  expect(result.source.startsWith("@startuml\n")).toBe(true);
  expect(result.source.endsWith("@enduml\n")).toBe(true);
  expect(sequenceDiagnostics(result.source).filter((item) => item.severity === "error")).toEqual([]);
  return result;
}

describe("sequence conversion", () => {
  it("converts participants, aliases and the arrow set", () => {
    const { source, dropped } = sequence(`sequenceDiagram
    participant A as Alice
    actor B as Bob the Builder
    A->>B: one
    A-->>B: two
    A-xB: three
    A--xB: four
    A-)B: five
    A--)B: six
    B<<->>A: both
    B<<-->>A: both dotted`);
    expect(source).toBe(`@startuml
participant A as "Alice"
actor B as "Bob the Builder"
A -> B : one
A --> B : two
A ->x B : three
A -->x B : four
A ->> B : five
A -->> B : six
B <-> A : both
B <--> A : both dotted
@enduml
`);
    expect(dropped).toEqual([]);
  });

  it("reports the headless arrows once, with every line", () => {
    const { source, dropped } = sequence("sequenceDiagram\nA->B: x\nA-->B: y");
    expect(source).toContain("A -> B : x\nA --> B : y");
    expect(dropped).toEqual([expect.stringMatching(/^Lines 2, 3: /)]);
  });

  it("turns + and - suffixes and activate lines into activations of the right participant", () => {
    const { source } = sequence(`sequenceDiagram
    Alice->>+John: Hello
    Alice->>+John: Hello again
    John-->>-Alice: Great
    John-->>-Alice: Done
    activate Alice
    deactivate Alice`);
    expect(source).toBe(`@startuml
Alice -> John : Hello
activate John
Alice -> John : Hello again
activate John
John --> Alice : Great
deactivate John
John --> Alice : Done
deactivate John
activate Alice
deactivate Alice
@enduml
`);
    expect(parseSequence(source).activations.length).toBeGreaterThan(0);
  });

  it("converts notes", () => {
    const { source } = sequence(`sequenceDiagram
    A->>B: hi
    Note left of A: left text
    Note right of B: right text
    Note over A,B: both<br/>lines`);
    expect(source).toContain("note left of A : left text");
    expect(source).toContain("note right of B : right text");
    expect(source).toContain("note over A, B : both\\nlines");
  });

  it("converts loop, alt, else, opt, par, and, critical, option, break and closes them with end", () => {
    const { source } = sequence(`sequenceDiagram
    loop Every minute
      A->>B: ping
    end
    alt ok
      A->>B: yes
    else not ok
      A->>B: no
    end
    opt maybe
      A->>B: sometimes
    end
    par to Bob
      A->>B: x
    and to Carol
      A->>C: y
    end
    critical Connect
      A->>B: connect
    option Timeout
      A->>B: log
    end
    break failed
      A->>B: stop
    end`);
    expect(source).toContain("loop Every minute\nA -> B : ping\nend");
    expect(source).toContain("alt ok\nA -> B : yes\nelse not ok\nA -> B : no\nend");
    expect(source).toContain("par to Bob\nA -> B : x\nelse to Carol\nA -> C : y\nend");
    expect(source).toContain("critical Connect\nA -> B : connect\nelse Timeout\nA -> B : log\nend");
    expect(source).toContain("break failed");
    const parsed = parseSequence(source);
    expect(parsed.fragments.map((fragment) => fragment.kind)).toEqual(
      expect.arrayContaining(["loop", "alt", "opt", "par", "critical", "break"]),
    );
  });

  it("keeps the contents of a rect block and reports the background", () => {
    const { source, dropped } = sequence(`sequenceDiagram
    rect rgb(200, 150, 255)
      A->>B: inside
    end
    B->>A: after`);
    expect(source).toBe("@startuml\nA -> B : inside\nB -> A : after\n@enduml\n");
    expect(dropped).toEqual([expect.stringContaining("Line 2")]);
  });

  it("supports autonumber, a title and front matter title", () => {
    expect(sequence("sequenceDiagram\ntitle: Login flow\nautonumber\nA->>B: x").source).toBe(
      "@startuml\ntitle Login flow\nautonumber\nA -> B : x\n@enduml\n",
    );
    expect(
      sequence("---\ntitle: From front matter\nconfig:\n  theme: dark\n---\nsequenceDiagram\nA->>B: x").source,
    ).toContain("title From front matter");
    expect(sequence("sequenceDiagram\nautonumber 10 5\nA->>B: x\nautonumber off").source).toContain("autonumber 10 5");
  });

  it("gives ids PlantUML cannot use a safe name and keeps the text as the label", () => {
    const { source } = sequence(`sequenceDiagram
    participant end as The End
    participant API Gateway
    API Gateway->>end: call`);
    expect(source).toContain('participant P_end as "The End"');
    expect(source).toContain('participant P_API_Gateway as "API Gateway"');
    expect(source).toContain("P_API_Gateway -> P_end : call");
  });

  it("maps participant types from the @{ } form and reports unknown types", () => {
    const { source, dropped } = sequence(`sequenceDiagram
    participant DB@{ "type" : "database" }
    participant Q@{ "type": "queue" } as Jobs
    participant X@{ "type": "weird" }
    DB->>Q: go`);
    expect(source).toContain('database DB\nqueue Q as "Jobs"\nparticipant X');
    expect(dropped).toEqual([expect.stringContaining("weird")]);
  });

  it("converts boxes and reports their colour", () => {
    const { source, dropped } = sequence(`sequenceDiagram
    box rgb(33,66,99) Team
      participant A
      participant B
    end
    A->>B: x`);
    expect(source).toContain('box "Team"\nparticipant A\nparticipant B\nend box');
    expect(dropped).toEqual([expect.stringContaining("box colour")]);
  });

  it("reports what it cannot carry over, with line numbers, and never drops silently", () => {
    const { source, dropped } = sequence(`sequenceDiagram
    %%{init: {"theme": "dark"}}%%
    participant A
    link A: Dashboard @ https://example.com
    this is not mermaid
    A->>B: ok
    end
    create participant C
    A->>C: new`);
    expect(source).not.toContain("this is not mermaid");
    expect(dropped.join("\n")).toContain("Line 2");
    expect(dropped.join("\n")).toContain("Line 4");
    expect(dropped.join("\n")).toContain("Line 5");
    expect(dropped.join("\n")).toContain("Line 7");
    expect(dropped.join("\n")).toContain("Line 8");
  });

  it("closes blocks that were never closed", () => {
    const { source, dropped } = sequence("sequenceDiagram\nloop forever\nA->>B: x");
    expect(source).toContain("loop forever\nA -> B : x\nend\n@enduml");
    expect(dropped[0]).toContain("never closed");
  });

  it("keeps comments as PlantUML comments and escapes quotes", () => {
    const { source } = sequence('sequenceDiagram\n%% remember\nparticipant A as "Quoted"\nA->>A: say "hi"');
    expect(source).toContain("' remember");
    expect(source).toContain("A -> A : say 'hi'");
    expect(source).toContain("participant A as \"'Quoted'\"");
  });

  it("converts a realistic login example end to end", () => {
    const { source, dropped } = sequence(`%% Login flow
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web App
    participant S as Auth Service
    U->>W: Open login page
    W->>+S: POST /login
    alt valid credentials
        S-->>W: 200 token
    else invalid
        S-->>-W: 401
        Note over W: Show error
    end
    W-->>U: Result`);
    expect(dropped).toEqual([]);
    expect(source).toContain('actor U as "User"');
    expect(source).toContain("activate S");
    expect(source).toContain("deactivate S");
  });
});
