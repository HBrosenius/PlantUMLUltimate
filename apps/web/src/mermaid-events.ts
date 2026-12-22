/** What the Open dialog tells the page after it converted a file, so the report outlives the dialog. */
export const MERMAID_REPORT_EVENT = "plantuml-mermaid-report";

export interface MermaidReport {
  kind: "sequence" | "gantt" | "class" | "state" | "activity" | "component" | "mindmap";
  fileName: string;
  dropped: string[];
}

/** A dropped or launched file that was not opened. */
export interface MermaidFailure {
  failure: string;
}

// These wait here until the page takes them, so one announced before the listener is mounted is not lost.
export const pendingMermaidReports: (MermaidReport | MermaidFailure)[] = [];

export const MERMAID_FILE = /\.(mmd|mermaid)$/i;

/** Loads the converter. An alert, because nothing else is sure to be on screen when this fails (offline, a new release). */
export function withMermaidImport(use: (module: typeof import("./mermaid-import")) => void | Promise<void>) {
  return import("./mermaid-import").then(use, () => alert("Could not load Mermaid conversion. Reload."));
}
