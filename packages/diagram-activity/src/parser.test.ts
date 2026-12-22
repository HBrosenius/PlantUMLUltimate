import { describe, expect, it } from "vitest";
import { findActivityObjectAt, parseActivity } from "./index";

describe("activity parser", () => {
  it("rejects oversized input before applying grammar expressions", () => {
    expect(() => parseActivity(" ".repeat(100_001))).toThrow(/100,000 character limit/);
  });

  it("parses actions, decisions, loops, forks, partitions, arrows, and notes", () => {
    const source = `@startuml
start
partition "Checkout" #LightBlue {
  #PaleGreen:Validate cart; <<service>>
  if (Stock available?) then (yes)
    :Reserve stock;
  else (no)
    :Show error;
  endif
  fork
    :Charge card;
  fork again
    :Create shipment;
  end fork
  repeat
    :Poll provider;
  repeat while (Pending?) is (yes)
  -[#Blue,dashed]-> complete;
  note right #Wheat
  External call
  end note
}
stop
@enduml`;
    const document = parseActivity(source);
    expect(document.nodes.map((item) => item.kind)).toEqual([
      "start",
      "action",
      "action",
      "action",
      "action",
      "action",
      "action",
      "stop",
    ]);
    expect(document.nodes[1]).toMatchObject({
      label: "Validate cart",
      color: "#PaleGreen",
      stereotype: "service",
      partitionId: "checkout",
    });
    expect(document.controls.map((item) => item.kind)).toEqual([
      "if",
      "else",
      "endif",
      "fork",
      "fork-again",
      "end-fork",
      "repeat",
      "repeat-while",
    ]);
    expect(document.controls[1]).toMatchObject({ label: "no" });
    expect(document.arrows[0]).toMatchObject({ label: "complete", color: "#Blue", lineStyle: "dashed" });
    expect(document.notes[0]).toMatchObject({ targetId: "control-7", text: "External call", color: "#Wheat" });
    expect(document.diagnostics).toHaveLength(0);
    expect(findActivityObjectAt(document, source.indexOf("Reserve stock"))?.id).toBe("action-1");
  });

  it("diagnoses unclosed structures without dropping unknown source", () => {
    const document = parseActivity("@startuml\nwhile (More?)\n:Work;\ncustom command\n@enduml");
    expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: "unterminated-control" }));
    expect(document.unknown[0]?.text).toBe("custom command");
  });
  it("parses floating notes without attaching them to the preceding action", () => {
    const document = parseActivity("@startuml\n:A;\nfloating note left #Wheat\nIndependent\nend note\n:B;\n@enduml");
    expect(document.notes[0]).toMatchObject({
      text: "Independent",
      placement: "left",
      color: "#Wheat",
      floating: true,
    });
    expect(document.notes[0]?.targetId).toBeUndefined();
  });
});

