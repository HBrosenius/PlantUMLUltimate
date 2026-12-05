import { describe, expect, it } from "vitest";
import { c4Diagnostics } from "./diagnostics";
import { procedureDeclaredAliases } from "./procedures";

const HEADER = "@startuml\n!include <C4/C4_Container>\n";
const undeclared = (source: string) =>
  c4Diagnostics(source)
    .filter((item) => item.message.includes("isn't declared"))
    .map((item) => item.message.split(" ")[0]);

describe("aliases declared through procedures", () => {
  it("accepts an alias declared by calling a procedure that wraps an element macro", () => {
    const source = `${HEADER}!procedure Svc($a, $l)\nContainer($a, $l, "Java")\n!endprocedure\nSvc(procA, "From procedure")\nContainer(plain, "Plain")\nRel(procA, plain, "calls")\n@enduml`;
    expect(undeclared(source)).toEqual([]);
  });

  it("handles unquoted procedures and functions", () => {
    const source = `${HEADER}!unquoted procedure Svc($a)\nContainer($a, "x")\n!endprocedure\n!function Box($a)\nSystem($a, "y")\n!endfunction\nSvc(one)\nBox(two)\nRel(one, two, "r")\n@enduml`;
    expect(undeclared(source)).toEqual([]);
  });

  it("still warns about an alias nothing declares, with and without procedures", () => {
    const plain = `${HEADER}Person(user, "User")\nRel(user, ghost, "Uses")\n@enduml`;
    expect(undeclared(plain)).toEqual(["ghost"]);
    const withProcedure = `${HEADER}!procedure Svc($a)\nContainer($a, "x")\n!endprocedure\nSvc(one)\nRel(one, ghost, "r")\n@enduml`;
    expect(undeclared(withProcedure)).toEqual(["ghost"]);
  });

  it("follows procedures that call other procedures, and several procedures", () => {
    const source = `${HEADER}!procedure Inner($a)\nComponent($a, "c")\n!endprocedure\n!procedure Outer($a, $b)\nInner($a)\n!endprocedure\n!procedure Note2($t)\nnote right: $t\n!endprocedure\nOuter(x, y)\nRel(x, y, "r")\nRel(x, ghost, "r")\n@enduml`;
    expect(undeclared(source)).toEqual(["ghost"]);
  });

  it("does not treat arguments of a procedure that declares no elements as declared", () => {
    const source = `${HEADER}!procedure Tag($a)\nnote right: $a\n!endprocedure\nTag(ghost)\nPerson(user, "U")\nRel(user, ghost, "r")\n@enduml`;
    expect(undeclared(source)).toEqual(["ghost"]);
  });

  it("ignores quoted, nested and non-identifier arguments", () => {
    const source = `${HEADER}!procedure Svc($a, $l)\nContainer($a, $l)\n!endprocedure\nSvc(one, "ghost, two")\nSvc(f(three), $x)\nRel(one, ghost, "r")\nRel(one, two, "r")\n@enduml`;
    expect(procedureDeclaredAliases(source)).toEqual(new Set(["one"]));
    expect(undeclared(source)).toEqual(["ghost", "two"]);
  });

  it("stays linear on adversarial input", () => {
    const started = Date.now();
    const many = Array.from({ length: 20_000 }, (_, at) => `!procedure P${at}($a)\nP${at + 1}($a)\n!endprocedure`).join(
      "\n",
    );
    procedureDeclaredAliases(`${HEADER}${many}\nContainer(a, "b")\n@enduml`);
    procedureDeclaredAliases(
      `${HEADER}!procedure P($a)\nContainer($a)\n!endprocedure\nP(${"a(".repeat(50_000)}\n@enduml`,
    );
    procedureDeclaredAliases(
      `${HEADER}!procedure P($a)\nContainer($a)\n!endprocedure\n${"P(a,".repeat(50_000)}\n@enduml`,
    );
    procedureDeclaredAliases(`!procedure ${"a".repeat(100_000)}\n${"(".repeat(100_000)}`);
    c4Diagnostics(
      `${HEADER}!procedure P($a)\nContainer($a)\n!endprocedure\n${"P(a)\nRel(a, b)\n".repeat(20_000)}@enduml`,
    );
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
