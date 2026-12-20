import { useCallback, useEffect, useRef, useState } from "react";
import { hasWorkList } from "@plantuml-studio/review-core";
import type { DiagramKind, ViewMode } from "../model";
import type { TaskRowDraft } from "../gantt-task-table";
import type { usePersistedWorkspace } from "../use-persisted-workspace";
import { useResponsiveViewMode } from "../use-responsive-view-mode";

export interface UseViewModeStateInputs {
  activeId: string;
  diagramKind: DiagramKind;
  source: string;
  viewMode: ViewMode;
  setWorkspace: ReturnType<typeof usePersistedWorkspace>[1];
}

export type MobileReveal = {
  documentId: string;
  kind: "gantt" | "wbs";
  id: string;
  source: string;
};

/**
 * Which pane layout is showing: the persisted desktop choice, the phone work list, and the Gantt task view.
 * Owns the task-table state and the mobile-list state that feed the effective `viewMode`.
 */
export function useViewModeState({
  activeId,
  diagramKind,
  source,
  viewMode: preferred,
  setWorkspace,
}: UseViewModeStateInputs) {
  const persistViewMode = useCallback(
    (mode: ViewMode) => setWorkspace((current) => ({ ...current, viewMode: mode })),
    [setWorkspace],
  );
  const {
    narrow,
    viewMode: normalViewMode,
    selectViewMode: selectNormalViewMode,
  } = useResponsiveViewMode(preferred, persistViewMode);
  const [taskViewDocument, setTaskViewDocument] = useState<string>();
  const [taskTablePane, setTaskTablePane] = useState<"table" | "chart">("table");
  const [taskTablePercent, setTaskTablePercent] = useState(55);
  const [taskTableInspector, setTaskTableInspector] = useState(false);
  const [taskRowDrafts, setTaskRowDrafts] = useState<Record<string, TaskRowDraft[]>>({});
  const [tasksNarrow, setTasksNarrow] = useState(
    () => typeof window.matchMedia === "function" && window.matchMedia("(max-width: 900px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 900px)");
    if (!media) return;
    const change = () => setTasksNarrow(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const [mobileDiagramDocument, setMobileDiagramDocument] = useState<string>();
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileReveal, setMobileReveal] = useState<MobileReveal>();
  const mobileSupported = (narrow || mobileSheetOpen) && hasWorkList(diagramKind);
  const taskViewActive = taskViewDocument === activeId && diagramKind === "gantt";
  const mobileListActive =
    mobileSupported &&
    !taskViewActive &&
    (mobileSheetOpen || (normalViewMode !== "code" && mobileDiagramDocument !== activeId));
  const mobileRevealActive =
    mobileReveal?.documentId === activeId && mobileReveal.kind === diagramKind && mobileReveal.source === source
      ? mobileReveal
      : undefined;
  const viewMode: ViewMode = mobileListActive
    ? "code"
    : taskViewActive
      ? tasksNarrow
        ? taskTablePane === "table"
          ? "code"
          : "diagram"
        : "split"
      : normalViewMode;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const selectViewMode = useCallback(
    (mode: ViewMode) => {
      setTaskViewDocument(undefined);
      setTaskTableInspector(false);
      setMobileReveal(undefined);
      setMobileDiagramDocument(mode === "diagram" ? activeId : undefined);
      selectNormalViewMode(mode);
    },
    [selectNormalViewMode, activeId],
  );
  return {
    narrow,
    normalViewMode,
    selectNormalViewMode,
    viewMode,
    viewModeRef,
    selectViewMode,
    taskViewActive,
    setTaskViewDocument,
    taskTablePane,
    setTaskTablePane,
    taskTablePercent,
    setTaskTablePercent,
    taskTableInspector,
    setTaskTableInspector,
    taskRowDrafts,
    setTaskRowDrafts,
    tasksNarrow,
    mobileSheetOpen,
    setMobileSheetOpen,
    setMobileDiagramDocument,
    setMobileReveal,
    mobileSupported,
    mobileListActive,
    mobileRevealActive,
  };
}
