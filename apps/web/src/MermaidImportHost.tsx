import { EditorView } from "@codemirror/view";
import { lazy, Suspense, useEffect, useState } from "react";
import type { OpenedFileBytes } from "./file-service";
import { MERMAID_REPORT_EVENT, type MermaidReport } from "./mermaid-events";

const MermaidImportPanel = lazy(() => import("./MermaidImportPanel"));
/** A cheap look before the real detection loads: only text that names a Mermaid header is worth loading it for. */
const MAYBE_MERMAID =
  /sequenceDiagram|gantt|Diagram|flowchart|graph|mindmap|journey|pie|gitGraph|timeline|Chart|C4|sankey|block|packet|architecture|kanban|radar|zenuml|treemap/;

/**
 * Pasting Mermaid into an empty editor still pastes it as text; this only offers to convert it into a new document.
 * Also shows the "what was not carried over" report after the Open dialog converted a Mermaid file. The panel itself
 * loads on first use, so the page pays for a paste listener only.
 */
export function MermaidImportHost({ onOpen }: { onOpen(file: OpenedFileBytes): Promise<boolean> }) {
  const [offer, setOffer] = useState<string>();
  const [report, setReport] = useState<MermaidReport>();
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const host = event.target instanceof Element ? event.target.closest<HTMLElement>(".cm-editor") : null;
      const view = host && EditorView.findFromDOM(host);
      setOffer(view && view.state.doc.length === 0 && MAYBE_MERMAID.test(text.slice(0, 1000)) ? text : undefined);
    };
    const onReport = (event: Event) => setReport((event as CustomEvent<MermaidReport>).detail);
    document.addEventListener("paste", onPaste, true);
    window.addEventListener(MERMAID_REPORT_EVENT, onReport);
    return () => {
      document.removeEventListener("paste", onPaste, true);
      window.removeEventListener(MERMAID_REPORT_EVENT, onReport);
    };
  }, []);
  if (!offer && !report) return null;
  return (
    <Suspense fallback={null}>
      <MermaidImportPanel
        offer={offer}
        report={report}
        onOpen={onOpen}
        onDismissOffer={() => setOffer(undefined)}
        onDismissReport={() => setReport(undefined)}
      />
    </Suspense>
  );
}
