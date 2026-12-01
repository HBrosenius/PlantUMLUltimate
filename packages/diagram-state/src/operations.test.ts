import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  collectStateSymbolOccurrences,
  deleteNote,
  deleteState,
  deleteTransition,
  addRegion,
  insertHistoryTransition,
  insertNote,
  insertState,
  insertTransition,
  makeComposite,
  moveStateToScope,
  parseState,
  removeRegion,
  renameState,
  reverseTransition,
  rewriteStateArrow,
  setStateDescription,
  setStateSettings,
  updateNote,
  updateState,
  updateTransition,
  type StateDocument,
} from "./index";

const crlf = (text: string) => text.replaceAll("\n", "\r\n");

/** Runs an operation on the LF and the CRLF form of a source; both must give the expected text. */
function check(source: string, run: (source: string, document: StateDocument) => string, expected: string) {
  expect(run(source, parseState(source))).toBe(expected);
  expect(run(crlf(source), parseState(crlf(source)))).toBe(crlf(expected));
}

const state = (document: StateDocument, id: string) => document.states.find((item) => item.id === id)!;

const BASE = `@startuml
state Idle
state "Waiting for review" as Waiting
[*] --> Idle
Idle --> Waiting : submit
Waiting --> Done
note right of Idle : hello
@enduml`;

const COMPOSITE = `@startuml
state Outer {
  state A
  state B
  A --> B
}
state C
C --> A
@enduml`;

describe("no-op edits", () => {
  it("return the source unchanged", () => {
    for (const source of [BASE, COMPOSITE, crlf(BASE)]) {
      const document = parseState(source);
      const first = document.states.find((item) => !item.synthetic && !item.parentId)!;
      expect(updateState(source, document, first, {})).toBe(source);
      expect(updateTransition(source, document, document.transitions[1]!, {})).toBe(source);
      expect(renameState(source, document, first, first.id)).toBe(source);
      expect(setStateSettings(source, document, {})).toBe(source);
      expect(moveStateToScope(source, document, first, undefined)).toBe(source);
      expect(setStateDescription(source, document, first, "")).toBe(source);
    }
  });
});

describe("insertState", () => {
  it("adds a declaration before @enduml, with a label, a kind and a description", () => {
    check(
      BASE,
      (s, d) => insertState(s, d, { name: "Review", label: "In review", description: "waits" }),
      BASE.replace("@enduml", 'state "In review" as Review\nReview : waits\n@enduml'),
    );
    check(
      BASE,
      (s, d) => insertState(s, d, { name: "pick", kind: "choice" }),
      BASE.replace("@enduml", "state pick <<choice>>\n@enduml"),
    );
  });

  it("adds inside a composite with the right indent", () => {
    check(
      COMPOSITE,
      (s, d) => insertState(s, d, { name: "D" }, "Outer"),
      COMPOSITE.replace("  A --> B\n}", "  A --> B\n  state D\n}"),
    );
  });

  it("appends to a source with no @enduml and no trailing newline", () => {
    expect(insertState("@startuml\nstate A", parseState("@startuml\nstate A"), { name: "B" })).toBe(
      "@startuml\nstate A\nstate B\n",
    );
  });

  it("declares a name that is only used implicitly, and refuses a duplicate", () => {
    const source = "@startuml\nA --> B\n@enduml";
    expect(insertState(source, parseState(source), { name: "B" })).toBe("@startuml\nA --> B\nstate B\n@enduml");
    expect(() => insertState(BASE, parseState(BASE), { name: "Idle" })).toThrow(/already exists/);
  });

  it("validates names and labels", () => {
    const document = parseState(BASE);
    for (const name of ["", "1a", "a.b", "a b", "a-b", 'a"b'])
      expect(() => insertState(BASE, document, { name })).toThrow(/not a valid state name/);
    expect(insertState(BASE, document, { name: "Zustände_2" })).toContain("state Zustände_2");
    expect(() => insertState(BASE, document, { name: "X", label: 'say "hi"' })).toThrow(/double quote/);
    expect(() => insertState(BASE, document, { name: "X", label: "a\nb" })).toThrow(/line break/);
    expect(() => insertState(BASE, document, { name: "X" }, "Idle")).toThrow(/not a composite/);
  });
});

