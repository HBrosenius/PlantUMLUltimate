/** What the Open dialog tells the page after it converted a file, so the report outlives the dialog. */
export const MERMAID_REPORT_EVENT = "plantuml-mermaid-report";

export interface MermaidReport {
  kind: "sequence" | "gantt" | "class" | "state" | "activity" | "component" | "mindmap";
  fileName: string;
  dropped: string[];
}
