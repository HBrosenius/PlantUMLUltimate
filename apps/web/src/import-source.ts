import { detectDiagramKind } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";

/** Every PlantUML family has the same shape: `@start<family>` … `@end<family>` (uml, gantt, json, salt, ditaa...). */
const START = /^\s*@start([a-z][a-z0-9]*)\b/gim;
const END = /^\s*@end([a-z][a-z0-9]*)\b/gim;

/** The kind a file opens as. An empty `@startuml` is a blank Sequence; every other family has a kind of its own. */
export function importedDiagramKind(source: string): DiagramKind {
  if (new TextEncoder().encode(source).length > 500_000)
    throw new Error("PlantUML source exceeds the 500 kB text limit.");
  const starts = [...source.matchAll(START)];
  if (starts.length !== 1)
    throw new Error("Import one PlantUML diagram with an @start line, such as @startuml, @startgantt or @startjson.");
  const family = starts[0]![1]!.toLowerCase();
  const ends = [...source.matchAll(END)];
  if (ends.length !== 1 || ends[0]![1]!.toLowerCase() !== family || ends[0]!.index! <= starts[0]!.index!) {
    throw new Error(`Source needs a matching @end${family} after its start.`);
  }
  return detectDiagramKind(source) ?? "sequence";
}
