import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeStateArrow, parseState, scanStateArrow, tokenizeStateArrow } from "./parser";

const fixtureDirectory = new URL("../../../tests/fixtures/state-svg/", import.meta.url);
const fixtures = readdirSync(fixtureDirectory)
  .filter((name) => name.endsWith(".puml"))
  .sort()
  .map((name) => ({ name, source: readFileSync(new URL(name, fixtureDirectory), "utf8") }));

const doc = (body: string) => parseState(`@startuml\n${body}\n@enduml`);
const ids = (body: string) => doc(body).states.map((item) => item.id);

describe("parseState on the S0 fixtures", () => {
  it("reads the 36 fixture sources", () => expect(fixtures).toHaveLength(36));

  for (const { name, source } of fixtures) {
    it(`parses ${name} without errors, in LF and CRLF`, () => {
      const parsed = parseState(source);
      expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
      const crlf = parseState(source.replaceAll("\n", "\r\n"));
      expect(crlf.states.map((item) => item.id)).toEqual(parsed.states.map((item) => item.id));
      expect(crlf.transitions.map((item) => [item.from, item.to])).toEqual(
        parsed.transitions.map((item) => [item.from, item.to]),
      );
    });
  }

  it("keeps every range inside its source line", () => {
    for (const { source } of fixtures) {
      const parsed = parseState(source);
      for (const transition of parsed.transitions) {
        expect(source.slice(transition.arrowRange.from, transition.arrowRange.to)).toBe(transition.arrow);
        expect(source.slice(transition.sourceRange.from, transition.sourceRange.to)).toContain(transition.arrow);
      }
      for (const state of parsed.states)
        if (state.nameRange) expect(source.slice(state.nameRange.from, state.nameRange.to)).toBe(state.name);
    }
  });
});

describe("states", () => {
  it("reads simple states, labels, aliases and descriptions", () => {
    const parsed = doc(
      'state Idle\nstate "Waiting for review" as Waiting\nstate Done as "All done"\nstate "Quoted"\nIdle : first\nIdle : second\nstate Busy : inline',
    );
    const byId = Object.fromEntries(parsed.states.map((item) => [item.id, item]));
    expect(byId.Idle).toMatchObject({ kind: "state", implicit: false, composite: false });
    expect(byId.Idle?.descriptions.map((item) => item.text)).toEqual(["first", "second"]);
    expect(byId.Waiting).toMatchObject({ name: "Waiting", alias: "Waiting", label: "Waiting for review" });
    expect(byId.Done).toMatchObject({ alias: "Done", label: "All done" });
    expect(byId.Quoted).toMatchObject({ quoted: true });
    expect(byId.Busy?.descriptions).toMatchObject([{ text: "inline", inline: true }]);
    expect(parsed.diagnostics).toEqual([]);
  });

  it("accepts the capitalised keyword, unicode names and a description without a space", () => {
    expect(ids("State S1\nZustände : text\nstate 日本語\ns1: hi")).toEqual(["S1", "Zustände", "日本語", "s1"]);
    expect(doc("state s3: long descr.").states[0]?.descriptions[0]?.text).toBe("long descr.");
  });

  it("creates implicit states in first-use order", () => {
    const parsed = doc("A --> B\nB --> C\nC : text");
    expect(parsed.states.map((item) => [item.id, item.implicit])).toEqual([
      ["A", true],
      ["B", true],
      ["C", true],
    ]);
    expect(parsed.states[0]?.sourceRange).toEqual(parsed.transitions[0]?.sourceRange);
  });

  it("keeps colours, stereotypes and style tokens", () => {
    const parsed = doc("state A #pink <<foo>>\nstate B ##[dashed]blue\nstate C #aliceblue;line:blue;text:blue : text");
    expect(parsed.states[0]).toMatchObject({ kind: "state", stereotype: "foo", style: "#pink" });
    expect(parsed.states[1]).toMatchObject({ style: "##[dashed]blue" });
    expect(parsed.states[2]?.descriptions[0]?.text).toBe("text");
  });

  it("maps pseudo-state stereotypes to kinds", () => {
    const kinds = Object.fromEntries(
      doc(
        "state c <<choice>>\nstate f <<fork>>\nstate j <<join>>\nstate e <<end>>\nstate h <<history>>\nstate h2 <<history*>>\nstate in <<entryPoint>>\nstate out <<exitPoint>>\nstate p <<inputPin>>\nstate q <<expansionOutput>>\nstate r <<sdlreceive>>\nstate s <<start>>",
      ).states.map((item) => [item.id, item.kind]),
    );
    expect(kinds).toEqual({
      c: "choice",
      f: "fork",
      j: "join",
      e: "end",
      h: "history",
      h2: "deepHistory",
      in: "entryPoint",
      out: "exitPoint",
      p: "pin",
      q: "pin",
      r: "other",
      s: "initial",
    });
  });

  it("declares a nested state with a dotted name", () => {
    const parsed = doc("state A.X\nstate B.Z\nX --> Z");
    expect(parsed.states.map((item) => [item.id, item.parentId, item.composite])).toEqual([
      ["A", undefined, true],
      ["X", "A", false],
      ["B", undefined, true],
      ["Z", "B", false],
    ]);
    expect(parsed.states[1]?.qualifier).toBe("A");
    expect(parsed.diagnostics).toEqual([]);
  });
});

