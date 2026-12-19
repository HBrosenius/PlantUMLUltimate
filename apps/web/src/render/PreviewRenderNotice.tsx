import { useEffect, useState } from "react";
import type { RenderStatus } from "../model";
import { missingBangInclude } from "./include-editor";
import { syntaxErrorLocation } from "./syntax-error";
import { formatMegabytes, useRendererDownload } from "./renderer-download";

export function PreviewRenderNotice({
  status,
  error,
  hasPreview,
  onRetry,
}: {
  status: RenderStatus;
  error?: string | undefined;
  hasPreview: boolean;
  onRetry(): void;
}) {
  const [slow, setSlow] = useState(false);
  const download = useRendererDownload();
  const [dismissedError, setDismissedError] = useState<string | undefined>();
  useEffect(() => {
    if (status !== "rendering") return;
    const timer = window.setTimeout(() => setSlow(true), 5_000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [status]);
  if (status === "idle") return null;
  const failed = status === "error";
  if (failed && dismissedError === (error ?? "")) return null;
  const syntax = failed ? syntaxErrorLocation(error) : undefined;
  const bangless = syntax?.text ? missingBangInclude(syntax.text) : undefined;
  return (
    <div
      className={`render-notice ${failed ? "error" : "rendering"}${syntax ? " syntax" : ""}`}
      role={failed ? "alert" : "status"}
    >
      <strong>
        {syntax
          ? syntax.file
            ? `Line ${syntax.line} of ${syntax.file} can't be drawn`
            : `Line ${syntax.line} can't be drawn`
          : failed
            ? "Preview could not be updated"
            : slow
              ? "Still rendering preview…"
              : hasPreview
                ? "Rendering updated preview…"
                : "Loading the diagram engine…"}
      </strong>
      {syntax ? (
        <>
          {syntax.text && <code>{syntax.text}</code>}
          <span>
            {syntax.file
              ? `This line is in an included file, not in this diagram. Fix it in ${syntax.file}`
              : bangless
                ? `This looks like an include without its !. Write !${bangless}`
                : "PlantUML doesn't recognise this line. Check its spelling and values"}
            {hasPreview ? "; the preview shows the last version that worked." : "."}
          </span>
        </>
      ) : (
        hasPreview && <span>Showing the last successful diagram. It may differ from the current source.</span>
      )}
      {failed ? (
        <>
          {!syntax && <span>{error ?? "The renderer returned an unknown error."}</span>}
          {syntax?.file ? null : syntax ? (
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("reveal-source-line", { detail: { line: syntax.line } }))
              }
            >
              Go to line {syntax.line}
            </button>
          ) : (
            <button type="button" onClick={onRetry}>
              Retry rendering
            </button>
          )}
          <button type="button" onClick={() => setDismissedError(error ?? "")}>
            Dismiss
          </button>
        </>
      ) : (
        <>
          <span>
            {slow
              ? "This is taking longer than usual. You can keep editing while rendering continues."
              : "You can keep editing while the preview updates."}
          </span>
          {!hasPreview && (
            // Decorative: the byte count changes several times a second, so it stays out of the live region.
            <span className="render-notice-download" aria-hidden="true">
              <span className="render-notice-bar" />
              {download.active && download.loadedBytes > 0 && (
                <span>Downloading the local renderer ({formatMegabytes(download.loadedBytes)})</span>
              )}
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** Props for each diagram preview root: the `#diagram` skip-link target, plus its classes. */
export const previewRootProps = (kindClass: string) => ({ id: "diagram", className: `preview ${kindClass}` }) as const;