describe("activity arrow labels", () => {
  const read = (body: string) => parseActivity(`@startuml\n${body}\n@enduml`);

  it.each([
    ["-> hello;", "hello"],
    ["->hello;", "hello"],
    ["-[#red,dashed]-> hello;", "hello"],
    ["-> [x];", "[x]"],
    ["-> a; b;", "a; b"],
    ["-> a;;", "a;"],
    ["-> a\\nb;", "a\nb"],
    ["-> ;", undefined],
    ["->", undefined],
  ])("reads %j", (line, label) => {
    const document = read(line);
    expect(document.arrows).toHaveLength(1);
    expect(document.arrows[0]!.label).toBe(label);
    expect(document.diagnostics).toEqual([]);
    expect(document.unknown).toEqual([]);
  });

  it("reads a label over several lines and nothing else from them", () => {
    const source = "@startuml\r\n-> one\r\n:two\r\nstop;\r\n:A;\r\n@enduml";
    const document = parseActivity(source);
    expect(document.arrows[0]!.label).toBe("one\n:two\nstop");
    expect(source.slice(document.arrows[0]!.sourceRange.from, document.arrows[0]!.sourceRange.to)).toBe(
      "-> one\r\n:two\r\nstop;",
    );
    expect(document.nodes.map((node) => node.label)).toEqual(["A"]);
    expect(document.unknown).toEqual([]);
  });

  it("takes the following text into the label when a comment follows the ;", () => {
    expect(read("-> a; ' note\n:B;").arrows[0]!.label).toBe("a; ' note\n:B");
  });

  it("reads the legacy bracket form, warns and leaves the next lines alone", () => {
    const document = read("-[#Blue]-> [go]\n:A;");
    expect(document.arrows[0]).toMatchObject({ label: "go", color: "#Blue" });
    expect(document.nodes.map((node) => node.label)).toEqual(["A"]);
    expect(document.diagnostics).toMatchObject([{ severity: "warning", code: "unterminated-arrow-label" }]);
  });

  it.each([
    ["--> [go]", "go"],
    ["--> go;", "go"],
    ["--> go", "go"],
    ["--> [go];", "go"],
    ["--> a\\nb", "a\nb"],
  ])("warns about %j and never takes the next lines", (line, label) => {
    const document = read(`${line}\n:A;`);
    expect(document.arrows).toMatchObject([{ label }]);
    expect(document.nodes.map((node) => node.label)).toEqual(["A"]);
    expect(document.diagnostics).toMatchObject([
      { code: "unterminated-arrow-label", message: expect.stringContaining("write -> label;") },
    ]);
  });

  it("warns about a bare --> without a label", () => {
    const document = read(":A;\n-->\n:B;");
    expect(document.arrows).toHaveLength(1);
    expect(document.arrows[0]!.label).toBeUndefined();
    expect(document.diagnostics).toMatchObject([
      {
        severity: "warning",
        code: "unterminated-arrow-label",
        message: "PlantUML draws --> with a stray -> text; write ->",
      },
    ]);
  });

  it("keeps an arrow unknown when its label never ends or runs into a note", () => {
    for (const body of ["-> open\nstop", "-> open\nnote right: hi\n:A;"]) {
      const document = read(body);
      expect(document.arrows).toEqual([]);
      expect(document.unknown[0]?.text).toBe("-> open");
    }
  });
});

describe("activity arrow labels on hostile input", () => {
  it("stays linear on many unfinished labels and many multi-line ones", () => {
    const started = Date.now();
    const open = parseActivity(`@startuml\n${"->x\n".repeat(24_000)}@enduml`);
    expect([open.arrows.length, open.unknown.length]).toEqual([0, 24_000]);
    expect(parseActivity(`@startuml\n${"->x\ny;\n".repeat(14_000)}@enduml`).arrows).toHaveLength(14_000);
    const long = parseActivity(`@startuml\n->x\n${"y\n".repeat(48_000)};\n@enduml`);
    expect(long.arrows).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("activity repeat loop labels", () => {
  it.each([
    ["repeat while (ok?) is (yes) not (no)", "ok?", "yes", "no"],
    ["repeat while (ok?) not (no);", "ok?", undefined, "no"],
    ["repeat while (f(x)) is (a (b)) not (c (d))", "f(x)", "a (b)", "c (d)"],
    ["repeat while (ok?);", "ok?", undefined, undefined],
    ["repeat while (ok?) is (yes)", "ok?", "yes", undefined],
  ])("reads %j", (line, condition, label, exitLabel) => {
    const control = parseActivity(`@startuml\nrepeat\n:A;\n${line}\n@enduml`).controls[1]!;
    expect([control.kind, control.condition, control.label, control.exitLabel]).toEqual([
      "repeat-while",
      condition,
      label,
      exitLabel,
    ]);
  });
});

describe("activity while loop labels", () => {
  it.each([
    ["while (ok?) is (yes)", "ok?", "yes"],
    ["while (f(x)) is (a (b))", "f(x)", "a (b)"],
    ["while (ok?)", "ok?", undefined],
  ])("reads %j", (line, condition, label) => {
    const [control] = parseActivity(`@startuml\n${line}\n:A;\nendwhile\n@enduml`).controls;
    expect([control!.kind, control!.condition, control!.label]).toEqual(["while", condition, label]);
  });
});

describe("activity parser line endings", () => {
  it("parses CRLF sources like LF sources", () => {
    const source =
      "@startuml\nstart\n:Validate order;\nif (valid?) then (yes)\n:Ship;\nelse (no)\n:Reject;\nendif\nstop\n@enduml\n";
    const lf = parseActivity(source);
    const crlf = parseActivity(source.replace(/\n/g, "\r\n"));
    expect(crlf.nodes.map((node) => node.kind)).toEqual(lf.nodes.map((node) => node.kind));
    expect(crlf.controls.map((control) => control.kind)).toEqual(lf.controls.map((control) => control.kind));
    expect(crlf.unknown).toEqual([]);
  });
});
