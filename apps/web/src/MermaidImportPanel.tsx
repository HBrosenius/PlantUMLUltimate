import { useEffect, useMemo, useState } from "react";
import type { OpenedFileBytes } from "./file-service";
import type { MermaidReport } from "./mermaid-events";
import { detectMermaidInput, MERMAID_ONLY_SOME, openConvertedMermaid } from "./mermaid-import";

const REPORT_LABEL: Record<MermaidReport["kind"], string> = {
  sequence: "Sequence diagram",
  gantt: "Gantt chart",
  class: "Class diagram",
  state: "State diagram",
  activity: "Activity diagram",
  component: "Component diagram",
  mindmap: "Mindmap",
};

/** The offer to convert pasted Mermaid, and the report of what a conversion left out or approximated. */
export default function MermaidImportPanel({
  offer,
  report,
  onOpen,
  onDismissOffer,
  onDismissReport,
}: {
  offer: string | undefined;
  report: MermaidReport | undefined;
  onOpen(file: OpenedFileBytes): Promise<boolean>;
  onDismissOffer(): void;
  onDismissReport(): void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const detected = useMemo(() => (offer === undefined ? undefined : detectMermaidInput(offer)), [offer]);
  // The host only sniffs for a likely header; the real check is here.
  useEffect(() => {
    if (offer !== undefined && !detected) onDismissOffer();
  }, [offer, detected, onDismissOffer]);
  if (offer !== undefined && detected) {
    const text = offer;
    const convert = async () => {
      setBusy(true);
      setError("");
      const problem = await openConvertedMermaid(text, "mermaid", onOpen);
      setBusy(false);
      if (problem) setError(problem);
      else onDismissOffer();
    };
    return (
      <div className="mermaid-import-panel" role="status" data-testid="mermaid-offer">
        <span>
          {error ||
            (detected.convertible
              ? `This looks like a Mermaid ${detected.label}. It can be converted into a new PlantUML document; check the result, because the conversion is not exact.`
              : `This looks like a Mermaid ${detected.label}. ${MERMAID_ONLY_SOME}`)}
        </span>
        {detected.convertible && (
          <button type="button" disabled={busy} onClick={() => void convert()}>
            {busy ? "Converting…" : "Convert from Mermaid"}
          </button>
        )}
        <button type="button" onClick={onDismissOffer}>
          Dismiss
        </button>
      </div>
    );
  }
  if (!report) return null;
  return (
    <section
      className="mermaid-import-panel"
      role="status"
      aria-label="Mermaid conversion report"
      data-testid="mermaid-report"
    >
      <strong>Converted from Mermaid to a PlantUML {REPORT_LABEL[report.kind]}.</strong>
      <span>The conversion is not exact: compare it with your original before relying on it.</span>
      {report.dropped.length ? (
        <>
          <span>
            {report.dropped.length === 1 ? "1 item" : `${report.dropped.length} items`} left out or approximated:
          </span>
          <ul>
            {report.dropped.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </>
      ) : (
        <span>Nothing was reported as left out.</span>
      )}
      <button type="button" onClick={onDismissReport}>
        Dismiss
      </button>
    </section>
  );
}
