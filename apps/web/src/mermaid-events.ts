/** What the Open dialog tells the page after it converted a file, so the report outlives the dialog. */
export const MERMAID_REPORT_EVENT = "plantuml-mermaid-report";

export interface MermaidReport {
  kind: "sequence" | "gantt" | "class" | "state" | "activity" | "component" | "mindmap" | "kanban";
  fileName: string;
  dropped: string[];
}

/** A file that was not opened: a dropped Mermaid file, or any launched file (PlantUML and projects included). */
export interface MermaidFailure {
  failure: string;
}

// These wait here until the page takes them, so one announced before the listener is mounted is not lost.
export const pendingMermaidReports: (MermaidReport | MermaidFailure)[] = [];

/** Shows why a launched file was not opened, in the same panel as Mermaid files: it stays readable over dialogs. */
export function reportLaunchFailure(error: unknown, fileName: string): void {
  const reason = error instanceof Error ? error.message : "The file could not be opened";
  pendingMermaidReports.push({ failure: `${fileName}: ${reason}` });
  window.dispatchEvent(new Event(MERMAID_REPORT_EVENT));
}

export const MERMAID_FILE = /\.(mmd|mermaid)$/i;

/** Loads the converter. An alert, because nothing else is sure to be on screen when this fails (offline, a new release). */
export function withMermaidImport(use: (module: typeof import("./mermaid-import")) => void | Promise<void>) {
  return import("./mermaid-import").then(use, () => alert("Could not load Mermaid conversion. Reload."));
}
