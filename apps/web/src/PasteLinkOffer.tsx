import { EditorView } from "@codemirror/view";
import { useEffect, useState } from "react";
import { looksLikeDiagramLink } from "./render/diagram-link-hint";
import type { OpenedFileBytes } from "./file-service";

/**
 * Pasting a plantuml.com, PlantText or Kroki link into an empty editor still pastes the link as text; this only
 * offers to open the diagram it points to as a new document. The link is decoded locally and never fetched.
 */
export function PasteLinkOffer({ onOpen }: { onOpen(file: OpenedFileBytes): Promise<boolean> }) {
  const [link, setLink] = useState<string>();
  const [error, setError] = useState("");
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const host = event.target instanceof Element ? event.target.closest<HTMLElement>(".cm-editor") : null;
      const view = host && EditorView.findFromDOM(host);
      if (view && view.state.doc.length === 0 && looksLikeDiagramLink(text)) {
        setLink(text.trim());
        setError("");
      } else setLink(undefined);
    };
    document.addEventListener("paste", onPaste, true);
    return () => document.removeEventListener("paste", onPaste, true);
  }, []);
  if (!link) return null;
  const open = async () => {
    try {
      const decoded = await (await import("./render/diagram-link-decode")).decodeDiagramLink(link);
      if (!decoded) return setLink(undefined);
      const source = decoded.source;
      if (
        await onOpen({
          kind: "legacy",
          importedSource: true,
          source,
          bytes: new TextEncoder().encode(source),
          fileName: "imported.puml",
          size: new Blob([source]).size,
          lastModified: Date.now(),
        })
      )
        setLink(undefined);
      else setError("Could not open this diagram.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not decode this link.");
    }
  };
  return (
    <div className="paste-link-offer" role="status">
      <span>
        {error || "This looks like a diagram link. It is decoded here; the link is not fetched or sent anywhere."}
      </span>
      <button type="button" onClick={() => void open()}>
        Open the diagram from this link
      </button>
      <button type="button" aria-label="Dismiss" onClick={() => setLink(undefined)}>
        Dismiss
      </button>
    </div>
  );
}
