import { useMemo, useRef } from "react";
import type { RenderStatus } from "./model";
import { PreviewRenderNotice } from "./render/PreviewRenderNotice";
import { useDiagramSvgName } from "./render/diagram-svg-name";
import { PreviewToolbar } from "./PreviewToolbar";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";

interface Props {
  svg?: string | undefined;
  /** What the picture is called for assistive technology; a kind that reuses this preview passes its own name. */
  name?: string;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number, source?: "auto"): void;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
}

/** The picture for a PlantUML document with no dedicated kind: the engine's output with zoom and fit, nothing to edit. */
export function PlantUmlPreview({
  svg,
  name = "PlantUML diagram",
  initialFit,
  zoom,
  onZoomChange,
  renderStatus,
  renderError,
  onRenderRetry,
}: Props) {
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const root = useRef<HTMLDivElement>(null);
  useDiagramSvgName(root, name);
  return (
    <section className="preview plantuml-preview" aria-label={`${name} preview`} data-render-status={renderStatus}>
      <PreviewToolbar zoom={zoom} onZoomChange={onZoomChange} onFit={navigation.fit} askAi={false} />
      <div
        className={`preview-viewport${renderStatus !== "idle" && svg ? " stale-preview" : ""}`}
        ref={navigation.viewportRef}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
      >
        {svg ? (
          <div
            ref={root}
            className="diagram plantuml-diagram"
            style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
            dangerouslySetInnerHTML={svgMarkup}
          />
        ) : renderError ? null : (
          <div className="render-placeholder">
            {renderStatus === "rendering" ? "Rendering diagram…" : "Enter PlantUML source to render a preview."}
          </div>
        )}
      </div>
      <PreviewRenderNotice
        status={renderStatus}
        error={renderError}
        hasPreview={Boolean(svg)}
        onRetry={onRenderRetry}
      />
    </section>
  );
}
