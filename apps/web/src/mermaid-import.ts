import {
  detectMermaid,
  isMermaidFileName,
  mermaidKindLabel,
  type MermaidKind,
} from "@plantuml-studio/mermaid-import/detect";
import type { OpenedFileBytes } from "./file-service";

import { MERMAID_REPORT_EVENT, type MermaidReport } from "./mermaid-events";

export interface MermaidDetection {
  kind: MermaidKind;
  label: string;
  /** Only Sequence, Class, State, Gantt, flowcharts and mindmaps convert today. */
  convertible: boolean;
}

/** Mermaid text, cheaply (no converter): used on paste, in the Open dialog and for `.mmd` files. */
export function detectMermaidInput(text: string): MermaidDetection | undefined {
  // Only the header matters here, so a huge paste is not split into lines on every render.
  const found = detectMermaid(text.length > 4000 ? text.slice(0, 4000) : text);
  if (!found) return undefined;
  return {
    kind: found.kind,
    label: mermaidKindLabel(found.kind),
    convertible: ["sequence", "gantt", "class", "state", "flowchart", "mindmap"].includes(found.kind),
  };
}

/** Whether a file the user opened should be offered for conversion instead of rejected as not PlantUML. */
export function isMermaidFile(file: OpenedFileBytes): boolean {
  if (file.kind !== "legacy" || file.source === undefined) return false;
  return isMermaidFileName(file.fileName) || detectMermaid(file.source) !== undefined;
}

export const MERMAID_ONLY_SOME =
  "Only Sequence diagrams, Class diagrams, State diagrams, Gantt charts, flowcharts and mindmaps convert from Mermaid today.";

/** Loads the converter on demand; the converted source becomes a new document of its own kind. */
export async function convertMermaidToFile(
  text: string,
  fileName: string,
): Promise<{ file: OpenedFileBytes; report: MermaidReport } | { unsupported: string }> {
  const detected = detectMermaidInput(text);
  if (!detected?.convertible) return { unsupported: detected?.label ?? "diagram that is not Mermaid" };
  const { convertMermaid } = await import("@plantuml-studio/mermaid-import");
  const result = convertMermaid(text);
  if (!("source" in result)) return { unsupported: detected.label };
  const name = `${fileName.replace(/\.[^.]*$/, "") || "mermaid"}.puml`;
  return {
    file: {
      kind: "legacy",
      importedSource: true,
      source: result.source,
      bytes: new TextEncoder().encode(result.source),
      fileName: name,
      size: new Blob([result.source]).size,
      lastModified: Date.now(),
    },
    report: { kind: result.kind, fileName: name, dropped: result.dropped },
  };
}

/**
 * Converts, opens the result as a new document through `open`, and on success announces the report (the page shows it).
 * Returns a message to show when something went wrong, or "" when the document was opened.
 */
export async function openConvertedMermaid(
  text: string,
  fileName: string,
  open: (file: OpenedFileBytes) => Promise<boolean>,
): Promise<string> {
  try {
    const result = await convertMermaidToFile(text, fileName);
    if ("unsupported" in result) return `This is a Mermaid ${result.unsupported}. ${MERMAID_ONLY_SOME}`;
    if (!(await open(result.file))) return "Opening was cancelled or could not finish. Current work is unchanged.";
    window.dispatchEvent(new CustomEvent(MERMAID_REPORT_EVENT, { detail: result.report }));
    return "";
  } catch (failure) {
    return failure instanceof Error ? failure.message : "Could not convert this Mermaid diagram.";
  }
}
