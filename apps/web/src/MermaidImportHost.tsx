import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import type { OpenedFileBytes } from "./file-service";
import { lazyFeature } from "./lazy-feature";
import { MERMAID_FILE, MERMAID_REPORT_EVENT, pendingMermaidReports, withMermaidImport } from "./mermaid-events";

// A panel that cannot be loaded says so in its place instead of taking the editor down.
const MermaidImportPanel = lazyFeature(() => import("./MermaidImportPanel"), "Mermaid import", { silent: true });
/** A cheap look before the real detection loads: only text that names a Mermaid header is worth loading it for. */
const MAYBE_MERMAID =
  /sequenceDiagram|gantt|Diagram|flowchart|graph|mindmap|journey|pie|gitGraph|timeline|Chart|C4|sankey|block|packet|architecture|kanban|radar|zenuml|treemap/;

/**
 * Pasting Mermaid into an empty editor still pastes it as text; this only offers to convert it into a new document.
 * A dropped `.mmd` file is converted straight away. Also shows the "what was not carried over" report after any
 * conversion of a file, and why a dropped Mermaid file or any launched file was not opened. The panel and converter load on first use,
 * so the page pays for the listeners only.
 */
export function MermaidImportHost(props: {
  onOpen(file: OpenedFileBytes): Promise<boolean>;
  /** A conversion opened a document; the start screen must not stay in front of it. */
  closeNewDocumentDialog(): void;
}) {
  const [offer, setOffer] = useState<string>();
  // The panel takes the reports itself; the page only has to know that there is one to show.
  const [reported, setReported] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const host = event.target instanceof Element ? event.target.closest<HTMLElement>(".cm-editor") : null;
      const view = host && EditorView.findFromDOM(host);
      setOffer(view && view.state.doc.length === 0 && MAYBE_MERMAID.test(text.slice(0, 1000)) ? text : undefined);
    };
    const onReport = () => setReported(true);
    // Capture on the window, ahead of CodeMirror, which would insert the file's text into the source.
    const onDrop = (event: DragEvent) => {
      // Copied now: the browser empties the list once the event is over.
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.some((file) => MERMAID_FILE.test(file.name))) return;
      // An open dialog handles its own drops. The start screen has none, so a file dropped on it is converted.
      if (document.querySelector("[aria-modal]:not(.new-document-dialog)")) return;
      event.preventDefault();
      event.stopPropagation();
      void withMermaidImport((module) => module.dropMermaid(files, event.target, latest));
    };
    if (pendingMermaidReports.length) onReport();
    document.addEventListener("paste", onPaste, true);
    window.addEventListener("drop", onDrop, true);
    window.addEventListener(MERMAID_REPORT_EVENT, onReport);
    return () => {
      document.removeEventListener("paste", onPaste, true);
      window.removeEventListener(MERMAID_REPORT_EVENT, onReport);
      window.removeEventListener("drop", onDrop, true);
    };
  }, []);
  if (!offer && !reported) return null;
  return <MermaidImportPanel {...props} offer={offer} onDismissOffer={() => setOffer(undefined)} />;
}
