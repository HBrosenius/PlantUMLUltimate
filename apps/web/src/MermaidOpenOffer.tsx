import { detectMermaidInput, MERMAID_ONLY_SOME, openConvertedMermaid } from "./mermaid-import";
import type { OpenedFileBytes } from "./file-service";

/** In the Open dialog: says when the source is Mermaid and converts it into a new document. Loads on first typed text. */
export default function MermaidOpenOffer({
  source,
  fileName,
  busy,
  onBusy,
  onOpen,
  onProblem,
  onDone,
}: {
  source: string;
  fileName: string;
  busy: boolean;
  onBusy(busy: boolean): void;
  onOpen(file: OpenedFileBytes): Promise<boolean>;
  onProblem(message: string): void;
  onDone(): void;
}) {
  const mermaid = detectMermaidInput(source);
  if (!mermaid) return null;
  const convert = async () => {
    onBusy(true);
    onProblem("");
    const problem = await openConvertedMermaid(source, fileName, onOpen);
    onBusy(false);
    if (problem) onProblem(problem);
    else onDone();
  };
  return (
    <p role="status">
      {`This is a Mermaid ${mermaid.label}, not PlantUML. `}
      {mermaid.convertible ? (
        <>
          It can be converted into a new document; the conversion is not exact, so check the result.{" "}
          <button type="button" disabled={busy} onClick={() => void convert()}>
            Convert from Mermaid
          </button>
        </>
      ) : (
        MERMAID_ONLY_SOME
      )}
    </p>
  );
}