describe("scopes and the global name rule", () => {
  it("reads composites with ranges, nesting and [*] per scope", () => {
    const source =
      "@startuml\n[*] --> Outer\nstate Outer {\n  [*] --> Inner\n  state Inner {\n    [*] --> Leaf\n  }\n  Inner --> [*]\n}\nOuter --> [*]\n@enduml";
    const parsed = parseState(source);
    const byId = Object.fromEntries(parsed.states.map((item) => [item.id, item]));
    expect(byId.Outer).toMatchObject({ composite: true, implicit: false });
    expect(source.slice(byId.Outer!.sourceRange.from, byId.Outer!.sourceRange.to)).toMatch(
      /^state Outer \{[\s\S]*\n\}$/,
    );
    expect(source.slice(byId.Outer!.openRange!.from, byId.Outer!.openRange!.to)).toBe("state Outer {");
    expect(source.slice(byId.Outer!.closeRange!.from, byId.Outer!.closeRange!.to)).toBe("}");
    expect(byId.Inner?.parentId).toBe("Outer");
    expect(byId.Leaf?.parentId).toBe("Inner");
    expect(parsed.states.filter((item) => item.synthetic).map((item) => [item.id, item.kind, item.parentId])).toEqual([
      ["top:start", "initial", undefined],
      ["Outer:start", "initial", "Outer"],
      ["Inner:start", "initial", "Inner"],
      ["Outer:end", "final", "Outer"],
      ["top:end", "final", undefined],
    ]);
    expect(parsed.transitions.map((item) => [item.from, item.to, item.scopeId])).toEqual([
      ["top:start", "Outer", undefined],
      ["Outer:start", "Inner", "Outer"],
      ["Inner:start", "Leaf", "Inner"],
      ["Inner", "Outer:end", "Outer"],
      ["Outer", "top:end", undefined],
    ]);
  });

  it("resolves a simple name to the state that exists anywhere (no shadowing)", () => {
    const parsed = parseState(readFileSync(new URL("30-child-from-outside.puml", fixtureDirectory), "utf8"));
    expect(parsed.states.filter((item) => item.id === "Child")).toHaveLength(1);
    expect(parsed.states.find((item) => item.id === "Child")?.parentId).toBe("Parent");
    const implicit = doc("state Parent {\n  Fresh --> Fresh2\n}\nFresh --> Elsewhere");
    expect(implicit.states.filter((item) => item.id === "Fresh")).toHaveLength(1);
    expect(implicit.states.find((item) => item.id === "Fresh")?.parentId).toBe("Parent");
    expect(implicit.states.find((item) => item.id === "Elsewhere")?.parentId).toBeUndefined();
  });

  it("gives one state for a name declared in two composites and warns about it", () => {
    const parsed = parseState(readFileSync(new URL("29-same-name-scopes.puml", fixtureDirectory), "utf8"));
    expect(parsed.states.filter((item) => item.id === "Shared")).toHaveLength(1);
    expect(parsed.states.find((item) => item.id === "Shared")?.parentId).toBe("P1");
    expect(parsed.states.find((item) => item.id === "Shared")?.duplicates).toHaveLength(1);
    expect(parsed.diagnostics.map((item) => [item.severity, item.code])).toEqual([
      ["warning", "duplicate-declaration"],
    ]);
    expect(parsed.transitions.find((item) => item.from === "P2:start")?.to).toBe("Shared");
  });

  it("moves an earlier implicit state into the composite that declares it later", () => {
    const parsed = parseState(readFileSync(new URL("36-late-declaration.puml", fixtureDirectory), "utf8"));
    const late = parsed.states.find((item) => item.id === "Late");
    expect(late).toMatchObject({ parentId: "Box", implicit: false });
    expect(parsed.states.filter((item) => item.id === "Late")).toHaveLength(1);
  });

  it("creates an implicit state only when none exists anywhere", () => {
    const parsed = doc("state Box {\n  state Known\n}\nKnown --> Other\nOther --> Known");
    expect(parsed.states.map((item) => [item.id, item.parentId])).toEqual([
      ["Box", undefined],
      ["Known", "Box"],
      ["Other", undefined],
    ]);
  });

  it("gives [*] a node per scope and per region", () => {
    const parsed = doc("state Active {\n  [*] -> A\n  --\n  [*] -> B\n  ||\n  [*] -> C\n}");
    expect(parsed.states.filter((item) => item.synthetic).map((item) => [item.id, item.regionIndex])).toEqual([
      ["Active:start", 0],
      ["Active:1:start", 1],
      ["Active:2:start", 2],
    ]);
  });
});

