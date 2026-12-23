import { convertClass } from "./class";
import { detectMermaid, type MermaidKind } from "./detect";
import { convertFlowchart } from "./flowchart";
import { convertGantt } from "./gantt";
import { convertKanban } from "./kanban";
import { convertMindmap } from "./mindmap";
import { convertSequence } from "./sequence";
import { convertState } from "./state";
import type { MermaidResult } from "./types";

export { detectMermaid, isMermaidFileName, looksLikeMermaid, mermaidKindLabel } from "./detect";
export type { MermaidKind, MermaidSource } from "./detect";
export type { MermaidConversion, MermaidResult, MermaidUnsupported } from "./types";

/** Kinds `convertMermaid` converts today. */
export const CONVERTIBLE_MERMAID_KINDS: readonly MermaidKind[] = [
  "sequence",
  "gantt",
  "class",
  "state",
  "flowchart",
  "mindmap",
  "kanban",
];

/**
 * Converts Mermaid text to PlantUML source, deterministically and without Mermaid itself. Anything that could not be
 * carried over, or was only approximated, is listed in `dropped` with its Mermaid line number; the conversion is a
 * starting point to review, never a guarantee of an identical diagram. Mermaid of another kind (or text that is not
 * Mermaid, reported as `"unknown"`) returns `{ unsupported }`.
 */
export function convertMermaid(text: string): MermaidResult {
  const source = detectMermaid(text);
  if (!source) return { unsupported: "unknown" };
  if (source.kind === "sequence") return convertSequence(source);
  if (source.kind === "gantt") return convertGantt(source);
  if (source.kind === "class") return convertClass(source);
  if (source.kind === "state") return convertState(source);
  if (source.kind === "flowchart") return convertFlowchart(source);
  if (source.kind === "mindmap") return convertMindmap(source);
  if (source.kind === "kanban") return convertKanban(source);
  return { unsupported: source.kind };
}
