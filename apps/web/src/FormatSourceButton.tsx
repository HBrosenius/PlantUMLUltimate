import { formatSourceUnavailableReason } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";

/** The source editor's "Format source…" button; disabled, with the reason as its tooltip, where the kind has no formatter. */
export function FormatSourceButton({
  kind,
  readOnly,
  onClick,
}: {
  kind: DiagramKind;
  readOnly: boolean;
  onClick: () => void;
}) {
  const unavailable = formatSourceUnavailableReason(kind);
  return (
    <button type="button" disabled={readOnly || !!unavailable} title={unavailable} onClick={onClick}>
      Format source…
    </button>
  );
}