describe("regions", () => {
  it("numbers regions and tags the children of composites that have separators", () => {
    const parsed = parseState(readFileSync(new URL("35-regions-three.puml", fixtureDirectory), "utf8"));
    expect(parsed.regions.map((item) => [item.parentId, item.index])).toEqual([
      ["Active", 1],
      ["Active", 2],
    ]);
    const regionOf = (id: string) => parsed.states.find((item) => item.id === id)?.regionIndex;
    expect(parsed.states.filter((item) => item.parentId === "Active").map((item) => item.regionIndex)).toEqual(
      expect.arrayContaining([0, 1, 2]),
    );
    expect(regionOf("Active")).toBeUndefined();
  });

  it("records the separator style and leaves children of plain composites untagged", () => {
    const parsed = doc("state A {\n  state X\n  ||\n  state Y\n}\nstate B {\n  state Z\n}");
    expect(parsed.regions).toMatchObject([{ parentId: "A", index: 1, separator: "||" }]);
    expect(parsed.states.find((item) => item.id === "X")?.regionIndex).toBe(0);
    expect(parsed.states.find((item) => item.id === "Y")?.regionIndex).toBe(1);
    expect(parsed.states.find((item) => item.id === "Z")?.regionIndex).toBeUndefined();
  });
});

describe("pseudo-states", () => {
  it("reads history targets, with and without an owner", () => {
    const parsed = doc("state Comp {\n  [H] --> A\n  state A\n  [H*] --> A\n}\nOther --> Comp[H]\nOther2 --> Comp[H*]");
    const synthetic = parsed.states.filter((item) => item.synthetic).map((item) => [item.id, item.kind, item.parentId]);
    expect(synthetic).toEqual([
      ["Comp:history", "history", "Comp"],
      ["Comp:deepHistory", "deepHistory", "Comp"],
    ]);
    expect(parsed.transitions.map((item) => item.to)).toEqual(["A", "A", "Comp:history", "Comp:deepHistory"]);
  });

  it("reads fork and join transitions", () => {
    const parsed = doc("state f <<fork>>\nstate j <<join>>\n[*] --> f\nf --> P\nP --> j\nj --> [*]");
    expect(parsed.states.filter((item) => !item.synthetic).map((item) => [item.id, item.kind])).toEqual([
      ["f", "fork"],
      ["j", "join"],
      ["P", "state"],
    ]);
    expect(parsed.diagnostics).toEqual([]);
  });
});