describe("updateState", () => {
  it("changes the label of a plain, aliased and quoted declaration", () => {
    check(
      BASE,
      (s, d) => updateState(s, d, state(d, "Idle"), { label: "Waiting around" }),
      BASE.replace("state Idle", 'state "Waiting around" as Idle'),
    );
    check(
      BASE,
      (s, d) => updateState(s, d, state(d, "Waiting"), { label: "Pending" }),
      BASE.replace('"Waiting for review"', '"Pending"'),
    );
    check(
      BASE,
      (s, d) => updateState(s, d, state(d, "Waiting"), { label: null }),
      BASE.replace('state "Waiting for review" as Waiting', "state Waiting"),
    );
    const trailing = '@startuml\nstate A as "Long" #red\n@enduml';
    expect(updateState(trailing, parseState(trailing), state(parseState(trailing), "A"), { label: null })).toBe(
      "@startuml\nstate A #red\n@enduml",
    );
    const quoted = '@startuml\nstate "Q"\n@enduml';
    expect(updateState(quoted, parseState(quoted), state(parseState(quoted), "Q"), { label: "Longer text" })).toBe(
      '@startuml\nstate "Longer text" as Q\n@enduml',
    );
  });

  it("keeps colours and style when the label changes", () => {
    const source = "@startuml\nstate A #pink ##[dashed]blue\n@enduml";
    const document = parseState(source);
    expect(updateState(source, document, state(document, "A"), { label: "Alpha" })).toBe(
      '@startuml\nstate "Alpha" as A #pink ##[dashed]blue\n@enduml',
    );
  });

  it("sets, replaces and removes the kind stereotype", () => {
    const source = "@startuml\nstate A #pink\nstate B <<choice>>\n@enduml";
    check(
      source,
      (s, d) => updateState(s, d, state(d, "A"), { kind: "fork" }),
      source.replace("state A #pink", "state A <<fork>> #pink"),
    );
    check(
      source,
      (s, d) => updateState(s, d, state(d, "B"), { kind: "join" }),
      source.replace("<<choice>>", "<<join>>"),
    );
    check(
      source,
      (s, d) => updateState(s, d, state(d, "B"), { kind: "state" }),
      source.replace("state B <<choice>>", "state B"),
    );
    check(source, (s, d) => updateState(s, d, state(d, "A"), { kind: "state" }), source);
  });

  it("declares an implicit state before its first use", () => {
    const source = "@startuml\nA --> B\n@enduml";
    check(
      source,
      (s, d) => updateState(s, d, state(d, "B"), { label: "Bee" }),
      '@startuml\nstate "Bee" as B\nA --> B\n@enduml',
    );
    const nested = "@startuml\nstate P {\n  X --> Y\n}\n@enduml";
    check(
      nested,
      (s, d) => updateState(s, d, state(d, "Y"), { kind: "end" }),
      "@startuml\nstate P {\n  state Y <<end>>\n  X --> Y\n}\n@enduml",
    );
  });

  it("refuses pseudo-states and includes", () => {
    const source = "@startuml\nstate H <<history>>\n[*] --> A\n@enduml";
    const document = parseState(source);
    expect(() => updateState(source, document, state(document, "H"), { kind: "choice" })).toThrow(/read-only/);
    expect(() => updateState(source, document, state(document, "top:start"), { label: "x" })).toThrow(/read-only/);
    const included = "@startuml\n!include shared.puml\nA --> B\n@enduml";
    expect(() => updateState(included, parseState(included), state(parseState(included), "A"), { label: "a" })).toThrow(
      /included file/,
    );
  });
});

describe("setStateDescription", () => {
  const source = "@startuml\nstate Idle\nIdle : one\nstate Other\nIdle : two\nIdle --> Other\n@enduml";
  it("rewrites in place and keeps unrelated lines", () => {
    check(
      source,
      (s, d) => setStateDescription(s, d, state(d, "Idle"), "uno\ndos"),
      source.replace("one", "uno").replace("two", "dos"),
    );
  });
  it("removes extra lines and adds new ones after the first", () => {
    check(
      source,
      (s, d) => setStateDescription(s, d, state(d, "Idle"), "only"),
      "@startuml\nstate Idle\nIdle : only\nstate Other\nIdle --> Other\n@enduml",
    );
    check(
      source,
      (s, d) => setStateDescription(s, d, state(d, "Idle"), "a\nb\nc"),
      "@startuml\nstate Idle\nIdle : a\nIdle : b\nIdle : c\nstate Other\nIdle --> Other\n@enduml",
    );
    check(
      source,
      (s, d) => setStateDescription(s, d, state(d, "Idle"), ""),
      "@startuml\nstate Idle\nstate Other\nIdle --> Other\n@enduml",
    );
  });
  it("edits an inline description and adds the first description after the declaration", () => {
    const inline = "@startuml\nstate A : old\nstate B\n@enduml";
    check(inline, (s, d) => setStateDescription(s, d, state(d, "A"), "new"), inline.replace("old", "new"));
    check(inline, (s, d) => setStateDescription(s, d, state(d, "A"), ""), inline.replace("state A : old", "state A"));
    check(
      inline,
      (s, d) => setStateDescription(s, d, state(d, "B"), "text"),
      "@startuml\nstate A : old\nstate B\nB : text\n@enduml",
    );
    check(
      inline,
      (s, d) => setStateDescription(s, d, state(d, "A"), "x\ny"),
      "@startuml\nstate A : x\nA : y\nstate B\n@enduml",
    );
  });
  it("declares an implicit state first", () => {
    const implicit = "@startuml\nA --> B\n@enduml";
    check(
      implicit,
      (s, d) => setStateDescription(s, d, state(d, "A"), "start"),
      "@startuml\nstate A\nA : start\nA --> B\n@enduml",
    );
  });
});

