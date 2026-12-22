import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { describe, expect, it } from "vitest";
import { detectMermaid } from "./detect";
import { walkActivity } from "./flowchart-testing";
import { parseFlowchart } from "./flowchart-parser";
import { convertMermaid } from "./mermaid-converter";
import { Report } from "./types";

function read(text: string) {
  return parseFlowchart(detectMermaid(text)!, new Report());
}

function converted(body: string, header = "flowchart TD") {
  const result = convertMermaid(`${header}\n${body}`);
  if (!("source" in result)) throw new Error(`not converted: ${JSON.stringify(result)}`);
  const lines = result.source.trimEnd().split("\n");
  expect([lines[0], lines.at(-1)]).toEqual(["@startuml", "@enduml"]);
  return { ...result, body: lines.slice(1, -1).join("\n") };
}

/** Every link of the chart, with the two markers folded into the walker's names, against the walked text. */
function checkActivity(text: string, source: string) {
  const graph = read(text);
  const incoming = new Set(graph.edges.map((edge) => edge.to));
  const outgoing = new Set(graph.edges.map((edge) => edge.from));
  const markers = new Set<string>();
  const name = (id: string) => {
    const node = graph.nodes.get(id)!;
    const label = node.label ?? node.id;
    const shaped = ["circle", "doublecircle", "stadium"].includes(node.shape);
    if (shaped && /^start$/i.test(label) && !incoming.has(id) && outgoing.has(id)) markers.add("start");
    else if (shaped && /^(?:end|stop)$/i.test(label) && !outgoing.has(id)) markers.add("stop");
    else return label;
    return /^start$/i.test(label) ? "start" : "stop";
  };
  const expected = graph.edges.map((edge) => `${name(edge.from)} -> ${name(edge.to)} : ${edge.label}`);
  const walked = walkActivity(source).filter(
    (edge) => (edge.from !== "start" || markers.has("start")) && (edge.to !== "stop" || markers.has("stop")),
  );
  expect(walked.map((edge) => `${edge.from} -> ${edge.to} : ${edge.label}`).sort()).toEqual(expected.sort());
  // A drawn line style is never on the wrong link.
  for (const edge of walked.filter((item) => item.style !== "solid")) {
    const style = edge.style === "bold" ? "thick" : edge.style;
    expect(
      graph.edges.some((item) => name(item.from) === edge.from && name(item.to) === edge.to && item.style === style),
    ).toBe(true);
  }
  // Every node is written once.
  const texts = parseActivity(source);
  const written =
    texts.nodes.filter((node) => node.kind === "action").length +
    texts.controls.filter((control) => ["if", "switch", "while", "repeat-while"].includes(control.kind)).length;
  expect(written + markers.size).toBe(graph.nodes.size);
}

function activity(body: string, header = "flowchart TD") {
  const result = converted(body, header);
  expect(result.kind, result.dropped.join("\n")).toBe("activity");
  const document = parseActivity(result.source);
  expect(document.diagnostics).toEqual([]);
  expect(document.unknown).toEqual([]);
  checkActivity(`${header}\n${body}`, result.source);
  return { ...result, document };
}

