import { parseState, STATE_NAME_PATTERN } from "@plantuml-studio/diagram-state";
import { describe, expect, it } from "vitest";
import { convertMermaid } from "./mermaid-converter";

function convert(body: string, header = "stateDiagram-v2") {
  const result = convertMermaid(`${header}\n${body}`);
  if (!("source" in result) || result.kind !== "state") throw new Error(`not converted: ${JSON.stringify(result)}`);
  const document = parseState(result.source);
  expect(document.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  expect(document.unknown).toEqual([]);
  for (const state of document.states.filter((item) => !item.synthetic)) expect(state.id).toMatch(STATE_NAME_PATTERN);
  const lines = result.source.trimEnd().split("\n");
  expect([lines[0], lines.at(-1)]).toEqual(["@startuml", "@enduml"]);
  /** Where the app sees each state: its composite and concurrency region. */
  const scope = (id: string) => {
    const state = document.states.find((item) => item.id === id);
    if (!state) throw new Error(`no state ${id}`);
    return [state.parentId, state.regionIndex];
  };
  return { ...result, document, scope, body: lines.slice(1, -1).join("\n") };
}

describe("state conversion", () => {
  it.each(["stateDiagram", "stateDiagram-v2"])("converts transitions, start and end after %s", (header) => {
    const { body, document, dropped } = convert("[*]-->Still\nStill --> [*]\nStill-->Moving : go: now", header);
    expect(body).toBe(`state Still
state Moving
[*] --> Still
Still --> [*]
Still --> Moving : go: now`);
    expect(document.transitions).toHaveLength(3);
    expect(dropped).toEqual([]);
  });

  it("converts every way of declaring a state", () => {
    const { body, document } = convert(`one
state two
state "The third" as three
four : The fourth
five:No space`);
    expect(body).toBe(`state one
state two
state "The third" as three
state "The fourth" as four
state "No space" as five`);
    expect(document.states.map((state) => state.label)).toEqual([
      undefined,
      undefined,
      "The third",
      "The fourth",
      "No space",
    ]);
  });

  it("shows the first description instead of the name and keeps the rest as description lines", () => {
    const { body, document } = convert('s : Name<br>"here"\ns : more\ns : and: more\nstate "T" as t\nt : extra');
    expect(body).toBe(`state "Name\\n'here'" as s
s : more
s : and: more
state "T" as t
t : extra`);
    expect(document.states[0]!.descriptions.map((item) => item.text)).toEqual(["more", "and: more"]);
  });

  it("nests composites to any depth, with the label before or after the block", () => {
    const { body, scope, dropped } = convert(`[*] --> First
First : The first
state First {
  [*] --> Second
  state "Inner" as Second {
    state Third {
      [*] --> third
      third --> [*]
    }
  }
}
state After {
  a
}
After : Later
First --> After`);
    expect(body).toBe(`state "The first" as First {
  state "Inner" as Second {
    state Third {
      state "third" as third_2
      [*] --> third_2
      third_2 --> [*]
    }
  }
  [*] --> Second
}
state "Later" as After {
  state a
}
[*] --> First
First --> After`);
    expect(scope("Second")).toEqual(["First", undefined]);
    expect(scope("Third")).toEqual(["Second", undefined]);
    // `third` and `Third` differ only in case, so the second one gets an alias.
    expect(scope("third_2")).toEqual(["Third", undefined]);
    expect(scope("a")).toEqual(["After", undefined]);
    expect(dropped).toEqual([]);
  });

  it("puts a state where it is declared, or else in the composite that mentions it", () => {
    const { body, scope } = convert(`[*] --> in
in --> out
out : Outside
state Box {
  in --> out
}`);
    expect(body).toBe(`state "Outside" as out
state Box {
  state in
}
[*] --> in
in --> out
in --> out`);
    expect(scope("in")).toEqual(["Box", undefined]);
    expect(scope("out")).toEqual([undefined, undefined]);
  });

  it("converts choice, fork and join, in both spellings", () => {
    const { body, document, dropped } = convert(`state c <<choice>>
state f [[fork]]
state j <<join>>
[*] --> f
f --> c
c --> j : n < 0
j --> [*]`);
    expect(body).toBe(`state c <<choice>>
state f <<fork>>
state j <<join>>
[*] --> f
f --> c
c --> j : n < 0
j --> [*]`);
    expect(document.states.filter((state) => !state.synthetic).map((state) => state.kind)).toEqual([
      "choice",
      "fork",
      "join",
    ]);
    expect(dropped).toEqual([]);
  });

  it("says that the text of a choice is not drawn", () => {
    expect(convert('state "Which?" as c <<choice>>\n[*] --> c').dropped).toEqual([
      'Line 2: "c" is a choice; PlantUML keeps its text but does not draw it',
    ]);
  });

  it("keeps concurrency regions, and the states and start points in each", () => {
    const { body, scope, document, dropped } = convert(`state Active {
  [*] --> NumOff
  NumOff --> NumOn : press
  --
  [*] --> CapsOff
  state Caps {
    on
  }
  CapsOff --> Caps
  --
  scroll : Scroll lock
}`);
    expect(body).toBe(`state Active {
  state NumOff
  state NumOn
  [*] --> NumOff
  NumOff --> NumOn : press
  --
  state CapsOff
  state Caps {
    state on
  }
  [*] --> CapsOff
  CapsOff --> Caps
  --
  state "Scroll lock" as scroll
}`);
    expect(scope("NumOn")).toEqual(["Active", 0]);
    expect(scope("CapsOff")).toEqual(["Active", 1]);
    expect(scope("Caps")).toEqual(["Active", 1]);
    expect(scope("on")).toEqual(["Caps", undefined]);
    expect(scope("scroll")).toEqual(["Active", 2]);
    expect(document.regions).toHaveLength(2);
    expect(dropped).toEqual([]);
  });

  it("leaves out transitions PlantUML cannot draw across regions", () => {
    const { body, dropped } = convert(`state A {
  x
  --
  y
  %% why
  y --> x
}
o --> x
o --> y
y --> A
A --> o`);
    expect(body).toBe(`state A {
  state x
  --
  state y
}
state o
o --> x
A --> o
' why`);
    expect(dropped).toEqual(
      [
        [7, "y --> x"],
        [10, "o --> y"],
        [11, "y --> A"],
      ].map(
        ([line, text]) =>
          `Line ${line}: "${text}" links a concurrency region with something outside it, which PlantUML cannot draw, and was left out`,
      ),
    );
  });

  it("writes a line inside its region when both ends are there, wherever Mermaid wrote it", () => {
    const { body } = convert("state A {\n x\n --\n y\n z\n}\ny --> z");
    expect(body).toBe("state A {\n  state x\n  --\n  state y\n  state z\n  y --> z\n}");
  });

  it("moves a line between first-region states out of the later region it was written in", () => {
    const { body, dropped } = convert("state A {\n x\n y\n --\n z\n x --> y\n}");
    expect(body).toBe("state A {\n  state x\n  state y\n  --\n  state z\n}\nx --> y");
    expect(dropped).toEqual([]);
  });

  const ONE_LINE: Array<[string, string]> = [
    ["state A { [*] --> b }", "state A {\n [*] --> b\n}"],
    ['state "Text" as A { b }', 'state "Text" as A {\n b\n}'],
    ["state A:::x{[*]-->b}", "state A:::x {\n [*]-->b\n}"],
    ["state A { [*] --> b; b --> c : go }", "state A {\n [*] --> b\n b --> c : go\n}"],
    ["state A { b : does it }", "state A {\n b : does it\n}"],
    ["state A{b;c;}", "state A {\n b\n c\n}"],
    ["state A { state B { x --> y } }", "state A {\n state B {\n  x --> y\n }\n}"],
    ["state A{state B{x}}", "state A {\n state B {\n  x\n }\n}"],
    ["state A {\n state B {\n  x --> y : go }}", "state A {\n state B {\n  x --> y : go\n }\n}"],
    ["state A {\n state B {\n  x } }", "state A {\n state B {\n  x\n }\n}"],
    ["state A { [*] --> b\n b --> c\n}", "state A {\n [*] --> b\n b --> c\n}"],
    ["state A {\n b --> c : go }", "state A {\n b --> c : go\n}"],
    ["state A { a; --; b }\nA --> d", "state A {\n a\n --\n b\n}\nA --> d"],
    ["state A { a\n --}", "state A {\n a\n --\n}"],
    ["state A { b }; state C { d } b --> C", "state A {\n b\n}\nstate C {\n d\n}\nb --> C"],
    ["state A { note right of b : set {x} }", "state A {\n note right of b : set {x}\n}"],
    ["state A { classDef y fill:#f00; b:::y }", "state A {\n classDef y fill:#f00\n b:::y\n}"],
  ];

  it.each(ONE_LINE)("reads %j like its multi-line form", (short, long) => {
    const one = convert(short);
    const many = convert(long);
    expect(one.body).toBe(many.body);
    expect(one.document.states.map((state) => [state.id, ...one.scope(state.id)])).toEqual(
      many.document.states.map((state) => [state.id, ...many.scope(state.id)]),
    );
  });

  it("converts a one-line diagram with regions, nesting and labels", () => {
    const { body, dropped } = convert(
      'state "Big {1}; one" as A { [*] --> b; b --> c : go {now}; --; state D { x --> y }; }\nA --> e : set {x}; {y}',
    );
    expect(body).toBe(`state "Big {1}; one" as A {
  state b
  state c
  [*] --> b
  b --> c : go {now}
  --
  state D {
    state x
    state y
    x --> y
  }
}
state e
A --> e : set {x}; {y}`);
    expect(dropped).toEqual([]);
  });

  it("keeps braces and semicolons of ordinary labels as text", () => {
    expect(convert("A --> B : set {x}\nA --> B : odd }; {\nB : a } b").body).toBe(`state A
state "a } b" as B
A --> B : set {x}
A --> B : odd }; {`);
    expect(convert("state S {\n A --> B : set {x}\n A --> B : a; b\n B : one } two\n}").body).toBe(`state S {
  state A
  state "one } two" as B
  A --> B : set {x}
  A --> B : a; b
}`);
  });

  it("reports what it cannot read on a line, with the line number", () => {
    const { body, dropped } = convert(`state P { a --> b b --> c }
state Q { d; what is this; e } }}
state R { note left of f }
state S { g -- h }
state T { direction LR; i } %% done
state U { accDescr { j; k } }`);
    expect(body).toBe(`state P {
}
state Q {
  state d
  state e
}
state R {
  state f
}
state S {
}
' done
state T {
  state i
}
state U {
}`);
    expect(dropped).toEqual([
      'Line 2: "a --> b b --> c" was not recognised and was left out',
      'Line 3: "what is this" was not recognised and was left out',
      'Line 3: "}" closes a block that was never opened and was left out',
      'Line 4: "note left of f" is a note with no text on its line and was left out',
      'Line 5: "g -- h" was not recognised and was left out',
      expect.stringMatching(/^Line 6: "direction LR" sets the direction inside/),
      expect.stringMatching(/^Line 7: "accDescr \{ j; k \}" is an accessibility/),
    ]);
  });

  it("starts a multi-line note or description from the last statement of a line", () => {
    const { body, dropped } = convert("state A { b; note left of b\n one }\n two\nend note\naccDescr {\n x }\n}");
    expect(body).toBe("state A {\n  state b\n  note left of b\n    one }\n    two\n  end note\n}");
    expect(dropped).toEqual([expect.stringMatching(/^Line 6: "accDescr/)]);
  });

  it("handles many braces on one line", () => {
    const nested = convert(`${"state s{".repeat(120)}leaf${"}".repeat(120)}`);
    expect(nested.dropped).toHaveLength(20);
    const many = convert(`${Array.from({ length: 150 }, (_, at) => `state s${at}{`).join("")}leaf${"}".repeat(155)}`);
    expect(many.document.states).toHaveLength(151);
    expect(many.dropped.filter((item) => item.includes("nested more than 100 deep"))).toHaveLength(50);
    expect(many.dropped.filter((item) => item.includes("never opened"))).toHaveLength(1);
    const lines = [
      "}".repeat(1990),
      "{".repeat(1990),
      ";".repeat(1990),
      "};".repeat(995),
      "{}".repeat(995),
      '"{'.repeat(995),
      "state a {".padEnd(1990, "}"),
      "state a {".padEnd(1990, ";b"),
      "state a <<".padEnd(1990, ">{"),
      'state "'.repeat(280),
      "state a{ x : ".padEnd(1990, "} "),
    ];
    const started = performance.now();
    convert(lines.flatMap((line) => [line, "}"]).join("\n"));
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("converts notes on the right and left, on one line and many", () => {
    const { body, document, dropped } = convert(`state "Long" as s {
  a
  note left of a : hi<br>there
}
note right of s : on the composite
note left of b-c
  First line

  second: "line"
end note`);
    expect(body).toBe(`state "Long" as s {
  state a
  note left of a : hi\\nthere
}
note right of s : on the composite
state "b-c" as b_c
note left of b_c
  First line

  second: 'line'
end note`);
    expect(document.notes.map((note) => [note.targetId, note.placement])).toEqual([
      ["a", "left"],
      ["s", "right"],
      ["b_c", "left"],
    ]);
    expect(document.notes[2]!.text).toBe("First line\n\nsecond: 'line'");
    expect(dropped).toEqual([]);
  });

  it.each(["end here", "- item", "!include x", "' quoted", "@enduml", "Person(a)", "class A"])(
    "keeps a note line such as %s from being read as a statement",
    (line) => {
      const { body, document } = convert(`a\nnote right of a\n  one\n  ${line}\nend note`);
      expect(body).toBe(`state a\nnote right of a : one\\n${line}`);
      expect(document.notes).toHaveLength(1);
    },
  );

  it("aliases names PlantUML cannot take, keeping them unique", () => {
    const { body, document, dropped } = convert("my-state --> a.b\na.b --> 1st\nmy_state --> My-State\n状態 --> Ænima");
    expect(body).toBe(`state "my-state" as my_state_2
state "a.b" as a_b
state "1st" as S_1st
state my_state
state "My-State" as My_State_3
state 状態
state Ænima
my_state_2 --> a_b
a_b --> S_1st
my_state --> My_State_3
状態 --> Ænima`);
    expect(document.states).toHaveLength(7);
    expect(dropped).toEqual([]);
  });

  it("aliases ids that read as another statement, and keeps longer words", () => {
    const words =
      "note state title end hide scale legend start stop class component if fork clock header node file as left json skinparam"
        .split(" ")
        .concat("Note", "END");
    const { body, document } = convert(words.map((word) => `${word} --> if_state`).join("\n"));
    for (const word of words) expect(body).toContain(`state "${word}" as S_${word}`);
    expect(body).toContain("state if_state\n");
    expect(document.states).toHaveLength(words.length + 1);
    expect(document.transitions).toHaveLength(words.length);
  });

  it("reads keyword-like ids in descriptions and declarations", () => {
    const { body } = convert("state : A\nnote : B\nclass : C\nclick : D\nstyle\nscale");
    expect(body).toBe(`state "A" as S_state
state "B" as S_note
state "C" as S_class
state "D" as click
state style
state "scale" as S_scale`);
  });

  it("drops styles but keeps the states they are on", () => {
    const { body, dropped } = convert(`classDef bad fill:#f00,color:white
[*] --> S:::bad
S:::bad --> [*]
class S, T bad
style S fill:#000
T:::bad
state U:::bad
note right of V:::bad : n`);
    expect(body).toBe("state S\nstate T\nstate U\nstate V\nnote right of V : n\n[*] --> S\nS --> [*]");
    expect(dropped).toEqual(["Lines 2, 3, 4, 5, 6, 7, 8, 9: styles and colours were left out"]);
  });

  it("carries the title, direction and empty descriptions, and reports what has no equivalent", () => {
    const { body, document, dropped } = convert(
      `direction LR
accTitle: Title
accDescr {
  about this
}
accDescr: short
click a "https://example.com"
link a "https://example.com"
hide empty description
scale 350 width
state a {
  direction TB
  b
}
state x <<history>>
what is this
}
--
note "floating" as N1
[*] --> [*]`,
      "---\ntitle: Shop\nconfig:\n  theme: dark\n---\nstateDiagram",
    );
    expect(body).toBe("title Shop\nleft to right direction\nhide empty description\nstate a {\n  state b\n}\nstate x");
    expect(document.settings).toMatchObject({
      title: "Shop",
      direction: "left-to-right",
      hideEmptyDescription: true,
    });
    expect(dropped).toEqual([
      "Front matter or directives left out: config.",
      expect.stringMatching(/^Line 8: "accTitle: Title" is an accessibility/),
      expect.stringMatching(/^Line 9: "accDescr \{" is an accessibility/),
      expect.stringMatching(/^Line 12: "accDescr: short" is an accessibility/),
      expect.stringMatching(/^Line 13: "click a .* is a link or click action/),
      expect.stringMatching(/^Line 14: "link a .* is a link or click action/),
      'Line 16: "scale 350 width" was not recognised and was left out',
      'Line 18: "direction TB" sets the direction inside a composite state, which PlantUML cannot do',
      'Line 21: "<<history>>" is not a state type Mermaid defines and was left out',
      'Line 22: "what is this" was not recognised and was left out',
      'Line 23: "}" closes a block that was never opened and was left out',
      'Line 24: "--" separates concurrency regions outside a composite state and was left out',
      'Line 25: "note "floating" as N1" was not recognised and was left out',
      'Line 26: "[*] --> [*]" joins a start to an end without a state and was left out',
    ]);
  });

  it.each([
    ["RL", "left to right direction\nstate a", ['Line 2: "direction RL" is drawn left to right']],
    ["BT", "state a", ['Line 2: "direction BT" is drawn top to bottom']],
    ["TD", "state a", []],
  ])("approximates direction %s", (direction, expected, reported) => {
    const { body, dropped } = convert(`direction ${direction}\na`);
    expect(body).toBe(expected);
    expect(dropped).toEqual(reported.map((start) => expect.stringContaining(start)));
  });

  it("keeps comments with the statement they precede, trailing ones too", () => {
    const { body, dropped } = convert(`%% first
[*] --> a %% why %% not
%% the box
state Box {
  b %% inside
  %% at the end
}
note right of a : 100%% sure
%%{init: {}}%%
%% last`);
    expect(body).toBe(`state a
note right of a : 100%% sure
' the box
state Box {
  ' inside
  state b
  ' at the end
}
' first
' why %% not
[*] --> a
' last`);
    expect(dropped).toEqual([expect.stringMatching(/^Line 10: .*directive/)]);
  });

  it("closes blocks and notes that were left open and says so", () => {
    expect(convert("state A {\nstate B {\nc")).toMatchObject({
      body: "state A {\n  state B {\n    state c\n  }\n}",
      dropped: ["A block was never closed with }; it was closed at the end of the diagram."],
    });
    expect(convert("a\nnote right of a\n text")).toMatchObject({
      body: "state a\nnote right of a : text",
      dropped: ["A note was never closed with end note; it was closed at the end of the diagram."],
    });
  });

  it("does not let labels read as another kind of diagram", () => {
    const { body } = convert("a : x ||-- y\na --> b : }o..|{\n%% ||--||");
    expect(body).not.toMatch(/\|\||\}o|\|\{/);
    expect(body).toContain("x <U+007C><U+007C>-- y");
  });

  it("stops nesting at a fixed depth without losing states", () => {
    const depth = 120;
    const { document, dropped } = convert(
      `${Array.from({ length: depth }, (_, at) => `state s${at} {`).join("\n")}\nleaf\n${"}\n".repeat(depth)}`,
    );
    expect(document.states).toHaveLength(depth + 1);
    expect(dropped).toHaveLength(depth - 100);
    expect(dropped[0]).toContain("nested more than 100 deep");
  });

  it("stays fast on long hostile lines", () => {
    const long = 1990;
    const lines = [
      " ".repeat(long),
      "a-".repeat(long / 2),
      "a.-".repeat(long / 3),
      '"'.repeat(long),
      "%".repeat(long),
      " %".repeat(long / 2),
      "-->".repeat(long / 3),
      ":::".repeat(long / 3),
      "|".repeat(long),
      "state a <<".padEnd(long, "<"),
      "state a [[".padEnd(long, "["),
      "note right of ".padEnd(long, " x"),
      "hide".padEnd(long, " "),
    ];
    const started = performance.now();
    convert(lines.flatMap((line) => [line, `state ${line}`, `a --> ${line}`, `a : ${line}`]).join("\n"));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
