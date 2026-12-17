import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A calm, static outline that fills the preview until the first diagram arrives, so the pane is not
 * empty during a cold start. It is mounted inside the active `.preview` section (which the per-kind
 * previews own) and is purely visual: PreviewRenderNotice already announces the state and the
 * engine download progress, so this adds no second live region.
 */
export function PreviewBootPlaceholder({ active, kind }: { active: boolean; kind: string }) {
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const workspace = active ? document.querySelector(".workspace") : null;
    if (!workspace) {
      setHost(null);
      return;
    }
    // The per-kind preview is a lazy chunk, so it may mount after this does: keep looking until it exists.
    const find = () => setHost(workspace.querySelector(":scope > .preview"));
    find();
    const observer = new MutationObserver(find);
    observer.observe(workspace, { childList: true });
    return () => observer.disconnect();
  }, [active, kind]);
  if (!active || !host) return null;
  return createPortal(
    <div className="preview-boot-placeholder" aria-hidden="true" data-testid="preview-boot-placeholder">
      <div className="preview-boot-placeholder-frame">
        <i className="wide" />
        <i />
        <i className="short" />
        <i className="wide" />
      </div>
    </div>,
    host,
  );
}
