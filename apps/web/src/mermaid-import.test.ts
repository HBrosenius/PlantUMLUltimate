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