describe("deleteState", () => {
  it("removes the declaration, descriptions, notes and (when asked) transitions", () => {
    const source = "@startuml\nstate A\nA : text\nstate B\nA --> B : go\nnote right of A : hi\nB --> C\n@enduml";
    check(
      source,
      (s, d) => deleteState(s, d, state(d, "A"), { withTransitions: true }),
      "@startuml\nstate B\nB --> C\n@enduml",
    );
    expect(() => deleteState(source, parseState(source), state(parseState(source), "A"))).toThrow(/has transitions/);
  });
  it("deletes an unused state alone", () => {
    check(
      BASE,
      (s, d) => deleteState(s, d, state(d, "Idle"), { withTransitions: true }),
      '@startuml\nstate "Waiting for review" as Waiting\nWaiting --> Done\n@enduml',
    );
  });
  it("refuses a composite with children unless contents go too", () => {
    const source = "@startuml\nstate Outer {\n  state A\n  A --> [*]\n}\nstate C\n@enduml";
    const document = parseState(source);
    expect(() => deleteState(source, document, state(document, "Outer"))).toThrow(/contains other states/);
    check(
      source,
      (s, d) => deleteState(s, d, state(d, "Outer"), { withContents: true }),
      "@startuml\nstate C\n@enduml",
    );
  });
  it("removes an implicit state by removing its transitions", () => {
    const source = "@startuml\nstate A\nA --> B\nA --> C\n@enduml";
    check(
      source,
      (s, d) => deleteState(s, d, state(d, "B"), { withTransitions: true }),
      "@startuml\nstate A\nA --> C\n@enduml",
    );
  });
});

describe("makeComposite", () => {
  it("adds braces", () => {
    const source = "@startuml\nstate A\nstate B\n@enduml";
    check(source, (s, d) => makeComposite(s, d, state(d, "A")), "@startuml\nstate A {\n}\nstate B\n@enduml");
    check(source, (s, d) => makeComposite(s, d, state(d, "A")), "@startuml\nstate A {\n}\nstate B\n@enduml");
  });
  it("moves an inline description below the block", () => {
    const source = "@startuml\n  state A #pink : text\n@enduml";
    check(
      source,
      (s, d) => makeComposite(s, d, state(d, "A")),
      "@startuml\n  state A #pink {\n  }\n  A : text\n@enduml",
    );
  });
  it("is a no-op for a composite and refuses pseudo-states", () => {
    const document = parseState(COMPOSITE);
    expect(makeComposite(COMPOSITE, document, state(document, "Outer"))).toBe(COMPOSITE);
    const source = "@startuml\nstate c <<choice>>\n@enduml";
    expect(() => makeComposite(source, parseState(source), state(parseState(source), "c"))).toThrow(/cannot hold/);
  });
  it("handles a declaration on the last line", () => {
    expect(
      makeComposite(
        "@startuml\nstate A",
        parseState("@startuml\nstate A"),
        state(parseState("@startuml\nstate A"), "A"),
      ),
    ).toBe("@startuml\nstate A {\n}\n");
  });
});

describe("moveStateToScope", () => {
  it("moves a state into a composite and back out, leaving transitions alone", () => {
    check(
      COMPOSITE,
      (s, d) => moveStateToScope(s, d, state(d, "C"), "Outer"),
      `@startuml
state Outer {
  state A
  state B
  A --> B
  state C
}
C --> A
@enduml`,
    );
    check(
      COMPOSITE,
      (s, d) => moveStateToScope(s, d, state(d, "A"), undefined),
      `@startuml
state Outer {
  state B
  A --> B
}
state C
C --> A
state A
@enduml`,
    );
  });
  it("moves a composite with its body and re-indents it", () => {
    const source = "@startuml\nstate Top {\n}\nstate In {\n  state X\n  [*] --> X\n}\n@enduml";
    check(
      source,
      (s, d) => moveStateToScope(s, d, state(d, "In"), "Top"),
      "@startuml\nstate Top {\n  state In {\n    state X\n    [*] --> X\n  }\n}\n@enduml",
    );
  });
  it("declares an implicit state in its scope first, then moves it", () => {
    const source = "@startuml\nstate Box {\n}\nA --> B\n@enduml";
    check(
      source,
      (s, d) => moveStateToScope(s, d, state(d, "A"), "Box"),
      "@startuml\nstate Box {\n  state A\n}\nA --> B\n@enduml",
    );
  });
  it("refuses moving into itself and a dotted or duplicated declaration", () => {
    const document = parseState(COMPOSITE);
    expect(() => moveStateToScope(COMPOSITE, document, state(document, "Outer"), "Outer")).toThrow(/into itself/);
    const dotted = "@startuml\nstate A.X\n@enduml";
    expect(() => moveStateToScope(dotted, parseState(dotted), state(parseState(dotted), "X"), undefined)).toThrow(
      /dotted/,
    );
    const duplicate = "@startuml\nstate P1 {\n  state S\n}\nstate P2 {\n  state S\n}\n@enduml";
    expect(() => moveStateToScope(duplicate, parseState(duplicate), state(parseState(duplicate), "S"), "P2")).toThrow(
      /more than once/,
    );
    expect(() => moveStateToScope(COMPOSITE, document, state(document, "C"), "Missing")).toThrow(/not a composite/);
  });
});