describe("transitions and arrows", () => {
  it("reads labels, directions, colours and styles, keeping the arrow as written", () => {
    const parsed = doc(
      "A --> B : evt [guard] / action\nA -> B\nA -left-> B\nA -[#red,dashed]-> B\nA -up[#red,bold]-> B\nA ..> B\nA -[hidden]-> B",
    );
    expect(parsed.transitions.map((item) => item.arrow)).toEqual([
      "-->",
      "->",
      "-left->",
      "-[#red,dashed]->",
      "-up[#red,bold]->",
      "..>",
      "-[hidden]->",
    ]);
    expect(parsed.transitions[0]?.label).toBe("evt [guard] / action");
    expect(parsed.transitions[2]).toMatchObject({ direction: "left" });
    expect(parsed.transitions[3]).toMatchObject({ color: "#red", lineStyle: "dashed" });
    expect(parsed.transitions[4]).toMatchObject({ direction: "up", color: "#red", lineStyle: "bold" });
    expect(parsed.transitions[5]).toMatchObject({ lineStyle: "dotted" });
    expect(parsed.transitions[6]).toMatchObject({ lineStyle: "hidden" });
  });

  it("treats a left-pointing arrow as running from the right endpoint", () => {
    const parsed = doc("Opened <-- Closed : open");
    expect(parsed.transitions[0]).toMatchObject({ from: "Closed", to: "Opened" });
    const source = "@startuml\nOpened <-- Closed\n@enduml";
    const transition = parseState(source).transitions[0]!;
    expect(source.slice(transition.fromRange.from, transition.fromRange.to)).toBe("Closed");
  });

  it("reads arrows without spaces and with heads", () => {
    const parsed = doc("b--> [*]\na x-> d\ne ->o f\ng x->o h\nstate a\na -> b : ->");
    expect(parsed.transitions.map((item) => [item.from, item.arrow, item.to])).toEqual([
      ["b", "-->", "top:end"],
      ["a", "x->", "d"],
      ["e", "->o", "f"],
      ["g", "x->o", "h"],
      ["a", "->", "b"],
    ]);
    expect(parsed.transitions[4]?.label).toBe("->");
  });

  it("scans arrows without regular expressions and rejects things that are not arrows", () => {
    expect(scanStateArrow("A --> B", 2)).toBe(5);
    expect(scanStateArrow("A -[#a,b]-> B", 2)).toBe(11);
    expect(scanStateArrow("A -- B", 2)).toBe(-1);
    expect(scanStateArrow("A - B", 2)).toBe(-1);
    expect(scanStateArrow("A ---------------------------------------------------------- B", 2)).toBe(-1);
    expect(scanStateArrow(`A ${"-".repeat(50_000)}> B`, 2)).toBe(50_004 - 1);
    expect(analyzeStateArrow("-left[#yellow]->")).toMatchObject({ direction: "left", color: "#yellow" });
    expect(tokenizeStateArrow("-up->").map((item) => item.type)).toEqual(["dash", "word", "dash", "other"]);
  });

  it("reports [*] on both sides of one line", () => {
    expect(doc("[*] --> [*]").diagnostics.map((item) => item.code)).toEqual(["initial-and-final"]);
  });

  it("warns about a fork with no outgoing transition", () => {
    const parsed = doc("state f <<fork>>\nA --> f");
    expect(parsed.diagnostics).toMatchObject([{ severity: "warning", code: "fork-without-outgoing" }]);
  });
});

describe("notes and settings", () => {
  it("reads attached notes, one-line and block", () => {
    const source =
      "@startuml\nActive --> Inactive\nnote left of Active : this is a short\\nnote\nnote right of Inactive #pink\n  several\n  lines\nend note\n@enduml";
    const parsed = parseState(source);
    expect(parsed.notes).toMatchObject([
      { placement: "left", targetId: "Active", block: false, text: "this is a short\\nnote" },
      { placement: "right", targetId: "Inactive", block: true, text: "several\nlines", color: "#pink" },
    ]);
    expect(source.slice(parsed.notes[1]!.sourceRange.from, parsed.notes[1]!.sourceRange.to)).toMatch(
      /^note right of Inactive #pink\n {2}several\n {2}lines\nend note$/,
    );
    expect(parsed.unknown).toEqual([]);
  });

  it("keeps floating notes and notes on links as written", () => {
    const parsed = doc('state A\nnote "floating" as N1\nnote on link\n  text\nend note\nnote as N2\n  body\nend note');
    expect(parsed.notes).toEqual([]);
    expect(parsed.unknown.map((item) => item.text)).toEqual([
      'note "floating" as N1',
      "note on link\n  text\nend note",
      "note as N2\n  body\nend note",
    ]);
  });

  it("reports a note without end note", () => {
    expect(doc("state A\nnote right of A\nunfinished").diagnostics.map((item) => item.code)).toContain(
      "unterminated-note",
    );
  });

  it("reads settings with their ranges", () => {
    const source = "@startuml\nleft to right direction\nhide empty description\ntitle My states\n@enduml";
    const parsed = parseState(source);
    expect(parsed.settings).toMatchObject({
      direction: "left-to-right",
      hideEmptyDescription: true,
      title: "My states",
    });
    expect(source.slice(parsed.settings.titleRange!.from, parsed.settings.titleRange!.to)).toBe("title My states");
    expect(doc("title\n  Many\n  lines\nend title").settings.title).toBe("Many\nlines");
  });
});

