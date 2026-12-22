import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { describe, expect, it } from "vitest";
import { generics, plantMember } from "./class-members";
import { convertMermaid } from "./mermaid-converter";

function convert(body: string, header = "classDiagram") {
  const result = convertMermaid(`${header}\n${body}`);
  if (!("source" in result) || result.kind !== "class") throw new Error(`not converted: ${JSON.stringify(result)}`);
  const document = parseClassDiagram(result.source);
  expect(document.diagnostics).toEqual([]);
  const lines = result.source.trimEnd().split("\n");
  expect([lines[0], lines.at(-1)]).toEqual(["@startuml", "@enduml"]);
  return { ...result, document, body: lines.slice(1, -1).join("\n") };
}

describe("class conversion", () => {
  it("converts classes, both member forms and relationships", () => {
    const { body, dropped } = convert(`  Animal <|-- Duck
  Animal : +int age
  Animal: +isMammal()
  class Duck{
    +String beakColor
    +swim()
  }
  class Empty { }
  class One { -int x }`);
    expect(body).toBe(`class Animal {
  +int age
  +isMammal()
}
class Duck {
  +String beakColor
  +swim()
}
class Empty
class One {
  -int x
}
Animal <|-- Duck`);
    expect(dropped).toEqual([]);
  });

  it.each([
    ["A <|-- B", "A <|-- B"],
    ["A --|> B", "A --|> B"],
    ["A *-- B", "A *-- B"],
    ["A --* B", "A --* B"],
    ["A o-- B", "A o-- B"],
    ["A --o B", "A --o B"],
    ["A --> B", "A --> B"],
    ["A <-- B", "A <-- B"],
    ["A -- B", "A -- B"],
    ["A ..> B", "A ..> B"],
    ["A <|.. B", "A <|.. B"],
    ["A .. B", "A .. B"],
    ["A <|--|> B", "A <|--|> B"],
    ["A<|--B", "A <|-- B"],
    ['A "1" --> "0..*" B : has : many', 'A "1" --> "0..*" B : has : many'],
    ['A"1"-->"*"B:x', 'A "1" --> "*" B : x'],
    ["A~T~ --> B", "A --> B"],
  ])("converts the relationship %s", (mermaid, plant) => {
    const { body, document, dropped } = convert(mermaid);
    expect(body).toBe(`class A\nclass B\n${plant}`);
    expect(document.relationships).toHaveLength(1);
    expect(dropped).toEqual([]);
  });

  it("turns interface, abstract and enumeration annotations into PlantUML kinds and keeps the others", () => {
    const { body } = convert(`class Shape <<interface>>
class Base
<<Abstract>> Base
class Color{
  <<enumeration>>
  RED
}
class Api {
  <<Service>>
}`);
    expect(body).toBe("interface Shape\nabstract class Base\nenum Color {\n  RED\n}\nclass Api <<Service>>");
  });

  it("keeps generics and labels", () => {
    const { body } = convert(
      'class Square~Shape~["My square"]{\n List~int~ position\n}\nclass Dict~K, List~V~~\nSquare --> Dict',
    );
    expect(body).toBe(
      'class "My square" as Square<Shape> {\n  List<int> position\n}\nclass Dict<K, List<V>>\nSquare --> Dict',
    );
  });

  it("aliases names PlantUML would read as a package or an arrow", () => {
    const { body, document } = convert(
      "class `Car Class!`\nclass Foo-bar\nclass Foo_bar\n`Car Class!` --> Foo-bar\na.b --> 1st",
    );
    expect(body).toBe(`class "Car Class!" as Car_Class
class "Foo-bar" as Foo_bar
class "Foo_bar" as Foo_bar_2
class "a.b" as a_b
class "1st" as C_1st
Car_Class --> Foo_bar
a_b --> C_1st`);
    expect(document.entities).toHaveLength(5);
  });

  it("quotes relationship ends that start like another statement", () => {
    const { body, document } = convert('Node --> HeaderRow\nnote for Node "x"');
    expect(body).toBe('class Node\nclass HeaderRow\n"Node" --> "HeaderRow"\nnote right of "Node" : x');
    expect(document.entities.map((entity) => entity.kind)).toEqual(["class", "class"]);
    expect(document.relationships).toHaveLength(1);
  });

  it("nests namespaces written with dots and blocks, wherever their classes are first mentioned", () => {
    const { body, dropped } = convert(`Lead --> Dev
namespace Company.Eng["Engineering"] {
  class Dev
}
namespace Company {
  namespace Ops {
    class Lead
  }
  class Company
}`);
    expect(body).toBe(`package "Company" as Company_2 {
  package "Engineering" as Eng {
    class Dev
  }
  package Ops {
    class Lead
  }
  class Company
}
Lead --> Dev`);
    expect(dropped).toEqual([]);
  });

  it("converts notes, and lollipops from either side", () => {
    const { body, dropped } = convert('note "a<br>b"\nnote for A "say it"\nbar ()-- A\nA --() my-if');
    expect(body).toBe('class A\nnote "a\\nb" as Note1\nnote right of A : say it\nA --() bar\nA --() my_if');
    expect(dropped).toEqual(['The lollipop interface "my-if" is written as my_if.']);
  });

  it("keeps comments with the statement they precede", () => {
    const { body } = convert("%% first\nA --> B\n%% about C\nclass C {\n  %% inside\n  +x()\n}\n%% last");
    expect(body).toBe("class A\nclass B\n' about C\nclass C {\n  ' inside\n  +x()\n}\n' first\nA --> B\n' last");
  });

  it("carries the title and direction, and reports what has no equivalent", () => {
    const { body, dropped } = convert(
      `direction RL
class A:::big
style A fill:#f9f
classDef big fill:#f00
click A href "https://example.com"
accDescr {
  about this
}
what is this
}`,
      "---\ntitle: Shop\nconfig:\n  theme: dark\n---\nclassDiagram-v2",
    );
    expect(body).toBe("title Shop\nleft to right direction\nclass A");
    expect(dropped).toEqual([
      "Front matter or directives left out: config.",
      expect.stringMatching(/^Line 7: "direction RL"/),
      expect.stringMatching(/^Line 11: "click A/),
      expect.stringMatching(/^Line 12: "accDescr/),
      expect.stringMatching(/^Line 15: "what is this" was not recognised/),
      expect.stringMatching(/^Line 16: "}" closes a block/),
      "Lines 8, 9, 10: styles and colours were left out",
    ]);
  });

  it("closes blocks that were left open and says so", () => {
    const { body, dropped } = convert("namespace N {\nclass A {\n+x()");
    expect(body).toBe("package N {\n  class A {\n    +x()\n  }\n}");
    expect(dropped).toEqual([expect.stringContaining("never closed")]);
  });

  it("stays fast on long hostile lines", () => {
    const long = 1990;
    const lines = [
      " ".repeat(long),
      "~".repeat(long),
      "a-".repeat(long / 2),
      '"'.repeat(long),
      "note for ".padEnd(long, " x"),
    ];
    const started = performance.now();
    convert(lines.flatMap((line) => [line, `class ${line}`, `A ${line}`]).join("\n"));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("class members", () => {
  it.each([
    ["+deposit(amount) bool", "+deposit(amount) : bool"],
    ["+deposit(amount) : bool", "+deposit(amount) : bool"],
    ["+make()$ Duck", "{static} +make() : Duck"],
    ["make() Duck$", "{static} make() : Duck"],
    ["#run()*", "{abstract} #run()"],
    ["String id$", "{static} String id"],
    ["~List~int~ xs", "~List<int> xs"],
    ["-id : int", "-id : int"],
    ["a ~ b", "a ~ b"],
    ["__init__(self)", "{method} __init__(self)"],
    ["__slots__", "{field} __slots__"],
    ["+__slots__", "+__slots__"],
    ["start", "{field} start"],
    ["split(x) List~T~", "{method} split(x) : List<T>"],
    ["started", "started"],
    ["start_time", "start_time"],
  ])("converts %s", (mermaid, plant) => {
    expect(plantMember(mermaid)).toBe(plant);
  });

  it("nests generics and leaves unbalanced tildes alone", () => {
    expect(generics("Map~string, List~int~~ m")).toBe("Map<string, List<int>> m");
    expect(generics("a~b")).toBe("a~b");
  });
});