describe("arrows", () => {
  it("rewrites only the changed part and never the length", () => {
    expect(rewriteStateArrow("-->", { direction: "left" })).toBe("-left->");
    expect(rewriteStateArrow("-left->", { direction: "down" })).toBe("-down->");
    expect(rewriteStateArrow("-left->", { direction: null })).toBe("-->");
    expect(rewriteStateArrow("--->", { direction: "up" })).toBe("-up-->");
    expect(rewriteStateArrow("-->", { color: "#red" })).toBe("-[#red]->");
    expect(rewriteStateArrow("-[#red]->", { lineStyle: "dashed" })).toBe("-[#red,dashed]->");
    expect(rewriteStateArrow("-[#red,dashed]->", { color: "#blue" })).toBe("-[#blue,dashed]->");
    expect(rewriteStateArrow("-[#red,dashed]->", { color: null, lineStyle: null })).toBe("-->");
    expect(rewriteStateArrow("-up[#red]->", { direction: "right" })).toBe("-right[#red]->");
    expect(rewriteStateArrow("-left->", { color: "#red" })).toBe("-left[#red]->");
    expect(rewriteStateArrow("..>", { lineStyle: "bold" })).toBe(".[bold].>");
    expect(rewriteStateArrow("-->o", { direction: "up" })).toBe("-up->o");
    expect(rewriteStateArrow("<--", { direction: "up" })).toBe("<-up-");
    expect(rewriteStateArrow("-->", {})).toBe("-->");
  });
  it("refuses what would change the length, and bad colours", () => {
    expect(() => rewriteStateArrow("->", { direction: "up" })).toThrow(/one-dash/);
    expect(() => rewriteStateArrow("->", { color: "#red" })).toThrow(/one-dash/);
    expect(() => rewriteStateArrow("-->", { color: "red]" })).toThrow(/not a colour/);
  });
});

describe("transitions", () => {
  it("inserts -->, in the deepest scope containing both ends", () => {
    check(
      BASE,
      (s, d) => insertTransition(s, d, { from: "Done", to: "Idle", label: "again" }),
      BASE.replace("@enduml", "Done --> Idle : again\n@enduml"),
    );
    check(
      COMPOSITE,
      (s, d) => insertTransition(s, d, { from: "B", to: "A" }),
      COMPOSITE.replace("  A --> B\n}", "  A --> B\n  B --> A\n}"),
    );
    check(
      COMPOSITE,
      (s, d) => insertTransition(s, d, { from: "B", to: "C" }),
      COMPOSITE.replace("@enduml", "B --> C\n@enduml"),
    );
    check(
      COMPOSITE,
      (s, d) => insertTransition(s, d, { from: "[*]", to: "A" }),
      COMPOSITE.replace("  A --> B\n}", "  A --> B\n  [*] --> A\n}"),
    );
    check(
      COMPOSITE,
      (s, d) => insertTransition(s, d, { from: "C", to: "[*]" }),
      COMPOSITE.replace("@enduml", "C --> [*]\n@enduml"),
    );
  });
  it("writes direction, colour and line style into the new arrow", () => {
    expect(
      insertTransition(BASE, parseState(BASE), {
        from: "Idle",
        to: "Done",
        direction: "left",
        color: "#red",
        lineStyle: "dashed",
      }),
    ).toContain("Idle -left[#red,dashed]-> Done\n");
  });
  it("refuses unknown ends, [*] to [*] and bad labels", () => {
    const document = parseState(BASE);
    expect(() => insertTransition(BASE, document, { from: "Nope", to: "Idle" })).toThrow(/Unknown state/);
    expect(() => insertTransition(BASE, document, { from: "[*]", to: "[*]" })).toThrow(/both sides/);
    expect(() => insertTransition(BASE, document, { from: "Idle", to: "Done", label: "a\nb" })).toThrow(/line break/);
  });
  it("updates the label, ends and arrow parts and nothing else", () => {
    check(
      BASE,
      (s, d) => updateTransition(s, d, d.transitions[1]!, { label: "send" }),
      BASE.replace(": submit", ": send"),
    );
    check(
      BASE,
      (s, d) => updateTransition(s, d, d.transitions[1]!, { label: null }),
      BASE.replace("Idle --> Waiting : submit", "Idle --> Waiting"),
    );
    check(
      BASE,
      (s, d) => updateTransition(s, d, d.transitions[2]!, { label: "finish" }),
      BASE.replace("Waiting --> Done", "Waiting --> Done : finish"),
    );
    check(
      BASE,
      (s, d) => updateTransition(s, d, d.transitions[1]!, { to: "Done" }),
      BASE.replace("Idle --> Waiting :", "Idle --> Done :"),
    );
    check(
      BASE,
      (s, d) => updateTransition(s, d, d.transitions[1]!, { direction: "right", color: "#red" }),
      BASE.replace("Idle --> Waiting", "Idle -right[#red]-> Waiting"),
    );
    const arrows = "@startuml\nA -[#red,dashed]-> B : x\nA -left-> B\n@enduml";
    check(
      arrows,
      (s, d) => updateTransition(s, d, d.transitions[0]!, { color: "#blue" }),
      arrows.replace("#red", "#blue"),
    );
    check(
      arrows,
      (s, d) => updateTransition(s, d, d.transitions[1]!, { direction: null }),
      arrows.replace("A -left-> B", "A --> B"),
    );
    const oneDash = "@startuml\nA -> B\n@enduml";
    expect(() =>
      updateTransition(oneDash, parseState(oneDash), parseState(oneDash).transitions[0]!, { direction: "up" }),
    ).toThrow(/one-dash/);
    expect(updateTransition(oneDash, parseState(oneDash), parseState(oneDash).transitions[0]!, { label: "go" })).toBe(
      "@startuml\nA -> B : go\n@enduml",
    );
  });
  it("reverses by swapping the ends and keeps the arrow", () => {
    check(
      BASE,
      (s, d) => reverseTransition(s, d, d.transitions[1]!),
      BASE.replace("Idle --> Waiting : submit", "Waiting --> Idle : submit"),
    );
    check(BASE, (s, d) => reverseTransition(s, d, d.transitions[0]!), BASE.replace("[*] --> Idle", "Idle --> [*]"));
    const left = "@startuml\nA <-- B\n@enduml";
    expect(reverseTransition(left, parseState(left), parseState(left).transitions[0]!)).toBe(
      "@startuml\nB <-- A\n@enduml",
    );
  });
  it("deletes only its line", () => {
    check(BASE, (s, d) => deleteTransition(s, d, d.transitions[1]!), BASE.replace("Idle --> Waiting : submit\n", ""));
  });
});