describe("preserved constructs", () => {
  it("keeps styles, skinparam, scale, legend, json and unknown blocks in unknown", () => {
    const parsed = doc(
      [
        "scale 350 width",
        "skinparam backgroundColor LightYellow",
        "skinparam state {",
        "  BackgroundColor Peru",
        "}",
        "<style>",
        "stateDiagram {",
        "  LineColor Blue",
        "}",
        "</style>",
        "legend right",
        "  text",
        "end legend",
        "json J {",
        '  "a": "b"',
        "}",
        "frame F {",
        "  state inside",
        "}",
        "state A",
        "mainframe title",
        "hide stereotype",
      ].join("\n"),
    );
    expect(parsed.unknown.map((item) => item.text.split("\n")[0])).toEqual([
      "scale 350 width",
      "skinparam backgroundColor LightYellow",
      "skinparam state {",
      "<style>",
      "legend right",
      "json J {",
      "frame F {",
      "mainframe title",
      "hide stereotype",
    ]);
    expect(parsed.states.map((item) => item.id)).toEqual(["A"]);
    expect(parsed.diagnostics).toEqual([]);
  });

  it("skips comments and blank lines without listing them", () => {
    const parsed = doc("' comment\n\nstate A");
    expect(parsed.unknown).toEqual([]);
  });

  it("lists preprocessor lines and protects !if and !procedure regions", () => {
    const source =
      "@startuml\n!theme cerulean\n!if (1 == 1)\nstate Hidden\n!endif\n!procedure Make()\nstate InProc\n!endprocedure\nstate Free\n@enduml";
    const parsed = parseState(source);
    expect(parsed.states.map((item) => item.id)).toEqual(["Hidden", "Free"]);
    expect(parsed.unknown.map((item) => item.text)).toEqual([
      "!theme cerulean",
      "!if (1 == 1)",
      "!endif",
      "!procedure Make()",
      "state InProc",
      "!endprocedure",
    ]);
    expect(parsed.protectedRanges.map((range) => source.slice(range.from, range.to))).toEqual([
      "!if (1 == 1)\nstate Hidden\n!endif",
      "!procedure Make()\nstate InProc\n!endprocedure",
    ]);
    expect(parseState("@startuml\n!include other.puml\n@enduml").hasInclude).toBe(true);
  });
});

describe("diagnostics", () => {
  it("reports missing @startuml and @enduml", () => {
    expect(parseState("state A").diagnostics.map((item) => item.code)).toEqual(["missing-startuml", "missing-enduml"]);
    expect(parseState("").diagnostics).toEqual([]);
  });

  it("reports an unclosed brace and an unexpected closing brace", () => {
    expect(doc("state A {\n  state B").diagnostics.map((item) => item.code)).toEqual(["unterminated-state"]);
    expect(doc("state A\n}").diagnostics.map((item) => item.code)).toEqual(["unexpected-state-end"]);
  });

  it("reports a duplicate alias", () => {
    expect(doc('state "One" as X\nstate "Two" as X').diagnostics.map((item) => item.code)).toEqual(["duplicate-alias"]);
  });

  it("caches the last result and rejects oversized sources", () => {
    const source = "@startuml\nstate A\n@enduml";
    expect(parseState(source)).toBe(parseState(source));
    expect(() => parseState("x".repeat(100_001))).toThrow(RangeError);
  });

  it("handles CRLF with the same ranges semantics", () => {
    const lf = "@startuml\nstate A {\n  state B\n}\nA --> B : go\n@enduml";
    const crlf = lf.replaceAll("\n", "\r\n");
    const parsed = parseState(crlf);
    expect(crlf.slice(parsed.states[0]!.sourceRange.from, parsed.states[0]!.sourceRange.to)).toBe(
      "state A {\r\n  state B\r\n}",
    );
    expect(crlf.slice(parsed.transitions[0]!.sourceRange.from, parsed.transitions[0]!.sourceRange.to)).toBe(
      "A --> B : go",
    );
    expect(parsed.transitions[0]?.label).toBe("go");
  });
});
