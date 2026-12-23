import {
  detectMermaid,
  isMermaidFileName,
  mermaidKindLabel,
  type MermaidKind,
} from "@plantuml-studio/mermaid-import/detect";
import { readDocumentFile, type OpenedFileBytes, type WritableFileHandle } from "./file-service";

import { MERMAID_REPORT_EVENT, pendingMermaidReports, type MermaidFailure, type MermaidReport } from "./mermaid-events";

type Open = (file: OpenedFileBytes) => Promise<boolean>;

export interface MermaidDetection {
  kind: MermaidKind;
  label: string;
  /** Only Sequence, Class, State, Gantt, flowcharts, mindmaps and Kanban boards convert today. */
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
    convertible: ["sequence", "gantt", "class", "state", "flowchart", "mindmap", "kanban"].includes(found.kind),
  };
}

/** Whether a file the user opened should be offered for conversion instead of rejected as not PlantUML. */
export function isMermaidFile(file: OpenedFileBytes): boolean {
  if (file.kind !== "legacy" || file.source === undefined) return false;
  return isMermaidFileName(file.fileName) || detectMermaid(file.source) !== undefined;
}

export const MERMAID_ONLY_SOME =
  "Only Sequence diagrams, Class diagrams, State diagrams, Gantt charts, flowcharts, mindmaps and Kanban boards convert from Mermaid today.";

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

/** Hands a report, or why a file was not opened, to the page's Mermaid panel. */
function announce(entry: MermaidReport | MermaidFailure): void {
  pendingMermaidReports.push(entry);
  window.dispatchEvent(new Event(MERMAID_REPORT_EVENT));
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
    announce(result.report);
    return "";
  } catch (failure) {
    return failure instanceof Error ? failure.message : "Could not convert this Mermaid diagram.";
  }
}

/** Why nothing was opened, or "". The new document gets no file handle, so saving cannot overwrite the Mermaid file. */
async function refusalFor(source: Pick<WritableFileHandle, "name" | "getFile">, open: Open): Promise<string> {
  let file: OpenedFileBytes;
  try {
    file = await readDocumentFile(await source.getFile());
  } catch (failure) {
    // The decoder's own message for a file that is not UTF-8 text means nothing to a reader.
    const reason = failure instanceof TypeError || !(failure instanceof Error) ? "" : failure.message;
    return `${reason || "The file could not be read as text"}. Nothing was opened.`;
  }
  if (file.kind === "legacy" && !file.source?.trim()) return "The file is empty. Nothing was opened.";
  if (file.source === undefined || !detectMermaidInput(file.source))
    return "This is not a Mermaid diagram. Nothing was opened.";
  return openConvertedMermaid(file.source, file.fileName, open);
}

/** Converts a `.mmd` file that was dropped on the page or launched from the operating system. */
export async function openMermaidFile(source: Pick<WritableFileHandle, "name" | "getFile">, open: Open): Promise<void> {
  const problem = await refusalFor(source, open);
  if (problem) announce({ failure: `${source.name}: ${problem}` });
}

/** A drop the page listener has claimed. `page` is read when needed, so it is never stale. */
export async function dropMermaid(
  files: File[],
  target: EventTarget | null,
  page: { current: { onOpen: Open } },
): Promise<void> {
  // CodeMirror never saw the drop, so tell it to remove its drop cursor.
  if (target instanceof Element)
    target.closest(".cm-editor")?.querySelector(".cm-content")?.dispatchEvent(new Event("dragend"));
  const [file] = files;
  if (files.length !== 1 || !file)
    return announce({ failure: "Drop one Mermaid (.mmd) file at a time. Nothing was opened." });
  await openMermaidFile({ name: file.name, getFile: async () => file }, (converted) => page.current.onOpen(converted));
}