/** The Component result must be the Mermaid graph, node for node and link for link, as the app parses it. */
function component(body: string, header = "flowchart TD") {
  const result = converted(body, header);
  expect(result.kind).toBe("component");
  const document = parseClassDiagram(result.source);
  expect(document.diagnostics).toEqual([]);
  expect(document.unknown).toEqual([]);
  const graph = read(`${header}\n${body}`);
  const empty = [...graph.subgraphs.values()].filter(
    (subgraph) =>
      ![...graph.nodes.values()].some((node) => node.subgraph === subgraph) &&
      ![...graph.subgraphs.values()].some((other) => other.parent === subgraph),
  );
  expect(document.entities).toHaveLength(graph.nodes.size + empty.length);
  expect(document.packages).toHaveLength(graph.subgraphs.size - empty.length);
  // The app's ids are the aliases, lowercased; match them to the Mermaid ids through the declaration order.
  const byId = new Map<string, string>();
  const shown = (text: string) =>
    text
      .replace(/\\n/g, "\n")
      .replace(/<U\+([0-9A-F]{4})>/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
  for (const entity of [...document.entities, ...document.packages]) byId.set(entity.id, shown(entity.label));
  const title = (id: string) => (graph.subgraphs.get(id)?.title ?? graph.nodes.get(id)!.label ?? id).replace(/"/g, "'");
  expect(
    document.relationships.map((item) => `${byId.get(item.from)} -> ${byId.get(item.to)} : ${shown(item.label ?? "")}`),
  ).toEqual(graph.edges.map((edge) => `${title(edge.from)} -> ${title(edge.to)} : ${edge.label.replace(/"/g, "'")}`));
  return { ...result, document };
}

const why = (reason: string) =>
  `This flowchart became a Component diagram, not an Activity diagram, because ${reason}.`;

describe("flowchart to Activity", () => {
  it.each(["flowchart", "flowchart TD", "flowchart TB", "graph TD", "graph"])(
    "converts a sequence after %s",
    (header) => {
      const { body, dropped } = activity("A[One] --> B(Two)\nB --> C", header);
      expect(body).toBe("start\n:One;\n:Two;\n:C;\nstop");
      expect(dropped).toEqual([]);
    },
  );

  it("reads statements after the header, split by semicolons", () => {
    const result = convertMermaid("graph TD; A-->B; B-->C;");
    expect("source" in result && result.source).toBe("@startuml\nstart\n:A;\n:B;\n:C;\nstop\n@enduml\n");
  });

  it("writes a decision as if, with the link labels on its branches", () => {
    const { body } = activity("a --> d{Ok (now)?}\nd -->|Yes| b\nd -->|No| c");
    expect(body).toBe(`start
:a;
if (Ok <U+0028>now<U+0029>?) then (Yes)
  :b;
  stop
else (No)
  :c;
  stop
endif`);
  });

  it("closes a decision where its branches meet, and lets one branch skip ahead", () => {
    const { body } = activity("d{q} -->|y| a\nd -->|n| m\na --> m\nm --> z");
    expect(body).toBe(`start
if (q) then (y)
  :a;
else (n)
endif
:m;
:z;
stop`);
  });

  it("nests decisions and continues after a branch that only ends", () => {
    const { body } = activity("d{one} -->|bad| x[Fail]\nd -->|ok| e{two}\ne -->|l| l\ne -->|r| r\nl --> m\nr --> m");
    expect(body).toBe(`start
if (one) then (bad)
  :Fail;
  stop
else (ok)
  if (two) then (l)
    :l;
  else (r)
    :r;
  endif
  :m;
  stop
endif`);
  });

  it("writes three or more branches as switch", () => {
    const { body } = activity("d{q} -->|a| x\nd -->|b| y\nd --> m\nx --> m\ny --> m");
    expect(body).toBe(`start
switch (q)
case (a)
  :x;
case (b)
  :y;
case ()
endswitch
:m;
stop`);
  });

  it("writes a decision that leads back as a while loop", () => {
    const { body } = activity("s --> r{Approved?}\nr -->|No| fix\nfix --> r\nr -->|Yes| p[Publish]");
    expect(body).toBe(`start
:s;
while (Approved?) is (No)
  :fix;
endwhile (Yes)
:Publish;
stop`);
  });

  it("writes a decision at the end of a loop as repeat, with the label of the way back", () => {
    const { body } = activity("s --> a\na --> b\nb --> d{Again?}\nd -->|yes| a\nd --> z");
    expect(body).toBe(`start
:s;
repeat
  :a;
  :b;
repeat while (Again?) is (yes)
:z;
stop`);
  });

  it("writes unlabelled branches of a plain step that rejoin as fork", () => {
    const { body } = activity("a --> b & c\nb & c --> d");
    expect(body).toBe("start\n:a;\nfork\n  :b;\nfork again\n  :c;\nend fork\n:d;\nstop");
  });

  it("turns circle and stadium Start, End and Stop nodes into the markers, and nothing else", () => {
    expect(activity("s((Start)) --> a\na --> e([End])").body).toBe("start\n:a;\nstop");
    expect(activity("s([start]) --> a\na --> e(((Stop)))").body).toBe("start\n:a;\nstop");
    expect(activity("Start --> a\na --> e((Done))").body).toBe("start\n:Start;\n:a;\n:Done;\nstop");
    expect(activity("a((Start))").body).toBe("start\n:Start;\nstop");
  });

  it("wraps a subgraph whose steps are one unbroken part in a partition, nested ones too", () => {
    const { body, document } = activity(
      "a --> b\nsubgraph o [Outer]\n  b --> c\n  subgraph Inner\n    d{q} -->|y| e\n    d -->|n| f\n  end\nend\nc --> d\ne & f --> g",
    );
    expect(body).toBe(`start
:a;
partition "Outer" {
  :b;
  :c;
  partition "Inner" {
    if (q) then (y)
      :e;
    else (n)
      :f;
    endif
  }
}
:g;
stop`);
    expect(document.partitions.map((partition) => partition.label)).toEqual(["Outer", "Inner"]);
  });

  it("draws dotted and thick links with arrow styles and reports the ones it cannot place", () => {
    const { body, dropped } = activity("a -.-> b\nb ==> c");
    expect(body).toBe("start\n:a;\n-[dotted]->\n:b;\n-[bold]->\n:c;\nstop");
    expect(dropped).toEqual([]);
    const merge = activity("d{q} --> a\nd --> m\na -.-> m");
    expect(merge.dropped).toEqual(["Line 4: dotted or thick links here are drawn as plain arrows"]);
  });

  it("reports directions and shapes once", () => {
    const { dropped } = activity("a[(db)] --> b{{hex}}\nb --> c>odd]", "flowchart LR");
    expect(dropped).toEqual([
      "Line 1: Activity diagrams run top to bottom; LR was not kept.",
      "Lines 2, 3: node shapes with no Activity equivalent were drawn as plain steps",
    ]);
  });

  it("keeps text that PlantUML or the app would read as something else", () => {
    const labels = [
      "a;b;",
      "x|",
      "y>",
      "z]",
      "[*] --> q",
      "Person(a)",
      "||--o{",
      "class X",
      "state x",
      "@5",
      "!include <C4/C4_Context>",
      "50% C:\\new",
    ];
    const { document } = activity(labels.map((label, at) => `n${at}["${label}"] --> n${at + 1}`).join("\n"));
    const shown = document.nodes
      .filter((node) => node.kind === "action")
      .map((node) =>
        node.label.replace(/<U\+([0-9A-F]{4})>/g, (_, code: string) => String.fromCharCode(parseInt(code, 16))),
      );
    expect(shown.slice(0, labels.length)).toEqual(labels);
  });

  it("writes the title and comments", () => {
    const result = converted("%% first\n a --> b\n%% last", "---\ntitle: My [*] chart\nconfig: x\n---\nflowchart TD");
    expect(result.body).toBe("title My <U+005B>*] chart\nstart\n' first\n:a;\n:b;\nstop\n' last");
    expect(result.dropped).toEqual(["Front matter or directives left out: config."]);
  });
});

describe("flowchart to Component", () => {
  it.each([
    ["a --> c\nb --> c", "it has more than one starting step"],
    ["a --> b\nb --> a", "it has no single starting step"],
    ["a -->|go| b", "a link that is not a branch of a decision has a label, which Activity cannot keep (line 2)"],
    ["a -->|x| b\na -->|y| c", '"a" has labelled links out but is not a decision shape'],
    ["a --- b", "it has a link without an arrowhead (line 2)"],
    ["a <--> b", "it has a two-way, circle or cross link (line 2)"],
    ["a ~~~ b", "it has an invisible link (line 2)"],
    ["subgraph s\n a\nend\nb --> s", "a link starts or ends at a subgraph (line 5)"],
    ["a --> b & c", 'the parallel branches from "a" do not rejoin'],
    ["a --> b\na --> b", "two links join the same pair of nodes (line 3)"],
    ["s --> a\na --> b\nb --> a", "some steps are in a loop that never ends"],
    [
      "s --> a\na --> d{q}\nd -->|no| a\nd -->|yes| z",
      "the link that leaves the repeat loop has a label, which the app cannot keep (line 5)",
    ],
    ["s --> a\ns --> b\na --> b\nb --> a\na --> z", "it has a loop that can be entered in more than one place"],
    [
      "s --> d{q}\nd --> a\nd --> b\na --> c\na --> e\nb --> e\nc --> z\ne --> z",
      'the paths through "e" do not nest cleanly',
    ],
    ["subgraph s\n a\n c\nend\na --> b --> c", 'the steps of subgraph "s" are not one unbroken part'],
    ["subgraph s\nend\na --> b", 'subgraph "s" has no steps of its own'],
  ])("keeps the graph of %j", (body, reason) => {
    expect(component(body).dropped).toContain(why(reason));
  });

  it("maps shapes, links and subgraphs", () => {
    const { body, dropped } = component(
      [
        'subgraph one ["The first"]',
        "  d{Ok?} -->|y| db[(Store)]",
        "  subgraph two",
        "    q@{ shape: das, label: Queue }",
        "  end",
        "end",
        "d -.-> q",
        "d ==> f@{ shape: doc }",
        "d --- c((Round))",
        "d <--> h{{Hex}}",
        "d --x h",
        "one -.-> x",
        "d -. n .- x",
        "d === x",
      ].join("\n"),
      "flowchart LR",
    );
    expect(body).toBe(`left to right direction
package "The first" as one {
  component "Ok?" as d <<decision>>
  database "Store" as db
  package "two" as two {
    queue "Queue" as q
  }
}
file "f" as f
component "Round" as c
component "Hex" as h
component "x" as x
d --> db : y
d ..> q
d -[bold]-> f
d -- c
d <--> h
d --x h
one ..> x
d .. x : n
d -[bold]- x`);
    expect(dropped.slice(1)).toEqual([
      "Line 3: decision nodes are drawn as components marked «decision»",
      "Lines 10, 11: other node shapes are drawn as components",
    ]);
  });

  it("gives ids that are keywords, hold dashes or clash a safe alias", () => {
    const { body } = component("start --> A-1\nA_1 --> a_1\nnode --- note[start]");
    expect(body).toBe(`component "start" as N_start
component "A-1" as A_1_4
component "A_1" as A_1_2
component "a_1" as a_1_3
component "node" as N_node
component "start" as N_note
N_start --> A_1_4
A_1_2 --> a_1_3
N_node -- N_note`);
  });

  it("does not let an alias collide with another node's text", () => {
    component('A["B"] --- B["A"]\nC["a_2"] --- a_2');
  });

  it("is still a Component diagram when it only holds databases", () => {
    const { body } = component("a[(x)] --- b[(y)]");
    expect(body).toBe('component "x" as a <<database>>\ndatabase "y" as b\na -- b');
    expect(converted("a[(x)] --- b[(y)]").dropped).toContain(
      "Line 2: a database is drawn as a component marked «database»",
    );
  });
});

describe("reading flowcharts", () => {
  const shapes = [
    "A[t]",
    "A(t)",
    "A([t])",
    "A[[t]]",
    "A[(t)]",
    "A((t))",
    "A>t]",
    "A{t}",
    "A{{t}}",
    "A[/t/]",
    "A[\\t\\]",
    "A[/t\\]",
    "A[\\t/]",
    "A(((t)))",
    "A(-t-)",
    'A["t"]',
    'A@{ shape: cyl, label: "t" }',
    'A@{\n  shape: rect\n  label: "t"\n}',
  ];
  it.each(shapes)("reads the label of %s", (node) => {
    expect(read(`flowchart TD\n${node}`).nodes.get("A")!.label).toBe("t");
  });

  it.each([
    ["A-->B", "solid", "arrow", "none", ""],
    ["A --- B", "solid", "none", "none", ""],
    ["A ----> B", "solid", "arrow", "none", ""],
    ["A-.->B", "dotted", "arrow", "none", ""],
    ["A -.- B", "dotted", "none", "none", ""],
    ["A -..-> B", "dotted", "arrow", "none", ""],
    ["A==>B", "thick", "arrow", "none", ""],
    ["A === B", "thick", "none", "none", ""],
    ["A --o B", "solid", "circle", "none", ""],
    ["A---oB", "solid", "circle", "none", ""],
    ["A --- oB", "solid", "none", "none", ""],
    ["A --x B", "solid", "cross", "none", ""],
    ["A <--> B", "solid", "arrow", "arrow", ""],
    ["A o--o B", "solid", "circle", "circle", ""],
    ["A x--x B", "solid", "cross", "cross", ""],
    ["A ~~~ B", "invisible", "none", "none", ""],
    ["A-->|te;xt|B", "solid", "arrow", "none", "te;xt"],
    ['A -->|"a|b"| B', "solid", "arrow", "none", "a|b"],
    ["A-- a - b -->B", "solid", "arrow", "none", "a - b"],
    ["A -- text --- B", "solid", "none", "none", "text"],
    ["A -. text .-> B", "dotted", "arrow", "none", "text"],
    ["A == text ==> B", "thick", "arrow", "none", "text"],
    ["A e1@--> B", "solid", "arrow", "none", ""],
  ])("reads %j", (line, style, head, tail, label) => {
    const [edge] = read(`flowchart TD\n${line}`).edges;
    expect([edge!.style, edge!.head, edge!.tail, edge!.label]).toEqual([style, head, tail, label]);
    expect(edge!.from).toBe("A");
    expect(edge!.to).toBe(line.endsWith(" oB") ? "oB" : "B");
  });

  it("reads chains, groups, dashed and dotted ids, and text in several forms", () => {
    const graph = read(
      'flowchart TD\nmy-node.x --> b & c --> d\nb["`**Bold**\nnext`"]\nc["a<br/>#quot;b#35; &amp; [x] é"]',
    );
    expect(graph.edges.map((edge) => `${edge.from}>${edge.to}`)).toEqual(["my-node.x>b", "my-node.x>c", "b>d", "c>d"]);
    expect(graph.nodes.get("b")!.label).toBe("**Bold**\nnext");
    expect(graph.nodes.get("c")!.label).toBe('a\n"b# & [x] é');
  });

  it.each(["My; group", '"My; group"'])("keeps a semicolon in the subgraph title [%s]", (title) => {
    const body = `subgraph S [${title}]\n  A\nend\nB --> S`;
    expect(read(`flowchart TD\n${body}`).subgraphs.get("S")!.title).toBe("My; group");
    const result = component(body);
    expect(result.body).toContain('package "My; group" as S {');
    expect(result.body).toContain("B --> S");
    expect(result.dropped).toHaveLength(1);
  });

  it("reads statements after a bracketed title on one line, and after an unclosed bracket", () => {
    const closed = activity("subgraph S [My; group]; A --> B; end");
    expect(closed.body).toBe('start\npartition "My; group" {\n  :A;\n  :B;\n}\nstop');
    expect(closed.dropped).toEqual([]);
    const open = read("flowchart TD\nsubgraph S [My; A --> B; end\nC");
    expect(open.edges.map((edge) => `${edge.from}>${edge.to}`)).toEqual(["A>B"]);
    expect([...open.nodes.keys()]).toEqual(["A", "B", "C"]);
    expect(open.nodes.get("C")!.subgraph).toBeUndefined();
  });

  it("skips accessibility blocks and directives that close within a block's length", () => {
    const { body, dropped } = converted("accDescr {\n  x\n}\n%%{init: {\n}}%%\na --> b");
    expect(body).toBe("start\n:a;\n:b;\nstop");
    expect(dropped).toHaveLength(2);
  });

  it("reports what it leaves out, with line numbers", () => {
    const { dropped } = converted(
      [
        "a:::big --> b",
        "classDef big fill:#f00",
        "linkStyle 0 stroke:red",
        "click a callback",
        "accTitle: hi",
        "accDescr {",
        "  text",
        "}",
        "%%{init: {}}%%",
        "a --> ",
        "end",
        "x e1@--> y",
        "e1@{ animate: true }",
        'c@{ icon: "fa:user", label: "U" }',
      ].join("\n"),
    );
    expect(dropped).toEqual([
      'Line 5: "click a callback" is a link or click action and was left out',
      'Line 6: "accTitle: hi" is an accessibility description, which PlantUML has no equivalent for',
      'Line 7: "accDescr {" is an accessibility description, which PlantUML has no equivalent for',
      'Line 10: "%%{init: {}}%%" is a Mermaid directive (configuration) and was left out',
      'Line 11: "a -->" was not recognised and was left out',
      'Line 12: "end" closes a subgraph that was never opened and was left out',
      expect.stringContaining("because it has more than one starting step"),
      "Lines 2, 3, 4: styles and colours were left out",
      "Lines 13, 14: edge ids (and anything attached to them) were left out",
      "Line 15: icons and images were left out",
    ]);
  });
});

it("keeps every link of random charts, whichever diagram they become", () => {
  let seed = 7;
  const random = (limit: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  let nested = 0;
  const written = new Set<string>();
  for (let round = 0; round < 1500; round++) {
    const size = 2 + random(7);
    const lines: string[] = [];
    const out = new Set<string>();
    // A spine from n0, then a few extra links forward and back.
    for (let at = 1; at < size; at++) out.add(`${random(at)} ${at}`);
    for (let extra = random(4); extra > 0; extra--) {
      const from = random(size);
      const to = random(10) < 3 ? 1 + random(size - 1) : from + 1 + random(size);
      if (to > 0 && to < size) out.add(`${from} ${to}`);
    }
    const degree = new Map<string, number>();
    for (const pair of out) degree.set(pair.split(" ")[0]!, (degree.get(pair.split(" ")[0]!) ?? 0) + 1);
    for (let at = 0; at < size; at++)
      lines.push((degree.get(`${at}`) ?? 0) > 1 && random(3) > 0 ? `n${at}{q${at}}` : `n${at}[s${at}]`);
    for (const pair of out) {
      const [from, to] = pair.split(" ");
      const label = lines[Number(from)]!.includes("{") && random(2) ? `|l${to}|` : "";
      lines.push(`n${from} ${random(8) ? "-->" : "-.->"}${label} n${to}`);
    }
    const body = lines.join("\n");
    if (converted(body).kind === "activity") {
      const { document } = activity(body);
      for (const control of document.controls) written.add(control.kind);
      nested++;
    } else component(body);
  }
  // The generator must exercise the Activity writer, not only the fallback.
  expect(nested).toBeGreaterThan(300);
  expect([...written]).toEqual(expect.arrayContaining(["if", "switch", "fork", "while", "repeat", "repeat-while"]));
});

describe("hostile input", () => {
  const big = (line: string, count: number) => Array.from({ length: count }, () => line).join("\n");
  it.each([
    ["dashes", big(`a ${"-".repeat(1990)}`, 200)],
    ["unclosed brackets", big(`a${"[".repeat(1990)}`, 200)],
    ["unclosed quotes", big('a["', 20000)],
    ["unclosed attributes", big("a@{", 20000)],
    ["unclosed inline text", big(`a -- ${"-x".repeat(900)}`, 200)],
    ["dotted runs", big(`a -. ${".".repeat(1900)}`, 200)],
    ["unclosed pipes", big(`a -->|${'"'.repeat(1900)}`, 200)],
    ["wide groups", big(`${"a&".repeat(400)}a --> ${"b&".repeat(400)}b`, 20)],
    ["deep subgraphs", `${big("subgraph s", 5000)}\na --> b`],
    ["a long chain", Array.from({ length: 1500 }, (_, at) => `n${at} --> n${at + 1}`).join("\n")],
    ["many guards", Array.from({ length: 90 }, (_, at) => `d${at}{q} --> d${at + 1}\nd${at} --> x${at}`).join("\n")],
    ["nested choices", Array.from({ length: 99 }, (_, at) => `d${at}{q} --> d${at + 1}\nd${at} --> m`).join("\n")],
    [
      "nested loops",
      Array.from(
        { length: 90 },
        (_, at) => `n${at} --> n${at + 1}\nn${179 - at}{q} --> n${at}\nn${179 - at} --> n${180 - at}`,
      ).join("\n"),
    ],
    ["same names", big("a-1 --- a.1", 2000)],
    ["unclosed accessibility blocks", big("accDescr {", 80000)],
    ["unclosed directives", big("%%{", 200000)],
    ["unclosed subgraph titles", big(`subgraph s [${"[".repeat(1900)}`, 400)],
  ])("stays fast on %s", (_, body) => {
    const before = performance.now();
    const result = convertMermaid(`flowchart TD\n${body}`);
    expect("source" in result).toBe(true);
    expect(performance.now() - before).toBeLessThan(3000);
  });

  it("keeps what follows an accessibility block that is never closed", () => {
    expect(converted("accDescr {\na --> b").body).toBe("start\n:a;\n:b;\nstop");
  });

  it("reports and skips an overlong line", () => {
    const { dropped, body } = converted(`a --> b\nc["${"x".repeat(2001)}"]`);
    expect(body).toBe("start\n:a;\n:b;\nstop");
    expect(dropped[0]).toMatch(/^Line 3: .* is longer than 2000 characters and was left out$/);
  });
});