describe("notes", () => {
  it("inserts one-line and block notes", () => {
    check(
      BASE,
      (s, d) => insertNote(s, d, { targetId: "Done", placement: "left", text: "final" }),
      BASE.replace("@enduml", "note left of Done : final\n@enduml"),
    );
    check(
      BASE,
      (s, d) => insertNote(s, d, { targetId: "Done", placement: "top", text: "a\nb", color: "#pink" }),
      BASE.replace("@enduml", "note top of Done #pink\n  a\n  b\nend note\n@enduml"),
    );
    check(
      COMPOSITE,
      (s, d) => insertNote(s, d, { targetId: "A", placement: "right", text: "x" }),
      COMPOSITE.replace("  A --> B\n}", "  A --> B\n  note right of A : x\n}"),
    );
  });
  it("updates and deletes a note", () => {
    check(BASE, (s, d) => updateNote(s, d, d.notes[0]!, { text: "bye" }), BASE.replace("hello", "bye"));
    check(
      BASE,
      (s, d) => updateNote(s, d, d.notes[0]!, { placement: "left", text: "two\nlines" }),
      BASE.replace("note right of Idle : hello", "note left of Idle\n  two\n  lines\nend note"),
    );
    check(BASE, (s, d) => deleteNote(s, d, d.notes[0]!), BASE.replace("note right of Idle : hello\n", ""));
    const block = "@startuml\nstate A\nnote left of A\n  one\n  two\nend note\nstate B\n@enduml";
    check(block, (s, d) => deleteNote(s, d, d.notes[0]!), "@startuml\nstate A\nstate B\n@enduml");
    check(
      block,
      (s, d) => updateNote(s, d, d.notes[0]!, { text: "single" }),
      "@startuml\nstate A\nnote left of A : single\nstate B\n@enduml",
    );
  });
  it("refuses empty text and end note lines", () => {
    const document = parseState(BASE);
    expect(() => insertNote(BASE, document, { targetId: "Idle", placement: "left", text: "  " })).toThrow(/needs text/);
    expect(() => insertNote(BASE, document, { targetId: "Idle", placement: "left", text: "a\nend note" })).toThrow(
      /end note/,
    );
  });
});

describe("setStateSettings", () => {
  it("adds settings after @startuml and edits existing ones in place", () => {
    check(
      BASE,
      (s, d) => setStateSettings(s, d, { direction: "left-to-right", hideEmptyDescription: true, title: "Flow" }),
      BASE.replace("@startuml\n", "@startuml\nleft to right direction\nhide empty description\ntitle Flow\n"),
    );
    const source = "@startuml\ntitle Old\nleft to right direction\nhide empty description\nstate A\n@enduml";
    check(
      source,
      (s, d) => setStateSettings(s, d, { title: "New", direction: "top-to-bottom" }),
      source.replace("Old", "New").replace("left to right", "top to bottom"),
    );
    check(
      source,
      (s, d) => setStateSettings(s, d, { title: null, direction: null, hideEmptyDescription: false }),
      "@startuml\nstate A\n@enduml",
    );
    check(
      source,
      (s, d) => setStateSettings(s, d, { title: "a\nb" }),
      source.replace("title Old", "title\na\nb\nend title"),
    );
  });
});

