import { describe, expect, it } from "vitest";
import { detectMermaid, isMermaidFileName, looksLikeMermaid } from "./detect";

describe("detectMermaid", () => {
  it.each([
    ["sequenceDiagram", "sequence"],
    ["gantt", "gantt"],
    ["classDiagram", "class"],
    ["classDiagram-v2", "class"],
    ["stateDiagram", "state"],
    ["stateDiagram-v2", "state"],
    ["flowchart TD", "flowchart"],
    ["flowchart LR", "flowchart"],
    ["graph TB", "flowchart"],
    ["graph", "flowchart"],
    ["mindmap", "mindmap"],
    ["erDiagram", "er"],
    ["journey", "journey"],
    ["pie showData", "pie"],
    ["gitGraph", "git"],
    ["C4Context", "c4"],
  ])("recognises %s as %s", (header, kind) => {
    expect(detectMermaid(`${header}\n  A --> B`)?.kind).toBe(kind);
  });

  it("skips blank lines, % comments and directives before the header", () => {
    const found = detectMermaid("\n%% a comment\n%%{init: {'theme':'dark'}}%%\n\nsequenceDiagram\nA->>B: hi");
    expect(found?.kind).toBe("sequence");
    expect(found?.frontMatterIgnored).toEqual(["%%{…}%% directive"]);
    expect(found?.lines[0]).toEqual({ number: 6, text: "A->>B: hi" });
  });

  it("reads front matter and keeps line numbers of the original text", () => {
    const found = detectMermaid("---\ntitle: My plan\nconfig:\n  theme: dark\n---\ngantt\n  title Other");
    expect(found?.kind).toBe("gantt");
    expect(found?.frontMatterTitle).toBe("My plan");
    expect(found?.frontMatterIgnored).toEqual(["config"]);
    expect(found?.lines).toEqual([{ number: 7, text: "title Other" }]);
  });

  it("unwraps a ```mermaid fence and stops at the closing fence", () => {
    const found = detectMermaid("```mermaid\nsequenceDiagram\n  A->>B: x\n```\nTrailing prose");
    expect(found?.kind).toBe("sequence");
    expect(found?.lines.map((line) => line.text)).toEqual(["A->>B: x"]);
  });

  it("handles CRLF and a BOM", () => {
    expect(detectMermaid("﻿sequenceDiagram\r\nA->>B: x\r\n")?.lines).toEqual([
      { number: 2, text: "A->>B: x" },
      { number: 3, text: "" },
    ]);
  });

  it.each([
    "@startuml\nA -> B\n@enduml",
    "hello",
    "",
    "gantt chart of things",
    "---\ntitle: x",
    "sequenceDiagram extra words",
  ])("rejects %j", (text) => {
    expect(looksLikeMermaid(text)).toBe(false);
  });

  it("recognises Mermaid file names", () => {
    expect(isMermaidFileName("plan.MMD")).toBe(true);
    expect(isMermaidFileName("plan.mermaid")).toBe(true);
    expect(isMermaidFileName("plan.puml")).toBe(false);
  });
});

it("keeps the statements written after a flowchart header", () => {
  const found = detectMermaid(`graph TD; A-->B; ${"C --> D; ".repeat(20)}`)!;
  expect([found.kind, found.header]).toEqual(["flowchart", "graph TD"]);
  expect(found.lines[0]!.number).toBe(1);
  expect(found.lines[0]!.text.startsWith("A-->B; C --> D;")).toBe(true);
});
