import { detectDiagramKind } from "@plantuml-studio/review-core";
import { expect, it } from "vitest";
import { convertMermaidToFile } from "./mermaid-import";

it("opens a converted Class diagram as Class, even with members that look like other diagrams", async () => {
  const words = "start stop kill fork split repeat component node file folder clock network".split(" ");
  const members = words.flatMap((word) => [word, `${word} x`, `${word}(a)`]).join("\n  ");
  for (const text of [
    "classDiagram\nA --> B",
    'classDiagram\nNode --> File\nCloud "1" --o "*" Component : use (it)',
    `classDiagram\nclass A {\n  ${members}\n}`,
  ]) {
    const result = await convertMermaidToFile(text, "model.mmd");
    if (!("file" in result)) throw new Error("not converted");
    expect(result.file.fileName).toBe("model.puml");
    expect(result.report.kind).toBe("class");
    expect(detectDiagramKind(result.file.source!)).toBe("class");
  }
});

it("opens a converted State diagram as State, even without [*] and with text that looks like other diagrams", async () => {
  const words = "class interface component node file start stop fork split usecase note title robust network".split(
    " ",
  );
  for (const text of [
    "stateDiagram\nidle",
    "stateDiagram-v2\nA --> B",
    "stateDiagram\nstate Box {\n  a\n  --\n  b\n}",
    `stateDiagram\n${words.map((word) => `${word} --> ${word}_2\n${word} : ${word}`).join("\n")}`,
    "stateDiagram\nclass : x ||--o{ y\nclass --> B : }o..|| z",
    'stateDiagram\nA : Person(x, "y")\nnote right of A\n  Person(a)\n  class B\n  component c\n  @5\n  robust r\nend note',
    "stateDiagram\n%% ||--|| \nentity\n%% !include <C4/C4_Context>",
  ]) {
    const result = await convertMermaidToFile(text, "model.mmd");
    if (!("file" in result)) throw new Error("not converted");
    expect(result.file.fileName).toBe("model.puml");
    expect(result.report.kind).toBe("state");
    expect(detectDiagramKind(result.file.source!)).toBe("state");
  }
});

it("opens a converted flowchart as Activity or Component, even with text that looks like other diagrams", async () => {
  const labels = [
    "Person(a)",
    "||--o{",
    "class X",
    "[*] --> x",
    "@5",
    "state x",
    "!include <C4/C4_Context>",
    "component c",
  ];
  const nodes = labels.map((label, at) => `n${at}["${label}"]`).join(" --> ");
  const words = "class state component node file start stop fork split repeat usecase database queue".split(" ");
  for (const [text, kind] of [
    ["flowchart TD\nA", "activity"],
    [`flowchart TD\n${nodes}`, "activity"],
    [`flowchart TD\nd{"Person(a)"} -->|"[*] -->"| a["class X"]\nd -->|"}o..||"| b["state x"]`, "activity"],
    [`flowchart TD\na -->|"[*] --> b : x"| b\nb -->|"}o..||"| c\nc -->|"class X"| d\nd -->|"Person(a)"| e`, "activity"],
    [`flowchart TD\n%% ||--|| [*] -->\n${words.join(" --> ")}`, "activity"],
    ["flowchart TD\nA --- B", "component"],
    ["flowchart TD\nA[(a)] --- B[(b)]", "component"],
    [`flowchart TD\n${words.map((word) => `${word} --- ${word}_2`).join("\n")}`, "component"],
    [`flowchart TD\n${nodes}\nn0 -->|"||--o{ [*] -->"| n2`, "component"],
  ]) {
    const result = await convertMermaidToFile(text!, "chart.mmd");
    if (!("file" in result)) throw new Error("not converted");
    expect(result.file.fileName).toBe("chart.puml");
    expect(result.report.kind, text).toBe(kind);
    expect(detectDiagramKind(result.file.source!), result.file.source).toBe(kind);
  }
});

it("opens a converted mindmap as Mindmap, even with text that looks like other diagrams", async () => {
  const labels = ["@startgantt", "@startwbs", "@startuml", "[*] --> x", "||--o{", "class X", "participant A"];
  for (const text of [
    "mindmap",
    "mindmap\n  root((Person(a)))",
    `---\ntitle: "@startgantt"\n---\nmindmap\n  root\n    ${labels.join("\n    ")}\n    %% @startwbs`,
    `mindmap\n  root\n    a["\`${labels.join("\n")}\`"]`,
  ]) {
    const result = await convertMermaidToFile(text, "ideas.mmd");
    if (!("file" in result)) throw new Error("not converted");
    expect(result.file.fileName).toBe("ideas.puml");
    expect(result.report.kind).toBe("mindmap");
    expect(detectDiagramKind(result.file.source!), result.file.source).toBe("mindmap");
  }
});