describe("renameState via symbols", () => {
  const source = `@startuml
state "Waiting for review" as Waiting
state Idle
Idle : pending
Idle --> Waiting : Idle becomes Waiting
Waiting --> [*]
note right of Waiting : Waiting here
state Outer {
  state Inner
  Inner --> Idle
}
Idle --> Outer[H]
@enduml`;

  it("lists each real occurrence with its role and nothing from text", () => {
    const document = parseState(source);
    const occurrences = collectStateSymbolOccurrences(source, document).filter((item) => item.key === "Idle");
    expect(occurrences.map((item) => [item.site, item.role])).toEqual([
      ["declaration", "declaration"],
      ["description", "reference"],
      ["transition", "reference"],
      ["transition", "reference"],
      ["transition", "reference"],
    ]);
    for (const item of collectStateSymbolOccurrences(source, document))
      expect(source.slice(item.range.from, item.range.to)).toBe(item.value);
    const waiting = collectStateSymbolOccurrences(source, document).filter((item) => item.key === "Waiting");
    expect(waiting.map((item) => [item.site, item.declaration ?? ""])).toEqual([
      ["declaration", "label"],
      ["declaration", "alias"],
      ["transition", ""],
      ["transition", ""],
      ["note", ""],
    ]);
  });

  it("renames declarations, aliases, endpoints, note targets and description prefixes", () => {
    check(
      source,
      (s, d) => renameState(s, d, state(d, "Idle"), "Ready"),
      source
        .replace("state Idle", "state Ready")
        .replace("Idle : pending", "Ready : pending")
        .replace("Idle --> Waiting :", "Ready --> Waiting :")
        .replace("Inner --> Idle", "Inner --> Ready")
        .replace("Idle --> Outer", "Ready --> Outer"),
    );
    check(
      source,
      (s, d) => renameState(s, d, state(d, "Waiting"), "Pending"),
      source
        .replace("as Waiting", "as Pending")
        .replace(": Idle becomes Waiting\nWaiting --> [*]", ": Idle becomes Waiting\nPending --> [*]")
        .replace("--> Waiting :", "--> Pending :")
        .replace("of Waiting", "of Pending"),
    );
  });

  it("renames the owner of a history reference and dotted qualifiers", () => {
    check(
      source,
      (s, d) => renameState(s, d, state(d, "Outer"), "Group"),
      source.replace("state Outer", "state Group").replace("Outer[H]", "Group[H]"),
    );
    const dotted = "@startuml\nstate A.X\nX --> A.X\nA : text\n@enduml";
    check(
      dotted,
      (s, d) => renameState(s, d, state(d, "A"), "B"),
      "@startuml\nstate B.X\nX --> B.X\nB : text\n@enduml",
    );
    check(
      dotted,
      (s, d) => renameState(s, d, state(d, "X"), "Y"),
      "@startuml\nstate A.Y\nY --> A.Y\nA : text\n@enduml",
    );
  });

  it("renames a quoted-only state and a state known only from transitions", () => {
    const quoted = '@startuml\nstate "alias2"\nalias2 -> alias3\n@enduml';
    check(
      quoted,
      (s, d) => renameState(s, d, state(d, "alias2"), "two"),
      '@startuml\nstate "two"\ntwo -> alias3\n@enduml',
    );
    check(
      quoted,
      (s, d) => renameState(s, d, state(d, "alias3"), "three"),
      '@startuml\nstate "alias2"\nalias2 -> three\n@enduml',
    );
  });

  it("refuses bad, taken and synthetic names", () => {
    const document = parseState(source);
    expect(() => renameState(source, document, state(document, "Idle"), "a.b")).toThrow(/not a valid/);
    expect(() => renameState(source, document, state(document, "Idle"), "Waiting")).toThrow(/already exists/);
    expect(() => renameState(source, document, state(document, "top:end"), "x")).toThrow(/can't be renamed/);
  });
});

describe("refusals inside preprocessor regions", () => {
  const source = `@startuml
state Free
!if (1 == 1)
state Guarded
Guarded --> Free
!endif
Free --> Other
@enduml`;
  it("refuses edits and inserts that land inside !if", () => {
    const document = parseState(source);
    expect(() => updateState(source, document, state(document, "Guarded"), { label: "G" })).toThrow(/!if/);
    expect(() => deleteTransition(source, document, document.transitions[0]!)).toThrow(/!if/);
    expect(() => renameState(source, document, state(document, "Guarded"), "G")).toThrow(/!if/);
    expect(() => reverseTransition(source, document, document.transitions[0]!)).toThrow(/!if/);
  });
  it("still edits lines outside the region, and renames across regions are refused as a whole", () => {
    const document = parseState(source);
    expect(updateTransition(source, document, document.transitions[1]!, { label: "x" })).toBe(
      source.replace("Free --> Other", "Free --> Other : x"),
    );
    expect(() => renameState(source, document, state(document, "Free"), "Open")).toThrow(/!if/);
  });
  it("refuses an insertion point inside a region", () => {
    const wrapped = "@startuml\n!if (x)\nstate Box {\n}\n!endif\n@enduml";
    expect(() => insertState(wrapped, parseState(wrapped), { name: "A" }, "Box")).toThrow(/!if/);
    const procedure = "@startuml\n!procedure P()\nstate Inner\n!endprocedure\nstate Free\n@enduml";
    expect(insertState(procedure, parseState(procedure), { name: "N" })).toContain("state N\n@enduml");
  });
});

describe("byte-identical lines", () => {
  it("leaves every untouched line, including odd spacing and comments, exactly as written", () => {
    const source =
      "@startuml\r\n' comment  \r\n\tstate   Idle   #pink\r\n\r\nIdle   -->   Done   :   spaced\r\nskinparam x y\r\n@enduml\r\n";
    const document = parseState(source);
    const out = updateTransition(source, document, document.transitions[0]!, { label: "kept" });
    expect(out).toBe(source.replace("spaced", "kept"));
    expect(insertState(source, document, { name: "N" })).toBe(source.replace("@enduml", "state N\r\n@enduml"));
  });
});

describe("operations over the S0 fixtures", () => {
  const directory = new URL("../../../tests/fixtures/state-svg/", import.meta.url);
  const fixtures = readdirSync(directory)
    .filter((name) => name.endsWith(".puml"))
    .sort()
    .map((name) => ({ name, source: readFileSync(new URL(name, directory), "utf8") }));

  for (const { name, source } of fixtures) {
    for (const text of [source, crlf(source)]) {
      it(`${name}${text === source ? "" : " (CRLF)"}: round trips and no-ops leave every byte alone`, () => {
        const document = parseState(text);
        expect(setStateSettings(text, document, {})).toBe(text);
        const renamable = document.states.find(
          (item) =>
            !item.synthetic &&
            !item.implicit &&
            !item.qualifier &&
            !item.duplicates?.length &&
            /^[A-Za-z_]w*$/.test(item.id),
        );
        if (renamable) {
          const renamed = renameState(text, document, renamable, "Zq_renamed");
          expect(renamed).not.toBe(text);
          expect(renamed).toContain("Zq_renamed");
          const back = parseState(renamed);
          expect(renameState(renamed, back, state(back, "Zq_renamed"), renamable.id)).toBe(text);
          expect(back.transitions.map((item) => item.arrow)).toEqual(document.transitions.map((item) => item.arrow));
        }
        const bare = document.transitions.find((item) => !item.label && !document.protectedRanges.length);
        if (bare) {
          const labelled = updateTransition(text, document, bare, { label: "x" });
          const reparsed = parseState(labelled);
          expect(reparsed.transitions[bare.index]?.label).toBe("x");
          expect(updateTransition(labelled, reparsed, reparsed.transitions[bare.index]!, { label: null })).toBe(text);
          const reversed = reverseTransition(text, document, bare);
          const twice = parseState(reversed);
          expect(reverseTransition(reversed, twice, twice.transitions[bare.index]!)).toBe(text);
          const deleted = parseState(deleteTransition(text, document, bare));
          expect(deleted.transitions).toHaveLength(document.transitions.length - 1);
        }
      });
    }
  }

  it("edits the block note fixture and the history fixture exactly", () => {
    const source = readFileSync(new URL("21-note-block.puml", directory), "utf8");
    check(
      source,
      (s, d) => updateNote(s, d, d.notes[0]!, { text: "short" }),
      source.replace("note right of A\n  first line\n  second line\nend note", "note right of A : short"),
    );
    const history = readFileSync(new URL("16-history.puml", directory), "utf8");
    check(
      history,
      (s, d) => insertTransition(s, d, { from: "Other", to: "A" }),
      history.replace("@enduml", "Other --> A\n@enduml"),
    );
    check(
      history,
      (s, d) =>
        updateTransition(
          s,
          d,
          d.transitions.find((item) => item.to.endsWith(":history"))!,
          { label: "resume" },
        ),
      history.replace("Other --> Comp[H]", "Other --> Comp[H] : resume"),
    );
  });
});

describe("regions and history", () => {
  const REGIONS = `@startuml
state Review {
  [*] --> Draft
  state Draft
  --
  state Check
  Check --> Done
  ||
  state Done
}
state Idle
Idle --> Review
@enduml`;

  it("adds a separator at the end of a composite, keeping indentation and the line endings", () => {
    check(
      REGIONS,
      (s, d) => addRegion(s, d, state(d, "Review"), "||"),
      REGIONS.replace("  state Done\n}", "  state Done\n  ||\n}"),
    );
    const nested = "@startuml\nstate Outer {\n    state In {\n      state X\n    }\n}\n@enduml";
    check(
      nested,
      (s, d) => addRegion(s, d, state(d, "In")),
      "@startuml\nstate Outer {\n    state In {\n      state X\n      --\n    }\n}\n@enduml",
    );
    const plain = "@startuml\nstate A\n@enduml";
    expect(() => addRegion(plain, parseState(plain), state(parseState(plain), "A"))).toThrow(/not a composite/);
  });

  it("removes only the separator line of an empty or merged region", () => {
    const empty = "@startuml\nstate R {\n  state X\n  --\n}\n@enduml";
    check(empty, (s, d) => removeRegion(s, d, state(d, "R"), 1), "@startuml\nstate R {\n  state X\n}\n@enduml");
    expect(() => removeRegion(REGIONS, parseState(REGIONS), state(parseState(REGIONS), "Review"), 1)).toThrow(
      /still has content/,
    );
    check(
      REGIONS,
      (s, d) => removeRegion(s, d, state(d, "Review"), 1, { mergeContents: true }),
      REGIONS.replace("  --\n", ""),
    );
    // Removing the first region removes the separator after it.
    check(
      REGIONS,
      (s, d) => removeRegion(s, d, state(d, "Review"), 0, { mergeContents: true }),
      REGIONS.replace("  --\n", ""),
    );
    const none = "@startuml\nstate R {\n  state X\n}\n@enduml";
    expect(() => removeRegion(none, parseState(none), state(parseState(none), "R"), 1)).toThrow(/no regions/);
    expect(() => removeRegion(REGIONS, parseState(REGIONS), state(parseState(REGIONS), "Review"), 5)).toThrow(
      /no region 6/,
    );
  });

  it("inserts states and transitions into a chosen region", () => {
    check(
      REGIONS,
      (s, d) => insertState(s, d, { name: "Extra" }, "Review", 0),
      REGIONS.replace("  state Draft\n", "  state Draft\n  state Extra\n"),
    );
    check(
      REGIONS,
      (s, d) => insertState(s, d, { name: "Extra" }, "Review", 1),
      REGIONS.replace("  Check --> Done\n", "  Check --> Done\n  state Extra\n"),
    );
    check(
      REGIONS,
      (s, d) => insertState(s, d, { name: "Extra" }, "Review"),
      REGIONS.replace("  state Done\n", "  state Done\n  state Extra\n"),
    );
    check(
      REGIONS,
      (s, d) => insertTransition(s, d, { from: "Draft", to: "Check" }, 0),
      REGIONS.replace("  state Draft\n", "  state Draft\n  Draft --> Check\n"),
    );
    expect(() => insertState(REGIONS, parseState(REGIONS), { name: "Extra" }, "Review", 3)).toThrow(/no region 4/);
    expect(() => insertState(REGIONS, parseState(REGIONS), { name: "Extra" }, undefined, 1)).toThrow(/no regions/);
  });

  it("writes a [*] transition into the region of its state and a note into the region of its target", () => {
    check(
      REGIONS,
      (s, d) => insertTransition(s, d, { from: "[*]", to: "Check" }),
      REGIONS.replace("  Check --> Done\n", "  Check --> Done\n  [*] --> Check\n"),
    );
    check(
      REGIONS,
      (s, d) => insertNote(s, d, { targetId: "Draft", placement: "right", text: "hi" }),
      REGIONS.replace("  state Draft\n", "  state Draft\n  note right of Draft : hi\n"),
    );
  });

  it("moves a state between regions, into a region of another composite, and out", () => {
    check(
      REGIONS,
      (s, d) => moveStateToScope(s, d, state(d, "Check"), "Review", 0),
      `@startuml
state Review {
  [*] --> Draft
  state Draft
  state Check
  --
  Check --> Done
  ||
  state Done
}
state Idle
Idle --> Review
@enduml`,
    );
    check(
      REGIONS,
      (s, d) => moveStateToScope(s, d, state(d, "Done"), "Review", 1),
      `@startuml
state Review {
  [*] --> Draft
  state Draft
  --
  state Check
  Check --> Done
  state Done
  ||
}
state Idle
Idle --> Review
@enduml`,
    );
    check(
      REGIONS,
      (s, d) => moveStateToScope(s, d, state(d, "Idle"), "Review", 1),
      REGIONS.replace("state Idle\nIdle --> Review", "Idle --> Review").replace(
        "  Check --> Done\n",
        "  Check --> Done\n  state Idle\n",
      ),
    );
    check(
      REGIONS,
      (s, d) => moveStateToScope(s, d, state(d, "Check"), undefined),
      REGIONS.replace("  state Check\n", "").replace("Idle --> Review\n", "Idle --> Review\nstate Check\n"),
    );
    // Same region, or no region given inside the same composite: nothing to do.
    const document = parseState(REGIONS);
    expect(moveStateToScope(REGIONS, document, state(document, "Check"), "Review", 1)).toBe(REGIONS);
    expect(moveStateToScope(REGIONS, document, state(document, "Check"), "Review")).toBe(REGIONS);
  });

  it("refuses to move a state away from the [*] marker of its region, and into a missing region", () => {
    const document = parseState(REGIONS);
    expect(() => moveStateToScope(REGIONS, document, state(document, "Draft"), "Review", 1)).toThrow(/\[\*\] marker/);
    expect(() => moveStateToScope(REGIONS, document, state(document, "Idle"), "Review", 7)).toThrow(/no region 8/);
  });

  it("inserts entry and exit points on a composite", () => {
    check(
      REGIONS,
      (s, d) => insertState(s, d, { name: "In1", kind: "entryPoint" }, "Review", 0),
      REGIONS.replace("  state Draft\n", "  state Draft\n  state In1 <<entryPoint>>\n"),
    );
    const plain = "@startuml\nstate R {\n  state X\n}\n@enduml";
    check(
      plain,
      (s, d) => insertState(s, d, { name: "Out1", kind: "exitPoint" }, "R"),
      "@startuml\nstate R {\n  state X\n  state Out1 <<exitPoint>>\n}\n@enduml",
    );
    expect(() => insertState(plain, parseState(plain), { name: "P", kind: "entryPoint" })).toThrow(/composite/);
    const after = insertState(plain, parseState(plain), { name: "Out1", kind: "exitPoint" }, "R");
    expect(parseState(after).states.find((item) => item.id === "Out1")?.kind).toBe("exitPoint");
  });

  it("writes a history target next to the composite or inside it", () => {
    check(
      REGIONS,
      (s, d) => insertHistoryTransition(s, d, { from: "Idle", compositeId: "Review" }),
      REGIONS.replace("Idle --> Review\n", "Idle --> Review\nIdle --> Review[H]\n"),
    );
    check(
      REGIONS,
      (s, d) => insertHistoryTransition(s, d, { from: "Idle", compositeId: "Review", deep: true, label: "resume" }),
      REGIONS.replace("Idle --> Review\n", "Idle --> Review\nIdle --> Review[H*] : resume\n"),
    );
    check(
      REGIONS,
      (s, d) => insertHistoryTransition(s, d, { from: "Check", compositeId: "Review" }),
      REGIONS.replace("  Check --> Done\n", "  Check --> Done\n  Check --> [H]\n"),
    );
    const written = insertHistoryTransition(REGIONS, parseState(REGIONS), { from: "Idle", compositeId: "Review" });
    expect(parseState(written).states.find((item) => item.id === "Review:history")?.kind).toBe("history");
    expect(() => insertHistoryTransition(REGIONS, parseState(REGIONS), { from: "Idle", compositeId: "Idle" })).toThrow(
      /not a composite/,
    );
  });
});
