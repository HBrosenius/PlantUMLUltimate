import { useEffect, useMemo, useRef, useState } from "react";
import { closeStartScreen } from "./close-start-screen";
import type { OpenedFileBytes } from "./file-service";
import { MERMAID_REPORT_EVENT, pendingMermaidReports, type MermaidFailure, type MermaidReport } from "./mermaid-events";
import { detectMermaidInput, MERMAID_ONLY_SOME, openConvertedMermaid } from "./mermaid-import";

const REPORT_LABEL: Record<MermaidReport["kind"], string> = {
  sequence: "Sequence diagram",
  gantt: "Gantt chart",
  class: "Class diagram",
  state: "State diagram",
  activity: "Activity diagram",
  component: "Component diagram",
  mindmap: "Mindmap",
  kanban: "Kanban board",
};

/**
 * Why a file was not opened. A modal dialog keeps Tab inside itself, so when one is open the message takes the focus on
 * Dismiss (Tab then returns to the dialog) and gives it back afterwards. On a cold start the start screen can open after
 * the message is already there, and would leave it inert, so that screen is watched for.
 */
function Failure({ failure, onDismiss }: { failure: MermaidFailure; onDismiss(): void }) {
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let selector = "[aria-modal]";
    let claimed: Element | null = null;
    let frame = 0;
    const claim = () => {
      const modal = document.querySelector(selector);
      if (!modal || (modal === claimed && !panel.current?.hasAttribute("inert"))) return;
      claimed = modal;
      panel.current?.removeAttribute("inert");
      cancelAnimationFrame(frame);
      // A frame later: an opening dialog moves the focus into itself in a frame of its own.
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== button.current) returnTo.current = active;
        button.current?.focus();
      });
    };
    claim();
    selector = ".new-document-dialog";
    const observer = new MutationObserver(claim);
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["inert"] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [failure]);
  return (
    <div ref={panel} className="mermaid-import-panel" role="alert" data-testid="mermaid-failure">
      <span>{failure.failure}</span>
      <button
        ref={button}
        type="button"
        onClick={() => {
          if (returnTo.current?.isConnected) returnTo.current.focus();
          returnTo.current = null;
          onDismiss();
        }}
      >
        Dismiss
      </button>
    </div>
  );
}

/**
 * The offer to convert pasted Mermaid, the report of what a conversion left out or approximated, and why a file was not
 * opened: a dropped Mermaid file, or any launched one, PlantUML and project files included.
 */
export default function MermaidImportPanel({
  offer,
  onOpen,
  closeNewDocumentDialog,
  onDismissOffer,
}: {
  offer: string | undefined;
  onOpen(file: OpenedFileBytes): Promise<boolean>;
  closeNewDocumentDialog(): void;
  onDismissOffer(): void;
}) {
  // Newest last: several launched files each keep their entry until it is dismissed.
  const [entries, setEntries] = useState<(MermaidReport | MermaidFailure)[]>([]);
  // A file that was not opened goes first: otherwise the app would seem to have done nothing with it.
  const failed = [...entries].reverse().find((entry): entry is MermaidFailure => "failure" in entry);
  const report = failed ? undefined : (entries.at(-1) as MermaidReport | undefined);
  const dismiss = () => setEntries((current) => current.filter((entry) => entry !== (failed ?? report)));
  useEffect(() => {
    const take = () => {
      const added = pendingMermaidReports.splice(0);
      if (!added.length) return;
      setEntries((current) => [...current, ...added]);
      if (added.some((entry) => !("failure" in entry))) closeStartScreen(closeNewDocumentDialog);
    };
    take();
    window.addEventListener(MERMAID_REPORT_EVENT, take);
    return () => window.removeEventListener(MERMAID_REPORT_EVENT, take);
  }, [closeNewDocumentDialog]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const detected = useMemo(() => (offer === undefined ? undefined : detectMermaidInput(offer)), [offer]);
  // The host only sniffs for a likely header; the real check is here.
  useEffect(() => {
    if (offer !== undefined && !detected) onDismissOffer();
  }, [offer, detected, onDismissOffer]);
  if (failed) return <Failure failure={failed} onDismiss={dismiss} />;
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
      <span>New document: {report.fileName}</span>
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
      <button type="button" onClick={dismiss}>
        Dismiss
      </button>
    </section>
  );
}
