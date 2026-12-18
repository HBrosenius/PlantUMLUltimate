import { useCallback, useEffect, useState } from "react";
import type { ViewMode } from "./model";
import { PHONE_QUERY } from "./breakpoints";

const query = PHONE_QUERY;

/** A phone pane choice is temporary; the persisted desktop preference stays intact. */
export function useResponsiveViewMode(preferred: ViewMode, persist: (mode: ViewMode) => void) {
  const [narrow, setNarrow] = useState(
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
  );
  const [phoneMode, setPhoneMode] = useState<"code" | "diagram">();
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const change = () => {
      setNarrow(media.matches);
      if (!media.matches) setPhoneMode(undefined);
    };
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const selectViewMode = useCallback(
    (mode: ViewMode) => {
      // Stage is a desktop layout; on a phone it falls back to the diagram pane.
      if (narrow) setPhoneMode(mode === "split" ? "code" : mode === "stage" ? "diagram" : mode);
      else persist(mode);
    },
    [narrow, persist],
  );
  return {
    narrow,
    viewMode: narrow
      ? (phoneMode ?? (preferred === "split" || preferred === "stage" ? "diagram" : preferred))
      : preferred,
    selectViewMode,
  };
}
