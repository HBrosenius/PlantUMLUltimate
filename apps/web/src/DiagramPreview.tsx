import type { JiraDiagramStatus } from "@plantuml-studio/jira-integration";
import { PreviewRenderNotice } from "./render/PreviewRenderNotice";
import { jiraDateDrift } from "@plantuml-studio/jira-integration";
import { decorateJiraLinkMarkersInDocument, jiraMarkersFrom } from "./render/jira-link-marker";
import { storageGet, storageSet } from "./safe-storage";
import {
  JIRA_SHOW_KEYS_KEY,
  JIRA_UNAVAILABLE_MESSAGE,
  formatAgo,
  formatSyncedAgo,
  useJiraLinked,
} from "./jira-linked-context";
import { preserveDiagramLinkHitAreas } from "./render/link-hit-areas";
import { BaselineDependencyReport } from "./BaselineDependencyReport";
import {
  compareBaselineDependencies,
  effectiveBaselineDates,
  scheduleFinish,
  finishDateShift,
} from "./schedule-baseline-comparison";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GanttDependency, GanttDivider, GanttTask, GanttVerticalSeparator } from "@plantuml-studio/diagram-gantt";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { alignClosedDayHatching, decorateCanonicalGanttDocument } from "./render/canonical-gantt-overlay";
import { calendarResizeTarget, isWorkingDate, parseGanttCalendar, shiftDate } from "./gantt-calendar";
import { resolveTaskDates, taskAllocationPercent, taskElapsedDays, type ResolvedTaskDates } from "./gantt-schedule";
import type { RenderStatus } from "./model";
import type { ResourceCapacity, ResourceOverAllocation } from "./ResourceWorkloadPanel";
import { makeLegendLabelsInteractiveInDocument, parseLegendEntries } from "./legend";
import {
  calculateTaskVariance,
  analyzeCriticalPath,
  decorateScheduleAnalysisInDocument,
  extractRenderedTaskGeometry,
  type CriticalPathAnalysis,
} from "./schedule-analysis";
import { useRenderer } from "./render/use-renderer";
import { decorateRemoteEditBadgeInDocument } from "./render/remote-edit-badge";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";
import { appendDiagramLinkIcon } from "./render/diagram-link-icon";
import { calculateProgressForecast, hasDelayedForecastTask } from "./gantt-progress-forecast";
import { GanttForecastView } from "./app/lazy-panels";
import { addGanttForecastOverlayToDocument } from "./render/gantt-forecast-overlay";
import { parseSvgDocument, reuseEqualSvg, type SvgInput } from "./render/svg-document";
import { applyTaskMarkers } from "./render/task-markers";
import { sanitizeSvgFragment } from "./render/sanitize-svg";
import { measurePreviewPhase, recordPreviewPhase } from "./render/preview-performance";
import { browserForecastTimeZone, forecastToday } from "./forecast-date";
import { prepareForecastApply, type ForecastApplyReview } from "./gantt-apply-forecast";
import { GanttApplyForecastDialog } from "./GanttApplyForecastDialog";
import { trackWindowPointerDrag, type WindowPointerDragHandlers } from "./pointer-drag";
import { formatTimelineDate, timelineDateRangeOnScreen, timelineScreenColumns } from "./timeline-visible-range";
import { PreviewToolbar, type PreviewMenuItem } from "./PreviewToolbar";
import {
  GanttDisplayOptions,
  GanttSettingsLinks,
  OPEN_DIAGRAM_OPTION_EVENT,
  type DiagramOptionFocusRequest,
  type DiagramOptionTarget,
} from "./GanttDisplayOptions";
import { parseProjectSettings, type ProjectSettings } from "./project-settings";

interface Props {
  sharedDates?: Map<string, ResolvedTaskDates>;
  svg: string | undefined;
  renderedSource?: string | undefined;
  tasks: readonly GanttTask[];
  dependencies: readonly GanttDependency[];
  dividers: readonly GanttDivider[];
  verticalSeparators: readonly GanttVerticalSeparator[];
  source: string;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number, source?: "auto"): void;
  /** Show the "Ask AI…" button in the toolbar; off for embedded previews such as delivery scenarios. */
  showAskAi?: boolean;
  selectedTaskId?: string | undefined;
  highlightedTaskId?: string | undefined;
  remoteEditTaskId?: string | undefined;
  remoteEditColor?: string | undefined;
  remoteEditName?: string | undefined;
  onTaskSelect(taskId: string): void;
  /** Shift or Cmd/Ctrl-click adds a task to, or removes it from, a multi-task selection. */
  onTaskToggle?(taskId: string): void;
  /** All selected tasks when several are selected; the first is `selectedTaskId`. */
  selectedTaskIds?: readonly string[];
  onNoteSelect(taskId: string): void;
  onBackgroundSelect(): void;
  onTaskMove(taskId: string, days: number): void;
  /** Moves every task of a multi-task selection when one of them is dragged sideways. */
  onTasksMove?(taskIds: readonly string[], days: number): void;
  onTaskReorder(taskId: string, beforeTaskId?: string): void;
  onDividerReorder(dividerIndex: number, beforeTaskId?: string): void;
  onVerticalSeparatorMove(separatorIndex: number, days: number): void;
  onVerticalSeparatorSelect(separatorIndex: number): void;
  onDividerSelect(dividerIndex: number): void;
  onTaskResize(taskId: string, durationDays: number, calendarDays: number): void;
  onDependencyCreate(
    predecessorTaskId: string,
    successorTaskId: string,
    predecessorAnchor: "start" | "end",
    successorAnchor: "start" | "end",
  ): void;
  selectedDependencyIndex?: number | undefined;
  onDependencySelect(index: number | undefined): void;
  onDependencyDelete(): void;
  onInteractionMessage(message: string | undefined): void;
  resourceFilter: string;
  resourceNames?: readonly string[] | undefined;
  onResourceFilterChange?: ((value: string) => void) | undefined;
  scheduleMode?: "ask" | "single" | "cascade" | undefined;
  onOpenGanttPreferences?: (() => void) | undefined;
  /** Opens File → Document settings (theme, forecast time zone, file format) for this document. */
  onOpenDocumentSettings?: (() => void) | undefined;
  onOpenCalendar?: (() => void) | undefined;
  /** Applies display options and diagram text from the Gantt Diagram options panel. */
  onProjectSettingsChange?: ((value: ProjectSettings) => void) | undefined;
  scheduleGhost?: { taskIds: readonly string[]; days: number } | undefined;
  projectStart?: string | undefined;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
  parseDurationMs: number;
  openDocumentCount: number;
  openSourceBytes: number;
  resourceOverAllocations: readonly ResourceOverAllocation[];
  showResourceOverAllocationWarnings?: boolean;
  resourceCapacities: ResourceCapacity;
  onOpenResourceWorkload(): void;
  onDateHighlightRequest(date: string): void;
  onLegendEditRequest(color: string): void;
  baselineTasks?: readonly GanttTask[] | undefined;
  baselineDependencies?: readonly GanttDependency[] | undefined;
  baselineSource?: string | undefined;
  baselineProjectStart?: string | undefined;
  onChangeBaseline(): void;
  onClearBaseline(): void;
  jiraTaskStatuses?: ReadonlyMap<string, JiraDiagramStatus> | undefined;
  projectLinkedTaskIds?: ReadonlySet<string> | undefined;
  projectDiagramLinks?: ReadonlyMap<string, readonly ProjectDiagramLink[]> | undefined;
  onOpenProjectDiagram?(documentId: string): void;
  progressForecast?:
    { enabled: boolean; remainingDays: Record<string, number>; asOf?: string; timeZone?: string } | undefined;
  onProgressForecastChange?(value: {
    enabled: boolean;
    remainingDays: Record<string, number>;
    asOf?: string;
    timeZone?: string;
  }): void;
  onApplyForecast?: ((review: ForecastApplyReview) => boolean) | undefined;
}

const GESTURE_HINT_KEY = "plantuml-studio.gantt-gesture-hint.v1";

function readGestureHintDismissed(): boolean {
  try {
    return localStorage.getItem(GESTURE_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export type ProjectDiagramLink = {
  documentId: string;
  path: string;
  label: string;
  relationship: string;
};

export function DiagramPreview({
  sharedDates,
  initialFit,
  svg,
  renderedSource,
  tasks,
  dependencies,
  dividers,
  verticalSeparators,
  source,
  zoom,
  onZoomChange,
  showAskAi = true,
  selectedTaskId,
  highlightedTaskId,
  remoteEditTaskId,
  remoteEditColor,
  remoteEditName,
  onTaskSelect,
  onTaskToggle,
  selectedTaskIds,
  onTasksMove,
  onNoteSelect,
  onBackgroundSelect,
  onTaskMove,
  onTaskReorder,
  onDividerReorder,
  onVerticalSeparatorMove,
  onVerticalSeparatorSelect,
  onDividerSelect,
  onTaskResize,
  onDependencyCreate,
  selectedDependencyIndex,
  onDependencySelect,
  onDependencyDelete,
  onInteractionMessage,
  resourceFilter,
  resourceNames = [],
  onResourceFilterChange,
  scheduleMode = "ask",
  onOpenGanttPreferences,
  onOpenDocumentSettings,
  onOpenCalendar,
  onProjectSettingsChange,
  scheduleGhost,
  projectStart,
  renderStatus,
  renderError,
  onRenderRetry,
  parseDurationMs,
  openDocumentCount,
  openSourceBytes,
  resourceOverAllocations,
  showResourceOverAllocationWarnings = true,
  resourceCapacities,
  onOpenResourceWorkload,
  onDateHighlightRequest,
  onLegendEditRequest,
  baselineTasks = [],
  baselineDependencies = [],
  baselineSource,
  baselineProjectStart,
  onChangeBaseline,
  onClearBaseline,
  jiraTaskStatuses = new Map(),
  projectLinkedTaskIds = new Set(),
  projectDiagramLinks = new Map(),
  onOpenProjectDiagram,
  progressForecast,
  onProgressForecastChange,
  onApplyForecast,
}: Props) {
  const previewRef = useRef<HTMLElement>(null);
  const [diagramOptionsOpen, setDiagramOptionsOpen] = useState(false);
  const [optionFocusRequest, setOptionFocusRequest] = useState<DiagramOptionFocusRequest>({ id: 0, target: "options" });
  const [gestureHintDismissed, setGestureHintDismissed] = useState(readGestureHintDismissed);
  const dismissGestureHint = useCallback(() => {
    setGestureHintDismissed(true);
    try {
      localStorage.setItem(GESTURE_HINT_KEY, "1");
    } catch {
      /* The tip simply returns next session. */
    }
  }, []);
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const viewportRef = navigation.viewportRef;
  const feedbackRef = useRef<HTMLOutputElement>(null);
  const pointerTaskIdRef = useRef<string | undefined>(undefined);
  const hoverCloseTimerRef = useRef<number | undefined>(undefined);
  const draggingRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  // A modified click toggles the multi-selection on pointerdown; its click must not then select just that task.
  const toggledOnPointerDownRef = useRef(false);
  const activeDragDisposeRef = useRef<(() => void) | undefined>(undefined);
  const suppressClickTimerRef = useRef<number | undefined>(undefined);
  const revealTimerRef = useRef<number | undefined>(undefined);
  const [connection, setConnection] = useState<{ x1: number; y1: number; x2: number; y2: number }>();
  const [hoveredTask, setHoveredTask] = useState<{ id: string; x: number; y: number }>();
  const [hoveredBaseline, setHoveredBaseline] = useState<{ label: string; dates: string; x: number; y: number }>();
  const [scrollPercent, setScrollPercent] = useState(0);
  const [visibleDates, setVisibleDates] = useState<{ from: string; to: string }>();
  const updateVisibleDates = useCallback(() => {
    const viewport = viewportRef.current;
    const svg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg") ?? null;
    const next = viewport ? timelineDateRangeOnScreen(svg, viewport.getBoundingClientRect()) : undefined;
    setVisibleDates((current) => (current?.from === next?.from && current?.to === next?.to ? current : next));
  }, [viewportRef]);
  const cancelTaskHoverClose = () => {
    if (hoverCloseTimerRef.current !== undefined) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = undefined;
    }
  };
  const scheduleTaskHoverClose = () => {
    cancelTaskHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = undefined;
      setHoveredTask(undefined);
    }, 180);
  };
  useEffect(
    () => () => {
      cancelTaskHoverClose();
      activeDragDisposeRef.current?.();
      activeDragDisposeRef.current = undefined;
      window.clearTimeout(suppressClickTimerRef.current);
      window.clearTimeout(revealTimerRef.current);
    },
    [],
  );
  // A linked task has a Jira link overlay (an anchor) over its bar; hovering it opens the bar's task card.
  const taskGroupFor = (target: Element): SVGGElement | null => {
    const group = target.closest<SVGGElement>("[data-task-id]");
    if (group) return group;
    const href = target.closest("a")?.getAttribute("href");
    const taskId = href ? [...jiraLinked.details].find(([, item]) => item.url === href)?.[0] : undefined;
    return taskId
      ? ([...(previewRef.current?.querySelectorAll<SVGGElement>("[data-task-id]") ?? [])].find(
          (item) => item.getAttribute("data-task-id") === taskId,
        ) ?? null)
      : null;
  };
  const showTaskDetails = (group: SVGGElement | null) => {
    const id = group?.getAttribute("data-task-id");
    const preview = previewRef.current?.getBoundingClientRect();
    if (!group || !id || id === selectedTaskId || !preview) return;
    cancelTaskHoverClose();
    const rect = group.getBoundingClientRect();
    setHoveredTask({
      id,
      x: Math.min(preview.width - 270, Math.max(8, rect.right - preview.left + 8)),
      y: Math.max(8, rect.top - preview.top),
    });
  };
  const trackDrag = (handlers: WindowPointerDragHandlers) => {
    activeDragDisposeRef.current?.();
    const dispose = trackWindowPointerDrag({
      ...handlers,
      end: (endEvent) => {
        activeDragDisposeRef.current = undefined;
        handlers.end(endEvent);
      },
      cancel: () => {
        activeDragDisposeRef.current = undefined;
        handlers.cancel();
      },
    });
    activeDragDisposeRef.current = dispose;
  };
  const suppressGestureClick = () => {
    suppressNextClickRef.current = true;
    window.clearTimeout(suppressClickTimerRef.current);
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickTimerRef.current = undefined;
      suppressNextClickRef.current = false;
    }, 0);
  };
  const calendar = useMemo(() => parseGanttCalendar(source), [source]);
  // An older preview stays visible during typing. Its geometry and interaction
  // overlays must describe the source that produced that SVG.
  const renderedGantt = useMemo(
    () => (renderedSource === undefined ? undefined : parseGantt(renderedSource).document),
    [renderedSource],
  );
  const overlaySource = renderedSource ?? source;
  const overlayCalendar = useMemo(() => parseGanttCalendar(overlaySource), [overlaySource]);
  const overlayTasks = renderedGantt?.tasks ?? tasks;
  const overlayDependencies = renderedGantt?.dependencies ?? dependencies;
  const overlayDividers = renderedGantt?.dividers ?? dividers;
  const overlaySeparators = renderedGantt?.verticalSeparators ?? verticalSeparators;
  const overlayProjectStart = renderedGantt
    ? renderedGantt.projectStart?.resolved
      ? renderedGantt.projectStart.value
      : undefined
    : projectStart;
  const overlaySvgRef = useRef<SvgInput | undefined>(undefined);
  const decoratedSvgRef = useRef<SvgInput | undefined>(undefined);
  const overlayResult = useMemo(() => {
    const started = performance.now();
    // The renderer's SVG is parsed once here; the overlay and legend edit that document in place and the
    // decoration memo below continues from it, so nothing is serialised and re-parsed on the way to the page.
    const parsed = svg ? measurePreviewPhase("overlay-parse", () => parseSvgDocument(svg)) : undefined;
    if (parsed) {
      if (overlayTasks.length)
        decorateCanonicalGanttDocument(
          parsed,
          overlayTasks,
          overlayDependencies,
          overlayDividers,
          resourceFilter,
          scheduleGhost,
          overlayProjectStart,
          overlayCalendar,
          overlaySeparators,
        );
      makeLegendLabelsInteractiveInDocument(parsed, parseLegendEntries(overlaySource));
    }
    const value = reuseEqualSvg(overlaySvgRef.current, (parsed ?? svg) as SvgInput | undefined);
    overlaySvgRef.current = value;
    const result = { value, durationMs: performance.now() - started };
    recordPreviewPhase("overlay-chain", started);
    return result;
  }, [
    svg,
    overlayTasks,
    overlayDependencies,
    overlayDividers,
    overlaySeparators,
    resourceFilter,
    scheduleGhost,
    overlayProjectStart,
    overlayCalendar,
    overlaySource,
  ]);
  const interactiveSvg = overlayResult.value;
  const jiraLinked = useJiraLinked();
  const [showJiraKeys, setShowJiraKeys] = useState(() => storageGet(JIRA_SHOW_KEYS_KEY) === "1");
  const forecastTimeZone = progressForecast?.timeZone ?? "UTC";
  // With a forecast enabled, `today` in the source resolves in the forecast time zone like its status date.
  const planTimeZone = progressForecast?.enabled ? forecastTimeZone : undefined;
  const resolvedDates = useMemo(
    () => sharedDates ?? resolveTaskDates(tasks, dependencies, projectStart, calendar, planTimeZone),
    [sharedDates, tasks, dependencies, projectStart, calendar, planTimeZone],
  );
  const forecastAsOf = progressForecast?.asOf ?? forecastToday(forecastTimeZone);
  const [forecastSelectedTaskId, setForecastSelectedTaskId] = useState<string>();
  const [applyReview, setApplyReview] = useState<ForecastApplyReview>();
  const progressForecastResult = useMemo(
    () =>
      progressForecast?.enabled
        ? calculateProgressForecast(
            tasks,
            dependencies,
            resolvedDates,
            calendar,
            forecastAsOf,
            progressForecast.remainingDays,
          )
        : undefined,
    [tasks, dependencies, resolvedDates, calendar, forecastAsOf, progressForecast],
  );
  const applyReviewStale = Boolean(
    applyReview &&
    (source !== applyReview.sourceBefore ||
      forecastAsOf !== applyReview.asOf ||
      !progressForecast?.enabled ||
      JSON.stringify(progressForecast.remainingDays) !== JSON.stringify(applyReview.overridesBefore)),
  );
  const baselineCalendar = useMemo(() => parseGanttCalendar(baselineSource ?? ""), [baselineSource]);
  const baselineRender = useRenderer(baselineSource ?? "", Boolean(baselineSource), "native");
  const baselineOverlaySvg = useMemo(() => {
    const parsed =
      baselineRender.result?.svg && baselineTasks.length ? parseSvgDocument(baselineRender.result.svg) : undefined;
    if (parsed)
      decorateCanonicalGanttDocument(
        parsed,
        baselineTasks,
        baselineDependencies,
        [],
        "",
        undefined,
        baselineProjectStart,
        baselineCalendar,
        [],
      );
    return parsed;
  }, [baselineRender.result?.svg, baselineTasks, baselineDependencies, baselineProjectStart, baselineCalendar]);
  const baselineDates = useMemo(
    () => resolveTaskDates(baselineTasks, baselineDependencies, baselineProjectStart, baselineCalendar, planTimeZone),
    [baselineTasks, baselineDependencies, baselineProjectStart, baselineCalendar, planTimeZone],
  );
  const renderedBaselineGeometry = useMemo(
    () => extractRenderedTaskGeometry(baselineOverlaySvg, baselineDates),
    [baselineOverlaySvg, baselineDates],
  );
  const renderedCurrentGeometry = useMemo(
    () => extractRenderedTaskGeometry(baselineDates.size ? interactiveSvg : undefined, resolvedDates),
    [interactiveSvg, resolvedDates, baselineDates],
  );
  const baselineLabels = useMemo(() => new Map(baselineTasks.map((task) => [task.id, task.label])), [baselineTasks]);
  const variance = useMemo(
    () => calculateTaskVariance(resolvedDates, baselineDates, renderedCurrentGeometry, renderedBaselineGeometry),
    [resolvedDates, baselineDates, renderedCurrentGeometry, renderedBaselineGeometry],
  );
  const comparisonDates = useMemo(
    () => effectiveBaselineDates(tasks, resolvedDates, calendar),
    [tasks, resolvedDates, calendar],
  );
  const baselineComparisonDates = useMemo(
    () => effectiveBaselineDates(baselineTasks, baselineDates, baselineCalendar),
    [baselineTasks, baselineDates, baselineCalendar],
  );
  const changedVariance = useMemo(
    () => calculateTaskVariance(comparisonDates, baselineComparisonDates).filter((item) => item.kind !== "unchanged"),
    [comparisonDates, baselineComparisonDates],
  );
  const dependencyChanges = useMemo(
    () => compareBaselineDependencies(dependencies, baselineDependencies),
    [dependencies, baselineDependencies],
  );
  const currentFinish = scheduleFinish(tasks, resolvedDates);
  const baselineFinish = scheduleFinish(baselineTasks, baselineDates);
  const [showCriticalPath, setShowCriticalPath] = useState(false);
  const [scheduleSort, setScheduleSort] = useState("source");
  const [criticalTasksOnly, setCriticalTasksOnly] = useState(false);
  const [nearCriticalOnly, setNearCriticalOnly] = useState(false);
  const [slackLimit, setSlackLimit] = useState(2);
  const criticalPath = useMemo(
    () => analyzeCriticalPath(tasks, dependencies, resolvedDates, calendar),
    [calendar, dependencies, resolvedDates, tasks],
  );
  const visibleScheduleIds = useMemo(
    () =>
      new Set(
        tasks
          .filter((task) => {
            const slack = criticalPath.slackByTask.get(task.id);
            return (
              slack !== undefined &&
              (criticalTasksOnly ? criticalPath.taskIds.has(task.id) : !nearCriticalOnly || slack <= slackLimit)
            );
          })
          .map((task) => task.id),
      ),
    [tasks, criticalPath, criticalTasksOnly, nearCriticalOnly, slackLimit],
  );
  const criticalIds = useMemo(
    () => (showCriticalPath ? criticalPath.taskIds : new Set<string>()),
    [criticalPath.taskIds, showCriticalPath],
  );
  const showFeedback = (message?: string) => {
    if (!feedbackRef.current) return;
    feedbackRef.current.textContent = message ?? "";
    feedbackRef.current.hidden = !message;
  };
  // Selection and source-highlight markers are applied to the installed SVG DOM (see
  // MemoizedSvgMarkup) rather than to this string, so selecting, hovering or moving the
  // cursor does not re-decorate, re-sanitize and reinstall the whole diagram.
  const markedTaskIds = useMemo(() => {
    // A source-highlighted task is marked as before; a multi-task selection stays marked alongside it.
    const multiSelection = selectedTaskIds && selectedTaskIds.length > 1 ? selectedTaskIds : [];
    return new Set([highlightedTaskId ?? selectedTaskId, ...multiSelection].filter((id): id is string => Boolean(id)));
  }, [highlightedTaskId, selectedTaskId, selectedTaskIds]);
  const decoratedSvg = useMemo(() => {
    // A string here is an SVG that wasn't well-formed XML: it goes to the sanitiser as it is, undecorated.
    if (!interactiveSvg || typeof interactiveSvg === "string") return interactiveSvg;
    const decorateStarted = performance.now();
    // Edit a copy: the overlay document is shared by every decoration change (Jira status, critical path, forecast).
    const document = interactiveSvg.cloneNode(true) as Document;
    applyTaskMarkers(document, {
      remoteEdit:
        remoteEditTaskId && remoteEditColor ? { taskId: remoteEditTaskId, color: remoteEditColor } : undefined,
      jiraStatuses: jiraTaskStatuses,
      projectLinkedTaskIds,
    });
    decorateJiraLinkMarkersInDocument(
      document,
      jiraMarkersFrom(jiraTaskStatuses, jiraLinked.details, JIRA_UNAVAILABLE_MESSAGE),
      showJiraKeys,
    );
    decorateScheduleAnalysisInDocument(
      document,
      criticalIds,
      variance,
      resolvedDates,
      baselineDates,
      renderedBaselineGeometry,
      baselineLabels,
    );
    if (remoteEditTaskId && remoteEditColor && remoteEditName)
      decorateRemoteEditBadgeInDocument(document, remoteEditTaskId, remoteEditColor, remoteEditName);
    if (progressForecastResult)
      addGanttForecastOverlayToDocument(
        document,
        progressForecastResult,
        forecastAsOf,
        calendar,
        forecastSelectedTaskId,
      );
    else if (showCriticalPath && (criticalTasksOnly || nearCriticalOnly) && !criticalPath.blockers.length) {
      for (const element of document.querySelectorAll(
        "[data-task-id], [data-visual-task-id], [data-progress-task-id], [data-completion-marker], [data-baseline-task-id]",
      )) {
        const id =
          element.getAttribute("data-task-id") ??
          element.getAttribute("data-visual-task-id") ??
          element.getAttribute("data-progress-task-id") ??
          element.getAttribute("data-completion-marker") ??
          element.getAttribute("data-baseline-task-id");
        if (id && !visibleScheduleIds.has(id)) element.remove();
      }
      for (const element of document.querySelectorAll("[data-dependency-index]")) {
        const dependency = dependencies[Number(element.getAttribute("data-dependency-index"))];
        if (
          dependency &&
          (!visibleScheduleIds.has(dependency.predecessorTaskId) || !visibleScheduleIds.has(dependency.successorTaskId))
        )
          element.remove();
      }
    }
    recordPreviewPhase("decorate-chain", decorateStarted);
    decoratedSvgRef.current = reuseEqualSvg(decoratedSvgRef.current, document);
    return decoratedSvgRef.current;
  }, [
    showCriticalPath,
    criticalTasksOnly,
    nearCriticalOnly,
    visibleScheduleIds,
    criticalPath,
    dependencies,
    interactiveSvg,
    remoteEditTaskId,
    remoteEditColor,
    remoteEditName,
    criticalIds,
    variance,
    resolvedDates,
    baselineDates,
    renderedBaselineGeometry,
    baselineLabels,
    jiraTaskStatuses,
    jiraLinked.details,
    showJiraKeys,
    projectLinkedTaskIds,
    progressForecastResult,
    forecastAsOf,
    forecastSelectedTaskId,
    calendar,
  ]);
  // Refresh the Timeline slider's date range after a render, zoom or pane resize, not only on scroll.
  useEffect(() => {
    const frame = window.requestAnimationFrame(updateVisibleDates);
    const viewport = viewportRef.current;
    const observer =
      viewport && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => updateVisibleDates()) : undefined;
    if (viewport) observer?.observe(viewport);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [decoratedSvg, zoom, updateVisibleDates, viewportRef]);
  const visibleTimelineDates = useMemo(() => {
    // Timeline visibility is only displayed in the baseline comparison report.
    if (!baselineSource || progressForecast?.enabled || !decoratedSvg || typeof DOMParser === "undefined")
      return new Set<string>();
    const document =
      typeof decoratedSvg === "string" ? new DOMParser().parseFromString(decoratedSvg, "image/svg+xml") : decoratedSvg;
    return new Set(
      [...document.querySelectorAll<SVGElement>("[data-timeline-date]")]
        .map((element) => element.getAttribute("data-timeline-date"))
        .filter((date): date is string => Boolean(date)),
    );
  }, [baselineSource, progressForecast?.enabled, decoratedSvg]);
  useEffect(() => {
    const svg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg");
    if (!svg) return;
    alignClosedDayHatching(svg);
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled && svg.isConnected) alignClosedDayHatching(svg);
    });
    return () => {
      cancelled = true;
    };
  }, [decoratedSvg, zoom]);
  const hoveredJira = hoveredTask ? jiraLinked.details.get(hoveredTask.id) : undefined;
  const hoverDates = hoveredTask ? resolvedDates.get(hoveredTask.id) : undefined;
  const hoverCardRef = useRef<HTMLElement>(null);
  // The card grows when a task has Jira details; keep its bottom edge inside the preview.
  useLayoutEffect(() => {
    const card = hoverCardRef.current;
    const preview = previewRef.current?.getBoundingClientRect();
    if (!card || !preview || !hoveredTask) return;
    const overflow = card.getBoundingClientRect().bottom - (preview.bottom - 8);
    if (overflow > 0) card.style.top = `${Math.max(8, hoveredTask.y - overflow)}px`;
  }, [hoveredTask, hoveredJira]);
  const hoverDetails = hoveredTask
    ? taskHoverDetails(
        tasks.find((item) => item.id === hoveredTask.id),
        dependencies,
        tasks,
        resolvedDates.get(hoveredTask.id),
        progressForecast?.enabled ? undefined : criticalPath,
      )
    : undefined;

  const revealTask = useCallback(
    (taskId: string | undefined) => {
      if (!taskId) return;
      const viewport = viewportRef.current;
      const visual = [
        ...(previewRef.current?.querySelectorAll<SVGGraphicsElement>("[data-visual-task-id]") ?? []),
      ].find((item) => item.getAttribute("data-visual-task-id") === taskId);
      if (!viewport || !visual) return;
      const viewportRect = viewport.getBoundingClientRect();
      const rect = visual.getBoundingClientRect();
      const horizontal =
        rect.width <= viewportRect.width - 48
          ? rect.left + rect.width / 2 - (viewportRect.left + viewportRect.width / 2)
          : rect.right - (viewportRect.right - 24);
      viewport.scrollBy({
        left: horizontal,
        top: rect.top + rect.height / 2 - (viewportRect.top + viewportRect.height / 2),
        behavior: "auto",
      });
    },
    [viewportRef],
  );
  const jumpToday = () => {
    const viewport = viewportRef.current;
    const svg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg");
    if (!viewport || !svg) return;
    const reference = tasks.find((task) => resolvedDates.get(task.id)?.start);
    const group = reference
      ? [...svg.querySelectorAll<SVGGElement>("[data-task-id]")].find(
          (item) => item.getAttribute("data-task-id") === reference.id,
        )
      : undefined;
    const bar = group?.querySelector<SVGRectElement>(".bar");
    const start = reference ? resolvedDates.get(reference.id)?.start : undefined;
    if (!bar || !start) {
      onInteractionMessage("No resolved task date is available to locate today");
      return;
    }
    const dayWidth = Number(group?.getAttribute("data-day-width") ?? 16);
    const delta = Math.round((Date.now() - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
    const scale = svgScreenScale(svg);
    const svgRect = svg.getBoundingClientRect();
    const x =
      svgRect.left - viewport.getBoundingClientRect().left + (Number(bar.getAttribute("x")) + delta * dayWidth) * scale;
    viewport.scrollBy({ left: x - viewport.clientWidth / 2, behavior: "smooth" });
    onInteractionMessage("Centered the timeline on today");
  };
  const adjacentTask = (direction: -1 | 1) => {
    const index = tasks.findIndex((item) => item.id === selectedTaskId);
    const next = tasks[Math.min(tasks.length - 1, Math.max(0, (index < 0 ? 0 : index) + direction))];
    if (next) {
      onTaskSelect(next.id);
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = window.setTimeout(() => revealTask(next.id), 0);
    }
  };
  // Stage's floating cluster drives the same navigation handlers through an event instead of the toolbar buttons.
  const navigationHandlers = useRef({ jumpToday, adjacentTask });
  navigationHandlers.current = { jumpToday, adjacentTask };
  useEffect(() => {
    const navigate = (event: Event) => {
      const action = (event as CustomEvent<{ action?: "today" | "previous" | "next" }>).detail?.action;
      if (!previewRef.current?.closest(".workspace")) return;
      if (action === "today") navigationHandlers.current.jumpToday();
      else if (action === "previous") navigationHandlers.current.adjacentTask(-1);
      else if (action === "next") navigationHandlers.current.adjacentTask(1);
    };
    window.addEventListener("gantt-navigate", navigate);
    return () => window.removeEventListener("gantt-navigate", navigate);
  }, []);
  // View → Diagram settings shortcuts open Diagram options and focus the control for their target.
  useEffect(() => {
    const reveal = (event: Event) => {
      if (!previewRef.current?.closest(".workspace")) return;
      const target = (event as CustomEvent<{ target?: DiagramOptionTarget }>).detail?.target ?? "options";
      setDiagramOptionsOpen(true);
      setOptionFocusRequest((previous) => ({ id: previous.id + 1, target }));
    };
    window.addEventListener(OPEN_DIAGRAM_OPTION_EVENT, reveal);
    return () => window.removeEventListener(OPEN_DIAGRAM_OPTION_EVENT, reveal);
  }, []);
  useEffect(() => {
    if (!selectedTaskId) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      // Wait for layout to start the zoom transition before observing its completion.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (cancelled) return;
      const diagram = previewRef.current?.querySelector(".diagram");
      await Promise.all((diagram?.getAnimations() ?? []).map((animation) => animation.finished.catch(() => undefined)));
      if (!cancelled) revealTask(selectedTaskId);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [revealTask, selectedTaskId, interactiveSvg, zoom]);
  useEffect(() => {
    if (selectedTaskId) setHoveredTask(undefined);
  }, [selectedTaskId]);

  const selectFromEvent = (event: React.SyntheticEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      event.stopPropagation();
      return;
    }
    const target = event.target as Element;
    const baselineTaskId = target.closest(".baseline-bar")?.getAttribute("data-baseline-task-id");
    if (baselineTaskId) {
      onDependencySelect(undefined);
      onTaskSelect(baselineTaskId);
      return;
    }
    const legendColor = target.closest("[data-legend-color]")?.getAttribute("data-legend-color");
    if (legendColor) {
      onLegendEditRequest(legendColor);
      return;
    }
    if (target.closest("a[href]")) return;
    const noteOwner = target.closest("[data-note-owner]")?.getAttribute("data-note-owner");
    if (noteOwner?.startsWith("task:")) {
      onDependencySelect(undefined);
      onNoteSelect(noteOwner.slice(5));
      return;
    }
    const timelineDate = target.closest("[data-timeline-date]")?.getAttribute("data-timeline-date");
    if (timelineDate) {
      onDateHighlightRequest(timelineDate);
      return;
    }
    const dependency = target.closest("[data-dependency-index]");
    if (dependency) {
      const click = event.nativeEvent;
      if (click instanceof MouseEvent) {
        const svg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg") ?? null;
        const taskId = taskIdAtPoint(svg, click.clientX, click.clientY);
        if (taskId) {
          onDependencySelect(undefined);
          onTaskSelect(taskId);
          return;
        }
      }
      const index = Number(dependency.getAttribute("data-dependency-index"));
      if (Number.isInteger(index)) onDependencySelect(index);
      return;
    }
    const divider = target.closest("[data-divider-index]");
    if (divider) {
      const index = Number(divider.getAttribute("data-divider-index"));
      if (Number.isInteger(index)) onDividerSelect(index);
      return;
    }
    const verticalSeparator = target.closest("[data-vertical-separator-index]");
    if (verticalSeparator) {
      const index = Number(verticalSeparator.getAttribute("data-vertical-separator-index"));
      if (Number.isInteger(index)) onVerticalSeparatorSelect(index);
      return;
    }
    const task = target.closest<SVGGElement>("[data-task-id]");
    const id = task?.getAttribute("data-task-id") ?? pointerTaskIdRef.current;
    pointerTaskIdRef.current = undefined;
    if (id) {
      onDependencySelect(undefined);
      onTaskSelect(id);
      return;
    }
    onBackgroundSelect();
  };

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    toggledOnPointerDownRef.current = false;
    const target = event.target as Element;
    const verticalSeparator = target.closest<SVGGElement>("[data-vertical-separator-index]");
    if (verticalSeparator) {
      const index = Number(verticalSeparator.getAttribute("data-vertical-separator-index"));
      if (!Number.isInteger(index)) return;
      event.preventDefault();
      draggingRef.current = true;
      const startX = event.clientX;
      const scale = svgScreenScale(verticalSeparator.ownerSVGElement);
      const dayWidth = Number(verticalSeparator.getAttribute("data-day-width") ?? 16);
      let days = 0;
      const moveVertical = (moveEvent: PointerEvent) => {
        days = Math.round((moveEvent.clientX - startX) / (dayWidth * scale));
        verticalSeparator.setAttribute("transform", `translate(${days * dayWidth} 0)`);
        showFeedback(
          days
            ? `Move vertical separator ${days > 0 ? "+" : ""}${days} day${Math.abs(days) === 1 ? "" : "s"}`
            : undefined,
        );
      };
      const resetVertical = () => {
        verticalSeparator.removeAttribute("transform");
        showFeedback();
        draggingRef.current = false;
      };
      trackDrag({
        capture: true,
        move: moveVertical,
        end: () => {
          resetVertical();
          if (days) suppressGestureClick();
          if (days) onVerticalSeparatorMove(index, days);
        },
        cancel: resetVertical,
      });
      return;
    }
    const divider = target.closest<SVGGElement>("[data-divider-index]");
    if (divider) {
      const index = Number(divider.getAttribute("data-divider-index"));
      if (!Number.isInteger(index)) return;
      event.preventDefault();
      draggingRef.current = true;
      safelyCapturePointer(event.currentTarget, event.pointerId);
      const startY = event.clientY;
      const scale = svgScreenScale(divider.ownerSVGElement);
      const visuals = [
        ...(divider.ownerSVGElement?.querySelectorAll<SVGGraphicsElement>(`[data-visual-divider-index="${index}"]`) ??
          []),
      ];
      const originalTransforms = [divider, ...visuals].map((item) => item.getAttribute("transform"));
      let targetId: string | undefined;
      let moved = false;
      const moveDivider = (moveEvent: PointerEvent) => {
        const deltaY = moveEvent.clientY - startY;
        if (Math.abs(deltaY) > 5) moved = true;
        [divider, ...visuals].forEach((item) => item.setAttribute("transform", `translate(0 ${deltaY / scale})`));
        const drop = dividerDropAtY(divider.ownerSVGElement, moveEvent.clientY);
        targetId = drop?.beforeTaskId;
        highlightReorderTarget(divider.ownerSVGElement, targetId);
        showDividerDropIndicator(divider.ownerSVGElement, drop?.screenY);
        const before = tasks.find((item) => item.id === drop?.beforeTaskId);
        const after = tasks.find((item) => item.id === drop?.afterTaskId);
        showFeedback(
          before && after
            ? `Place ${dividers[index]?.label ?? "divider"} between ${after.label} and ${before.label}`
            : before
              ? `Place ${dividers[index]?.label ?? "divider"} before ${before.label}`
              : after
                ? `Place ${dividers[index]?.label ?? "divider"} after ${after.label}`
                : "Choose a task boundary",
        );
      };
      const resetDivider = () => {
        [divider, ...visuals].forEach((item, itemIndex) => {
          const original = originalTransforms[itemIndex];
          if (original === null || original === undefined) item.removeAttribute("transform");
          else item.setAttribute("transform", original);
        });
        highlightReorderTarget(divider.ownerSVGElement, undefined);
        showDividerDropIndicator(divider.ownerSVGElement, undefined);
        showFeedback();
        draggingRef.current = false;
        setHoveredTask(undefined);
      };
      trackDrag({
        capture: true,
        move: moveDivider,
        end: () => {
          resetDivider();
          suppressGestureClick();
          if (moved) onDividerReorder(index, targetId);
          else onDividerSelect(index);
        },
        cancel: resetDivider,
      });
      return;
    }
    const task = target.closest<SVGGElement>("[data-task-id]");
    const id = task?.getAttribute("data-task-id");
    pointerTaskIdRef.current = id ?? undefined;
    if (!task || !id) return;
    if (onTaskToggle && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      // A modified click edits the multi-task selection instead of starting a drag.
      event.preventDefault();
      pointerTaskIdRef.current = undefined;
      // The click follows pointerup, not pointerdown, so suppress it from there.
      toggledOnPointerDownRef.current = true;
      onTaskToggle(id);
      return;
    }
    const dependencyHandle = target.closest<SVGGraphicsElement>("[data-dependency-handle]");
    if (dependencyHandle) {
      const predecessorAnchor = dependencyHandle.getAttribute("data-dependency-handle") === "start" ? "start" : "end";
      const pointerStart = { x: event.clientX, y: event.clientY };
      event.preventDefault();
      safelyCapturePointer(event.currentTarget, event.pointerId);
      const previewRect = previewRef.current?.getBoundingClientRect();
      const handleRect = dependencyHandle.getBoundingClientRect();
      if (!previewRect) return;
      const x1 = handleRect.left + handleRect.width / 2 - previewRect.left;
      const y1 = handleRect.top + handleRect.height / 2 - previewRect.top;
      setConnection({ x1, y1, x2: x1, y2: y1 });
      const connectionSvg = dependencyHandle.ownerSVGElement;
      connectionSvg?.classList.add("connection-active");
      onInteractionMessage(`Connect ${id}'s ${predecessorAnchor} to another task anchor`);
      let highlightedTarget: { taskId: string; anchor: "start" | "end" } | undefined;
      const moveConnection = (moveEvent: PointerEvent) => {
        const liveSvg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg") ?? null;
        const exactTarget = dependencyAnchorAtPoint(liveSvg, moveEvent.clientX, moveEvent.clientY, id);
        const fallbackId = exactTarget ? undefined : taskIdAtPoint(liveSvg, moveEvent.clientX, moveEvent.clientY);
        const nextTarget =
          exactTarget ??
          (fallbackId && fallbackId !== id ? { taskId: fallbackId, anchor: "start" as const } : undefined);
        if (nextTarget?.taskId !== highlightedTarget?.taskId || nextTarget?.anchor !== highlightedTarget?.anchor) {
          highlightConnectionTarget(liveSvg, nextTarget?.taskId, nextTarget?.anchor);
          highlightedTarget = nextTarget;
        }
        const targetGroup = nextTarget
          ? [...(liveSvg?.querySelectorAll<SVGGElement>("[data-task-id]") ?? [])].find(
              (group) => group.getAttribute("data-task-id") === nextTarget.taskId,
            )
          : undefined;
        const targetHandleRect = targetGroup
          ?.querySelector(`[data-dependency-target-handle="${nextTarget?.anchor ?? "start"}"]`)
          ?.getBoundingClientRect();
        setConnection({
          x1,
          y1,
          x2: targetHandleRect
            ? targetHandleRect.left + targetHandleRect.width / 2 - previewRect.left
            : moveEvent.clientX - previewRect.left,
          y2: targetHandleRect
            ? targetHandleRect.top + targetHandleRect.height / 2 - previewRect.top
            : moveEvent.clientY - previewRect.top,
        });
      };
      const cancelConnection = () => {
        setConnection(undefined);
        const liveSvg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg") ?? null;
        for (const svgElement of new Set([liveSvg, connectionSvg, task.ownerSVGElement])) {
          highlightConnectionTarget(svgElement, undefined);
          svgElement?.classList.remove("connection-active");
        }
        onInteractionMessage(undefined);
      };
      const endConnection = (upEvent: PointerEvent) => {
        setConnection(undefined);
        if (Math.hypot(upEvent.clientX - pointerStart.x, upEvent.clientY - pointerStart.y) < 5) {
          highlightConnectionTarget(task.ownerSVGElement, undefined);
          task.ownerSVGElement?.classList.remove("connection-active");
          onInteractionMessage(undefined);
          onDependencySelect(undefined);
          onTaskSelect(id);
          return;
        }
        const liveSvg = previewRef.current?.querySelector<SVGSVGElement>(".diagram svg") ?? null;
        const exactTarget = dependencyAnchorAtPoint(liveSvg, upEvent.clientX, upEvent.clientY, id);
        const fallbackId = exactTarget ? undefined : taskIdAtPoint(liveSvg, upEvent.clientX, upEvent.clientY);
        const dependencyTarget =
          exactTarget ??
          (fallbackId && fallbackId !== id ? { taskId: fallbackId, anchor: "start" as const } : undefined);
        highlightConnectionTarget(liveSvg, undefined);
        liveSvg?.classList.remove("connection-active");
        if (dependencyTarget) {
          suppressGestureClick();
          onInteractionMessage(undefined);
          onDependencyCreate(id, dependencyTarget.taskId, predecessorAnchor, dependencyTarget.anchor);
        } else
          onInteractionMessage(
            fallbackId === id
              ? "A task cannot depend on itself"
              : "Drop the connection on another task's start or end anchor",
          );
      };
      trackDrag({ move: moveConnection, end: endConnection, cancel: cancelConnection });
      return;
    }
    const resizeHandle = target.closest("[data-resize-handle]");
    if (resizeHandle) {
      event.preventDefault();
      draggingRef.current = true;
      safelyCapturePointer(event.currentTarget, event.pointerId);
      const bar = task.querySelector<SVGRectElement>(".bar");
      const visualBar = visualTaskElements(task.ownerSVGElement, id).find(
        (item): item is SVGRectElement => item instanceof SVGRectElement,
      );
      const dayWidth = Number(task.getAttribute("data-day-width") ?? 16);
      const pixelsPerSvgUnit = svgScreenScale(task.ownerSVGElement);
      const originalWidth = Number(bar?.getAttribute("width") ?? dayWidth);
      const originalVisualWidth = visualBar?.getAttribute("width");
      const previewBar = createTaskGhost(task, visualBar ?? bar);
      const startX = event.clientX;
      const initialScrollLeft = viewportRef.current?.scrollLeft ?? 0;
      // The cursor is measured in screen pixels but the bar lives in scrolled content: scrolling mid-drag
      // (wheel, trackpad inertia) moves the timeline under a stationary cursor, so count it as drag distance.
      const scrollShift = () => (viewportRef.current?.scrollLeft ?? 0) - initialScrollLeft;
      let snappedDays = 0;
      let durationDelta = 0;
      let lastDisplayedDays: number | undefined;
      const moveResize = (moveEvent: PointerEvent) => {
        const rawDays = (moveEvent.clientX - startX + scrollShift()) / (dayWidth * pixelsPerSvgUnit);
        const durationUnit = task.getAttribute("data-duration-unit");
        const step = moveEvent.shiftKey ? 7 : durationUnit === "month" ? 30 : durationUnit === "week" ? 7 : 1;
        snappedDays = Math.round(rawDays / step) * step;
        const modelTask = tasks.find((item) => item.id === id);
        const calendarTarget = modelTask
          ? calendarResizeTarget(modelTask, snappedDays, calendar, taskAllocationPercent(modelTask))
          : undefined;
        if (calendarTarget) {
          snappedDays = calendarTarget.calendarDays;
          durationDelta = calendarTarget.durationDelta;
        } else durationDelta = snappedDays;
        if (snappedDays === lastDisplayedDays) return;
        lastDisplayedDays = snappedDays;
        const width = Math.max(dayWidth, originalWidth + snappedDays * dayWidth);
        bar?.setAttribute("width", String(width));
        visualBar?.setAttribute("width", String(width));
        previewBar?.setAttribute("width", String(width));
        resizeHandle.setAttribute("x", String(Number(bar?.getAttribute("x") ?? 0) + width - 5));
        previewDependencyPaths(task.ownerSVGElement, id, 0, snappedDays * dayWidth);
        showFeedback(
          calendarTarget
            ? `Ends ${calendarTarget.endDate} · ${(modelTask?.duration?.value ?? 0) + durationDelta} days (${durationDelta > 0 ? "+" : ""}${durationDelta})`
            : resizeTaskFeedback(modelTask, durationDelta),
        );
      };
      const finishResize = (apply: boolean) => {
        bar?.setAttribute("width", String(originalWidth));
        if (visualBar && originalVisualWidth !== null && originalVisualWidth !== undefined)
          visualBar.setAttribute("width", originalVisualWidth);
        resizeHandle.setAttribute("x", String(Number(bar?.getAttribute("x") ?? 0) + originalWidth - 5));
        resetDependencyPaths(task.ownerSVGElement);
        previewBar?.remove();
        showFeedback();
        draggingRef.current = false;
        setHoveredTask(undefined);
        // A cancelled gesture (touch cancel, unmount) restores the bar without changing the task.
        if (!apply) return;
        suppressGestureClick();
        onTaskSelect(id);
        if (durationDelta !== 0) onTaskResize(id, durationDelta, snappedDays);
      };
      trackDrag({ move: moveResize, end: () => finishResize(true), cancel: () => finishResize(false) });
      return;
    }
    const canMoveDates = task.getAttribute("data-draggable") === "true";
    event.preventDefault();
    draggingRef.current = true;
    safelyCapturePointer(event.currentTarget, event.pointerId);
    const interactionHost = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    const dayWidth = Number(task.getAttribute("data-day-width") ?? 16);
    const pixelsPerSvgUnit = svgScreenScale(task.ownerSVGElement);
    const screenDayWidth = timelineColumnScreenWidth(task.ownerSVGElement) ?? dayWidth * pixelsPerSvgUnit;
    const timelineColumns = timelineScreenColumns(task.ownerSVGElement);
    const sourceStart = resolvedDates.get(id)?.start;
    let renderedStart = sourceStart;
    while (renderedStart && !isWorkingDate(renderedStart, calendar)) renderedStart = shiftDate(renderedStart, 1);
    const startColumnIndex = timelineColumns.findIndex((column) => column.date === renderedStart);
    const visualElements = visualTaskElements(task.ownerSVGElement, id);
    const previewBar = createTaskGhost(
      task,
      visualElements.find((element): element is SVGRectElement => element instanceof SVGRectElement) ??
        task.querySelector<SVGRectElement>(".bar"),
    );
    const originalTransforms = visualElements.map((element) => element.getAttribute("transform"));
    const originalTaskTransform = task.getAttribute("transform");
    // Dragging one task of a multi-task selection moves the others by the same number of days.
    const companionIds =
      onTasksMove && selectedTaskIds && selectedTaskIds.length > 1 && selectedTaskIds.includes(id)
        ? selectedTaskIds.filter((item) => item !== id)
        : [];
    const companionElements = companionIds.flatMap((companionId) => [
      ...[...(task.ownerSVGElement?.querySelectorAll<SVGGraphicsElement>("[data-task-id]") ?? [])].filter(
        (element) => element.getAttribute("data-task-id") === companionId,
      ),
      ...visualTaskElements(task.ownerSVGElement, companionId),
    ]);
    const companionTransforms = companionElements.map((element) => element.getAttribute("transform"));
    let snappedDays = 0;
    let sourceMoveDays = 0;
    let lastDisplayedDays: number | undefined;
    let dragMode: "pending" | "horizontal" | "vertical" = "pending";
    let reorderTargetId: string | undefined;
    let ended = false;
    let lastClientX = startX;
    const initialScrollLeft = viewportRef.current?.scrollLeft ?? 0;
    // Column centres were measured at pointer-down; later scrolling moves the timeline under the cursor.
    const snapHorizontal = (clientX: number, step = 1): { visualDays: number; sourceDays: number } => {
      const deltaX = clientX - startX + ((viewportRef.current?.scrollLeft ?? 0) - initialScrollLeft);
      if (Math.abs(deltaX) < screenDayWidth / 2) return { visualDays: 0, sourceDays: 0 };
      const startColumn = timelineColumns[startColumnIndex];
      if (startColumn && sourceStart) {
        const targetX = startColumn.center + deltaX;
        const target = timelineColumns.reduce((closest, column) =>
          Math.abs(column.center - targetX) < Math.abs(closest.center - targetX) ? column : closest,
        );
        const sourceDay = Date.parse(`${sourceStart}T00:00:00Z`) / 86_400_000;
        const renderedDay = Date.parse(`${startColumn.date}T00:00:00Z`) / 86_400_000;
        const targetDay = Date.parse(`${target.date}T00:00:00Z`) / 86_400_000;
        if (Number.isFinite(sourceDay) && Number.isFinite(renderedDay) && Number.isFinite(targetDay))
          return {
            visualDays: Math.round((targetDay - renderedDay) / step) * step,
            sourceDays: Math.round((targetDay - sourceDay) / step) * step,
          };
      }
      const days = Math.round(deltaX / screenDayWidth / step) * step;
      return { visualDays: days, sourceDays: days };
    };
    const move = (moveEvent: PointerEvent) => {
      lastClientX = moveEvent.clientX;
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      if (dragMode === "pending" && Math.max(Math.abs(deltaX), Math.abs(deltaY)) > 6)
        dragMode = Math.abs(deltaY) > Math.abs(deltaX) ? "vertical" : "horizontal";
      if (dragMode === "vertical") {
        snappedDays = 0;
        companionElements.forEach((element, index) => {
          const original = companionTransforms[index];
          if (original === null || original === undefined) element.removeAttribute("transform");
          else element.setAttribute("transform", original);
        });
        task.setAttribute("transform", `translate(0 ${deltaY / pixelsPerSvgUnit})`);
        visualElements.forEach((element) =>
          element.setAttribute("transform", `translate(0 ${deltaY / pixelsPerSvgUnit})`),
        );
        previewBar?.setAttribute("transform", `translate(0 ${deltaY / pixelsPerSvgUnit})`);
        reorderTargetId = taskIdAtY(task.ownerSVGElement, moveEvent.clientY, id);
        highlightReorderTarget(task.ownerSVGElement, reorderTargetId);
        const target = tasks.find((item) => item.id === reorderTargetId);
        showFeedback(
          target
            ? `Place ${tasks.find((item) => item.id === id)?.label ?? id} before ${target.label}`
            : "Move to another task row",
        );
        return;
      }
      if (!canMoveDates) {
        snappedDays = 0;
        showFeedback("This task has no date or dependency that can be moved.");
        return;
      }
      const snapped = snapHorizontal(moveEvent.clientX, moveEvent.shiftKey ? 7 : 1);
      snappedDays = snapped.visualDays;
      sourceMoveDays = snapped.sourceDays;
      if (snappedDays === lastDisplayedDays) return;
      lastDisplayedDays = snappedDays;
      task.setAttribute("transform", `translate(${snappedDays * dayWidth} 0)`);
      visualElements.forEach((element) => element.setAttribute("transform", `translate(${snappedDays * dayWidth} 0)`));
      previewBar?.setAttribute("transform", `translate(${snappedDays * dayWidth} 0)`);
      companionElements.forEach((element) =>
        element.setAttribute("transform", `translate(${snappedDays * dayWidth} 0)`),
      );
      previewDependencyPaths(task.ownerSVGElement, id, snappedDays * dayWidth, 0);
      const moving = companionIds.length ? ` ${companionIds.length + 1} tasks` : "";
      showFeedback(
        snappedDays
          ? `Move${moving} ${snappedDays > 0 ? "+" : ""}${snappedDays} day${Math.abs(snappedDays) === 1 ? "" : "s"}`
          : undefined,
      );
    };
    // `pointercancel` (or unmounting mid-drag) aborts: the task is restored without selecting or moving it.
    const end = (endEvent?: Event, aborted = endEvent?.type === "pointercancel") => {
      if (ended) return;
      ended = true;
      if (activeDragDisposeRef.current === abort) activeDragDisposeRef.current = undefined;
      if (!aborted && dragMode !== "vertical" && canMoveDates) {
        const releaseClientX =
          endEvent instanceof PointerEvent && endEvent.type === "pointerup" ? endEvent.clientX : lastClientX;
        const releaseDeltaX = releaseClientX - startX;
        if (dragMode === "pending" && Math.abs(releaseDeltaX) > 6) dragMode = "horizontal";
        const snapped = snapHorizontal(releaseClientX, endEvent instanceof PointerEvent && endEvent.shiftKey ? 7 : 1);
        snappedDays = snapped.visualDays;
        sourceMoveDays = snapped.sourceDays;
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      window.removeEventListener("mouseup", end, true);
      interactionHost.removeEventListener("pointerup", end);
      interactionHost.removeEventListener("pointercancel", end);
      interactionHost.removeEventListener("lostpointercapture", end);
      if (originalTaskTransform === null) task.removeAttribute("transform");
      else task.setAttribute("transform", originalTaskTransform);
      visualElements.forEach((element, index) => {
        const original = originalTransforms[index];
        if (original === null || original === undefined) element.removeAttribute("transform");
        else element.setAttribute("transform", original);
      });
      companionElements.forEach((element, index) => {
        const original = companionTransforms[index];
        if (original === null || original === undefined) element.removeAttribute("transform");
        else element.setAttribute("transform", original);
      });
      resetDependencyPaths(task.ownerSVGElement);
      previewBar?.remove();
      highlightReorderTarget(task.ownerSVGElement, undefined);
      showFeedback();
      draggingRef.current = false;
      if (aborted) {
        setHoveredTask(undefined);
        return;
      }
      // Selection is committed on pointerup. Suppress the synthetic click because
      // opening the inspector replaces the SVG and can retarget that click to the
      // new diagram background, immediately clearing the selection again.
      suppressGestureClick();
      setHoveredTask(undefined);
      if (companionIds.length && dragMode !== "vertical" && sourceMoveDays !== 0) {
        // Keep the multi-task selection: skip the pointer-up selection of the dragged task.
        pointerTaskIdRef.current = undefined;
        onTasksMove?.([id, ...companionIds], sourceMoveDays);
        return;
      }
      onTaskSelect(id);
      if (dragMode === "vertical" && reorderTargetId) onTaskReorder(id, reorderTargetId);
      else if (sourceMoveDays !== 0) onTaskMove(id, sourceMoveDays);
    };
    const abort = () => end(undefined, true);
    activeDragDisposeRef.current?.();
    activeDragDisposeRef.current = abort;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    window.addEventListener("mouseup", end, true);
    interactionHost.addEventListener("pointerup", end);
    interactionHost.addEventListener("pointercancel", end);
    interactionHost.addEventListener("lostpointercapture", end);
  };

  const moreItems: PreviewMenuItem[] = [
    {
      label: "Show selected",
      disabled: !selectedTaskId || Boolean(progressForecast?.enabled),
      title: "Scroll the selected task into view; source stays unchanged",
      run: () => revealTask(selectedTaskId),
    },
    {
      label: progressForecast?.enabled ? "Set forecast date to today" : "Go to today",
      title: progressForecast?.enabled ? "Set the forecast date to today" : "Scroll today into view",
      run: () =>
        progressForecast?.enabled
          ? onProgressForecastChange?.({
              enabled: true,
              remainingDays: progressForecast.remainingDays,
              ...(progressForecast.timeZone ? { timeZone: progressForecast.timeZone } : {}),
            })
          : jumpToday(),
    },
    {
      label: "Diagram options · display, text, filters & move policy",
      checked: diagramOptionsOpen,
      controls: "gantt-diagram-options",
      run: () => setDiagramOptionsOpen((open) => !open),
    },
  ];

  return (
    <section
      className="preview gantt-preview"
      ref={previewRef}
      aria-label="Diagram preview"
      data-render-status={renderStatus}
    >
      <PreviewToolbar
        zoom={zoom}
        onZoomChange={onZoomChange}
        onFit={navigation.fit}
        zoomHidden={Boolean(progressForecast?.enabled)}
        askAi={showAskAi}
        items={moreItems}
        note={
          gestureHintDismissed
            ? undefined
            : {
                text: "Two-finger scroll pans; pinch zooms. View controls leave source unchanged. Time axis and task edits change the diagram. This is also in Help.",
                dismissLabel: "Dismiss tip",
                onDismiss: dismissGestureHint,
              }
        }
        noteIndicator={!gestureHintDismissed}
        hint="Drag a bar to move · Alt+←/→ shifts a day · Alt+↑/↓ reorders"
        leading={
          <span
            className="gantt-plan-navigation"
            role="group"
            aria-label="Task navigation"
            data-forecast-hidden={progressForecast?.enabled || undefined}
            aria-hidden={progressForecast?.enabled || undefined}
            inert={Boolean(progressForecast?.enabled)}
          >
            <button
              data-inspector-trigger
              onClick={() => adjacentTask(-1)}
              aria-label="Previous task"
              title="Select and reveal the previous task; source stays unchanged"
            >
              ↑
            </button>
            <button
              data-inspector-trigger
              onClick={() => adjacentTask(1)}
              aria-label="Next task"
              title="Select and reveal the next task; source stays unchanged"
            >
              ↓
            </button>
          </span>
        }
        trailing={
          selectedDependencyIndex !== undefined ? (
            <button onClick={onDependencyDelete} aria-label="Delete dependency">
              Delete link
            </button>
          ) : undefined
        }
      >
        <div id="gantt-diagram-options" className="gantt-options" hidden={!diagramOptionsOpen}>
          <div className="gantt-preview-tools-forecast" role="group" aria-label="Progress forecast controls">
            <span className="gantt-control-label">Forecast</span>
            {onProgressForecastChange && (
              <button
                type="button"
                aria-pressed={Boolean(progressForecast?.enabled)}
                onClick={() =>
                  onProgressForecastChange({
                    enabled: !progressForecast?.enabled,
                    remainingDays: progressForecast?.remainingDays ?? {},
                    ...(progressForecast?.asOf ? { asOf: progressForecast.asOf } : {}),
                    timeZone: progressForecast?.timeZone ?? browserForecastTimeZone(),
                  })
                }
              >
                Progress forecast: {progressForecast?.enabled ? "On" : "Off"}
              </button>
            )}
            {progressForecastResult &&
              !progressForecastResult.unavailable &&
              hasDelayedForecastTask(progressForecastResult) &&
              onApplyForecast && (
                <button
                  type="button"
                  className="gantt-apply-forecast-trigger"
                  onClick={() =>
                    setApplyReview(
                      prepareForecastApply(source, forecastAsOf, progressForecast!.remainingDays, planTimeZone),
                    )
                  }
                >
                  Apply to plan…
                </button>
              )}
            {progressForecast?.enabled && (
              <label className="gantt-forecast-date-label">
                As of{" "}
                <input
                  aria-label="Forecast as of date"
                  type="date"
                  value={forecastAsOf}
                  onChange={(event) => {
                    if (event.target.value)
                      onProgressForecastChange?.({
                        enabled: true,
                        remainingDays: progressForecast.remainingDays,
                        asOf: event.target.value,
                        ...(progressForecast.timeZone ? { timeZone: progressForecast.timeZone } : {}),
                      });
                  }}
                />
              </label>
            )}
          </div>

          <div className="gantt-control-group" role="group" aria-label="Overlays">
            <span className="gantt-control-label">Overlays</span>
            <button
              type="button"
              aria-pressed={showCriticalPath}
              onClick={() => setShowCriticalPath((value) => !value)}
            >
              Critical path
            </button>
          </div>
          <div className="gantt-context-controls">
            <div className="gantt-control-group" role="group" aria-label="Schedule controls">
              {onOpenCalendar && (
                <button
                  data-inspector-trigger
                  onClick={onOpenCalendar}
                  title="Change the time axis in Calendar & schedule; edits apply to the diagram source"
                >
                  Time axis…
                </button>
              )}
              {onOpenGanttPreferences && (
                <button
                  onClick={onOpenGanttPreferences}
                  title="Change the default for task moves and rescheduling in Gantt preferences"
                >
                  Move policy:{" "}
                  {scheduleMode === "ask"
                    ? "Always ask"
                    : scheduleMode === "single"
                      ? "Only task"
                      : "Include dependents"}
                </button>
              )}
            </div>
            {onResourceFilterChange && (
              <div className="gantt-control-group" role="group" aria-label="Resource filter">
                <label className="resource-filter">
                  Filter by resource{" "}
                  <select value={resourceFilter} onChange={(event) => onResourceFilterChange(event.target.value)}>
                    <option value="">All</option>
                    {resourceNames.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                {resourceFilter && (
                  <>
                    <strong>Showing: {resourceFilter}</strong>
                    <button onClick={() => onResourceFilterChange("")}>Clear filter</button>
                  </>
                )}
              </div>
            )}
          </div>
          {onProjectSettingsChange && (
            <GanttDisplayOptions
              settings={parseProjectSettings(source)}
              onApply={onProjectSettingsChange}
              focusRequest={optionFocusRequest}
            />
          )}
          <GanttSettingsLinks
            onOpenGanttPreferences={onOpenGanttPreferences}
            onOpenDocumentSettings={onOpenDocumentSettings}
          />
        </div>
      </PreviewToolbar>
      {jiraLinked.details.size > 0 && (
        <div className="jira-linked-bar" role="group" aria-label="Linked Jira issues">
          <span>
            Jira · {jiraLinked.details.size} linked · {formatSyncedAgo(jiraLinked.syncedAt)}
          </span>
          <button type="button" onClick={jiraLinked.refresh} disabled={jiraLinked.refreshing}>
            {jiraLinked.refreshing ? "Refreshing…" : "Refresh"}
          </button>
          {[...jiraLinked.details.values()].some(
            (detail) => detail.unavailable === "not-connected" || detail.unavailable === "site-not-connected",
          ) && (
            <button type="button" onClick={jiraLinked.openConnect}>
              Connect Jira…
            </button>
          )}
          <label>
            <input
              type="checkbox"
              checked={showJiraKeys}
              onChange={(event) => {
                setShowJiraKeys(event.target.checked);
                storageSet(JIRA_SHOW_KEYS_KEY, event.target.checked ? "1" : "0");
              }}
            />
            Show issue keys
          </label>
        </div>
      )}
      <div
        className={`preview-viewport${renderStatus !== "idle" && decoratedSvg ? " stale-preview" : ""}`}
        ref={viewportRef}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
        onScroll={(event) => {
          const element = event.currentTarget;
          setScrollPercent(
            element.scrollWidth <= element.clientWidth
              ? 0
              : (element.scrollLeft / (element.scrollWidth - element.clientWidth)) * 100,
          );
          updateVisibleDates();
        }}
      >
        {decoratedSvg ? (
          <div
            className="diagram"
            data-selected-task={selectedTaskId}
            style={{ transform: `scale(${zoom})` }}
            onClick={(event) => {
              const target = event.target as Element;
              const taskId = target.closest("[data-task-id]")?.getAttribute("data-task-id");
              if (taskId && progressForecastResult) setForecastSelectedTaskId(taskId);
              selectFromEvent(event);
            }}
            onPointerDown={startDrag}
            onPointerUp={() => {
              if (toggledOnPointerDownRef.current) {
                toggledOnPointerDownRef.current = false;
                suppressGestureClick();
              }
              const id = pointerTaskIdRef.current;
              pointerTaskIdRef.current = undefined;
              if (id) {
                if (progressForecastResult) setForecastSelectedTaskId(id);
                onDependencySelect(undefined);
                onTaskSelect(id);
              }
            }}
            onPointerOver={(event) => {
              if (draggingRef.current) return;
              const baseline = (event.target as Element).closest<SVGRectElement>(".baseline-bar");
              const preview = previewRef.current?.getBoundingClientRect();
              if (baseline && preview) {
                const id = baseline.getAttribute("data-baseline-task-id") ?? "";
                const rect = baseline.getBoundingClientRect();
                setHoveredTask(undefined);
                setHoveredBaseline({
                  label:
                    tasks.find((item) => item.id === id)?.label ??
                    baselineTasks.find((item) => item.id === id)?.label ??
                    id,
                  dates: baseline.getAttribute("data-baseline-dates") ?? "",
                  x: Math.min(preview.width - 250, Math.max(8, rect.right - preview.left + 8)),
                  y: Math.max(8, rect.top - preview.top),
                });
                return;
              }
              showTaskDetails(taskGroupFor(event.target as Element));
            }}
            onFocus={(event) => {
              if (draggingRef.current) return;
              showTaskDetails(taskGroupFor(event.target as Element));
            }}
            onBlur={(event) => {
              const from = (event.target as Element).closest("[data-task-id]");
              const to = (event.relatedTarget as Element | null)?.closest?.("[data-task-id], .task-hover-card");
              if (from && from !== to) scheduleTaskHoverClose();
            }}
            onPointerOut={(event) => {
              if (draggingRef.current) return;
              const baselineFrom = (event.target as Element).closest(".baseline-bar");
              const baselineTo = (event.relatedTarget as Element | null)?.closest?.(".baseline-bar");
              if (baselineFrom && baselineFrom !== baselineTo) setHoveredBaseline(undefined);
              const from = taskGroupFor(event.target as Element);
              const related = event.relatedTarget as Element | null;
              const to = related ? taskGroupFor(related) : null;
              if (from && from !== to) scheduleTaskHoverClose();
            }}
            onKeyDown={(event) => {
              const date = (event.target as Element)
                .closest("[data-timeline-date]")
                ?.getAttribute("data-timeline-date");
              if (date && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                onDateHighlightRequest(date);
                return;
              }
              if (event.key === "Enter" || event.key === " ") {
                // Selection can focus a source range in CodeMirror. Do not let the
                // key's default action edit that newly focused range or scroll it.
                event.preventDefault();
                selectFromEvent(event);
                return;
              }
              const currentId = (event.target as Element).closest("[data-task-id]")?.getAttribute("data-task-id");
              const currentIndex = tasks.findIndex((item) => item.id === currentId);
              if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && currentId) {
                event.preventDefault();
                const days = event.key === "ArrowRight" ? 1 : -1;
                if (event.shiftKey) onTaskResize(currentId, days, days);
                else onTaskMove(currentId, days);
                return;
              }
              if (
                event.ctrlKey &&
                (event.key === "ArrowUp" || event.key === "ArrowDown") &&
                currentId &&
                currentIndex >= 0
              ) {
                event.preventDefault();
                if (event.key === "ArrowUp" && currentIndex > 0) onTaskReorder(currentId, tasks[currentIndex - 1]!.id);
                else if (event.key === "ArrowDown" && currentIndex < tasks.length - 1)
                  onTaskReorder(currentId, tasks[currentIndex + 2]?.id);
                else onInteractionMessage("The task is already at the edge of the diagram");
                return;
              }
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              const index = currentIndex;
              if (index < 0) return;
              const next = tasks[Math.min(tasks.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
              if (next) {
                event.preventDefault();
                event.currentTarget.querySelector<SVGGElement>(`[data-task-id="${CSS.escape(next.id)}"]`)?.focus();
              }
            }}
          >
            <MemoizedSvgMarkup
              svg={decoratedSvg}
              linkedTaskIds={projectLinkedTaskIds}
              selectedTaskIds={markedTaskIds}
              selectedDependencyIndex={selectedDependencyIndex}
            />
          </div>
        ) : (
          <div className="diagram" style={{ transform: `scale(${zoom})` }}>
            <span>Rendering preview…</span>
          </div>
        )}
      </div>
      {progressForecastResult && (
        <GanttForecastView
          tasks={tasks}
          forecast={progressForecastResult}
          plannedDates={resolvedDates}
          calendar={calendar}
          resourceCapacities={resourceCapacities}
          asOf={forecastAsOf}
          timeZone={forecastTimeZone}
          projectStart={projectStart}
          selectedTaskId={forecastSelectedTaskId}
          onTaskSelect={setForecastSelectedTaskId}
          onEditTask={onTaskSelect}
          onRemainingChange={(id, days) => {
            const remainingDays = { ...(progressForecast?.remainingDays ?? {}) };
            if (days === undefined) delete remainingDays[id];
            else remainingDays[id] = days;
            onProgressForecastChange?.({
              enabled: true,
              remainingDays,
              ...(progressForecast?.asOf ? { asOf: progressForecast.asOf } : {}),
              ...(progressForecast?.timeZone ? { timeZone: progressForecast.timeZone } : {}),
            });
          }}
          display="details"
        />
      )}
      {!progressForecast?.enabled && baselineSource && (
        <details className="schedule-analysis-report">
          <summary>
            Baseline · {changedVariance.length} changed task{changedVariance.length === 1 ? "" : "s"} ·{" "}
            {dependencyChanges.length} dependency change{dependencyChanges.length === 1 ? "" : "s"}
          </summary>
          <div className="schedule-analysis-report-body">
            <div className="schedule-analysis-actions">
              <button type="button" onClick={onChangeBaseline}>
                Change baseline…
              </button>
              <button type="button" onClick={onClearBaseline}>
                Clear baseline
              </button>
            </div>
            <section aria-label="Baseline project finish comparison">
              <h4>Project finish</h4>
              <p>
                Baseline: {baselineFinish ?? "Unavailable"} · Current: {currentFinish ?? "Unavailable"} ·{" "}
                {finishDateShift(currentFinish, baselineFinish)}
              </p>
            </section>
            <h4>Task changes</h4>
            {changedVariance.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Baseline</th>
                    <th>Current</th>
                    <th>Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {changedVariance.map((change) => {
                    const task =
                      tasks.find((item) => item.id === change.taskId) ??
                      baselineTasks.find((item) => item.id === change.taskId);
                    const before = baselineComparisonDates.get(change.taskId);
                    const now = comparisonDates.get(change.taskId);
                    const formatShift = (days: number) => (days === 0 ? "—" : `${days > 0 ? "+" : ""}${days}d`);
                    const status =
                      change.kind === "added"
                        ? "Added after baseline"
                        : change.kind === "removed"
                          ? "Removed after baseline"
                          : `Start ${formatShift(change.startDays)}, end ${formatShift(change.endDays)}`;
                    const baselineVisible = !before?.start || visibleTimelineDates.has(before.start);
                    return (
                      <tr key={change.taskId}>
                        <th>
                          {tasks.some((item) => item.id === change.taskId) ? (
                            <button type="button" onClick={() => onTaskSelect(change.taskId)}>
                              {task?.label ?? change.taskId}
                            </button>
                          ) : (
                            (task?.label ?? change.taskId)
                          )}
                        </th>
                        <td>
                          {before
                            ? before.start && before.end && !before.issue
                              ? `${before.start} – ${before.end}`
                              : "Unavailable"
                            : "—"}
                        </td>
                        <td>
                          {now
                            ? now.start && now.end && !now.issue
                              ? `${now.start} – ${now.end}`
                              : "Unavailable"
                            : "—"}
                        </td>
                        <td>
                          {status}
                          {change.kind !== "added" && change.kind !== "removed" && !baselineVisible
                            ? " · outside visible timeline"
                            : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p>
                {currentFinish && baselineFinish
                  ? "No task date changes."
                  : "Some task dates are unavailable; a complete date comparison cannot be made."}
              </p>
            )}
            <BaselineDependencyReport
              changes={dependencyChanges}
              tasks={tasks}
              baselineTasks={baselineTasks}
              onTaskSelect={onTaskSelect}
              onDependencySelect={onDependencySelect}
            />
          </div>
        </details>
      )}
      {!progressForecast?.enabled && showCriticalPath && (
        <details className="critical-path-report" open>
          <summary>
            {criticalPath.blockers.length || !criticalPath.orderedTaskIds.length
              ? "Critical path unavailable"
              : `Critical path · ${criticalPath.projectDuration} days`}
          </summary>
          <div className="schedule-analysis-report-body">
            <p>
              Total slack is the available delay without moving the planned project finish. Free slack is the delay
              available without moving dependent tasks’ planned dates. Dependency offsets are required gaps, measured in
              calendar days; they are already included in the schedule. Latest start and finish show the allowable dates
              without moving the planned project finish.
            </p>
            {criticalPath.blockers.length ? (
              <>
                <p>Resolve these schedule issues to calculate the critical path.</p>
                <ul>
                  {criticalPath.blockers.map(({ taskId, reason }) => (
                    <li key={taskId}>
                      <button onClick={() => onTaskSelect(taskId)}>
                        {tasks.find((task) => task.id === taskId)?.label ?? taskId}: {reason}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : criticalPath.orderedTaskIds.length ? (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={criticalTasksOnly}
                    onChange={(event) => {
                      setCriticalTasksOnly(event.target.checked);
                      if (event.target.checked) setNearCriticalOnly(false);
                    }}
                  />
                  Critical tasks only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={nearCriticalOnly}
                    onChange={(event) => {
                      setNearCriticalOnly(event.target.checked);
                      if (event.target.checked) setCriticalTasksOnly(false);
                    }}
                  />
                  Critical and near-critical tasks
                </label>
                {nearCriticalOnly && (
                  <label>
                    Total slack limit (days){" "}
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step={1}
                      value={slackLimit}
                      onChange={(event) => {
                        const value = event.target.valueAsNumber;
                        if (Number.isFinite(value)) setSlackLimit(Math.max(0, Math.min(10000, Math.floor(value))));
                      }}
                    />
                    <span> Working days for tasks; calendar days for milestones.</span>
                  </label>
                )}
                <table>
                  <thead>
                    <tr>
                      {[
                        ["source", "#"],
                        ["task", "Task"],
                        ["start", "Start"],
                        ["finish", "Finish"],
                        ["duration", "Duration"],
                        ["total", "Total slack"],
                        ["free", "Free slack"],
                        ["latestStart", "Latest start"],
                        ["latestFinish", "Latest finish"],
                        ["status", "Status and critical chain"],
                      ].map(([key, label]) => (
                        <th
                          key={key}
                          aria-sort={
                            scheduleSort === `${key}-asc`
                              ? "ascending"
                              : scheduleSort === `${key}-desc`
                                ? "descending"
                                : "none"
                          }
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setScheduleSort(
                                key === "source"
                                  ? "source"
                                  : scheduleSort === `${key}-asc`
                                    ? `${key}-desc`
                                    : `${key}-asc`,
                              )
                            }
                          >
                            {label}
                            {scheduleSort === `${key}-asc` ? " ↑" : scheduleSort === `${key}-desc` ? " ↓" : ""}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tasks
                      .filter((task) => visibleScheduleIds.has(task.id))
                      .sort((a, b) => {
                        if (scheduleSort === "source") return 0;
                        const value = (task: GanttTask): string | number => {
                          const key = scheduleSort.split("-")[0];
                          if (key === "task") return task.label;
                          if (key === "start") return resolvedDates.get(task.id)?.start ?? "";
                          if (key === "finish") return resolvedDates.get(task.id)?.end ?? "";
                          if (key === "latestStart") return criticalPath.latestDatesByTask.get(task.id)?.start ?? "";
                          if (key === "latestFinish") return criticalPath.latestDatesByTask.get(task.id)?.end ?? "";
                          if (key === "duration") return criticalPath.durationByTask.get(task.id) ?? 0;
                          if (key === "total") return criticalPath.slackByTask.get(task.id) ?? 0;
                          if (key === "free") return criticalPath.freeSlackByTask.get(task.id) ?? 0;
                          return criticalPath.taskIds.has(task.id) ? 0 : 1;
                        };
                        const first = value(a);
                        const second = value(b);
                        const difference =
                          typeof first === "number" && typeof second === "number"
                            ? first - second
                            : String(first).localeCompare(String(second));
                        return scheduleSort.endsWith("desc") ? -difference : difference;
                      })
                      .map((task, index) => {
                        const id = task.id;
                        const dates = resolvedDates.get(id);
                        const latest = criticalPath.latestDatesByTask.get(id);
                        const critical = criticalPath.taskIds.has(id);
                        const milestone = Boolean(task?.milestone && !task.duration);
                        return (
                          <tr key={id} data-critical={critical}>
                            <td>{index + 1}</td>
                            <th>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onTaskSelect(id);
                                  revealTask(id);
                                }}
                              >
                                {task.label}
                              </button>
                            </th>
                            <td>{dates?.start ?? "—"}</td>
                            <td>{dates?.end ?? "—"}</td>
                            <td>
                              {milestone
                                ? "Milestone (0 days)"
                                : `${criticalPath.durationByTask.get(id) ?? 0} working days`}
                            </td>
                            <td>
                              {Math.round(criticalPath.slackByTask.get(id) ?? 0)}{" "}
                              {milestone ? "calendar days" : "working days"}
                            </td>
                            <td>
                              {Math.round(criticalPath.freeSlackByTask.get(id) ?? 0)}{" "}
                              {milestone ? "calendar days" : "working days"}
                            </td>
                            <td>{latest?.start ?? "—"}</td>
                            <td>{latest?.end ?? "—"}</td>
                            <td>
                              {critical ? <strong>Critical</strong> : "Available slack"}
                              <details>
                                <summary>Slack limits</summary>
                                <p>Total slack: {criticalPath.slackLimitsByTask.get(id)?.total}</p>
                                <p>Free slack: {criticalPath.slackLimitsByTask.get(id)?.free}</p>
                              </details>
                              {critical &&
                                (criticalPath.chainsByTask.get(id) ?? [[id]]).map((chain, chainIndex) => (
                                  <div key={chainIndex}>
                                    {chain.length === 1
                                      ? "No usable slack before project finish: "
                                      : "Critical dependency chain: "}
                                    {chain.map((taskId, step) => {
                                      const linked = tasks.find((item) => item.id === taskId);
                                      return (
                                        <span key={taskId}>
                                          {step > 0 && " → "}
                                          <button onClick={() => onTaskSelect(taskId)}>
                                            {linked?.label ?? taskId}
                                            {linked?.milestone && !linked.duration ? " (milestone)" : ""}
                                          </button>
                                        </span>
                                      );
                                    })}
                                  </div>
                                ))}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </>
            ) : (
              <p>No scheduled tasks are available for critical-path analysis.</p>
            )}
          </div>
        </details>
      )}
      <aside className="calendar-legend" aria-label="Calendar legend">
        <span>
          <i className="closed-day-swatch" aria-hidden="true" /> Closed workday
        </span>
        <span>
          <i className="highlighted-date-swatch" aria-hidden="true" /> Highlighted date
        </span>
      </aside>
      <PreviewRenderNotice
        status={renderStatus}
        error={renderError}
        hasPreview={Boolean(svg)}
        onRetry={onRenderRetry}
      />
      {showResourceOverAllocationWarnings && resourceOverAllocations.length > 0 && (
        <aside className="resource-overallocation-alert" role="alert" aria-label="Resource over-allocation">
          <div>
            <strong>Resource over-allocation</strong>
            <span>
              {resourceOverAllocations.map((resource) => (
                <span key={resource.name}>
                  {resource.name}: {resource.peak}% assigned / {resource.capacity}% capacity across {resource.days} day
                  {resource.days === 1 ? "" : "s"} ({resource.tasks.map((task) => task.label).join(", ")})
                </span>
              ))}
            </span>
          </div>
          <button type="button" onClick={onOpenResourceWorkload}>
            Review workload
          </button>
        </aside>
      )}
      {import.meta.env.DEV && (
        <output className="performance-badge" aria-label="Development performance metrics">
          Parse {parseDurationMs.toFixed(1)} ms · Overlay {overlayResult.durationMs.toFixed(1)} ms · {tasks.length}{" "}
          tasks · {openDocumentCount} tab{openDocumentCount === 1 ? "" : "s"} · {(openSourceBytes / 1024).toFixed(0)} KB
          source
        </output>
      )}
      <div className="timeline-minimap">
        <span>Timeline</span>
        <input
          data-view-control
          aria-label="Timeline position"
          title="Scroll horizontally without editing source. Use arrow keys, Home or End."
          type="range"
          min="0"
          max="100"
          value={scrollPercent}
          {...(visibleDates
            ? {
                "aria-valuetext": `Showing ${formatTimelineDate(visibleDates.from)} to ${formatTimelineDate(visibleDates.to)}`,
              }
            : {})}
          onKeyDown={(event) => {
            if (event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            const viewport = viewportRef.current;
            if (viewport) viewport.scrollLeft = event.key === "Home" ? 0 : viewport.scrollWidth - viewport.clientWidth;
          }}
          onChange={(event) => {
            const viewport = viewportRef.current;
            if (viewport)
              viewport.scrollLeft =
                (Number(event.target.value) / 100) * Math.max(0, viewport.scrollWidth - viewport.clientWidth);
          }}
        />
        {visibleDates && (
          <span className="timeline-visible-range" aria-hidden="true">
            {formatTimelineDate(visibleDates.from)} – {formatTimelineDate(visibleDates.to)}
          </span>
        )}
      </div>
      {connection && (
        <svg className="connection-overlay" aria-hidden="true">
          <line x1={connection.x1} y1={connection.y1} x2={connection.x2} y2={connection.y2} />
        </svg>
      )}
      {hoveredTask && hoverDetails && (
        <aside
          ref={hoverCardRef}
          className="task-hover-card"
          style={{ left: hoveredTask.x, top: hoveredTask.y }}
          onPointerEnter={cancelTaskHoverClose}
          onPointerLeave={scheduleTaskHoverClose}
          onFocus={cancelTaskHoverClose}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) scheduleTaskHoverClose();
          }}
          aria-label={`Task details for ${hoverDetails.label}`}
        >
          <strong>{hoverDetails.label}</strong>
          <dl>
            <div>
              <dt>Dates</dt>
              <dd>{hoverDetails.dates}</dd>
            </div>
            <div>
              <dt>Duration</dt>
              <dd>{hoverDetails.duration}</dd>
            </div>
            {hoverDetails.slack && (
              <>
                <div>
                  <dt>Total slack</dt>
                  <dd>{hoverDetails.slack.total}</dd>
                </div>
                <div>
                  <dt>Free slack</dt>
                  <dd>{hoverDetails.slack.free}</dd>
                </div>
              </>
            )}
            <div>
              <dt>Complete</dt>
              <dd>{hoverDetails.completion}</dd>
            </div>
            <div>
              <dt>People</dt>
              <dd>{hoverDetails.resources}</dd>
            </div>
          </dl>
          {hoverDetails.predecessors.length > 0 && (
            <div className="hover-links">
              <span>From</span>
              {hoverDetails.predecessors.map((item) => (
                <button key={item.id} onClick={() => onTaskSelect(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {hoverDetails.successors.length > 0 && (
            <div className="hover-links">
              <span>To</span>
              {hoverDetails.successors.map((item) => (
                <button key={item.id} onClick={() => onTaskSelect(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {(projectDiagramLinks.get(hoveredTask.id)?.length ?? 0) > 0 && (
            <div className="hover-project-links">
              <span>Document</span>
              <div>
                {projectDiagramLinks.get(hoveredTask.id)?.map((link) => (
                  <button
                    key={`${link.documentId}:${link.label}`}
                    onClick={() => onOpenProjectDiagram?.(link.documentId)}
                  >
                    <strong>{link.relationship}</strong> {link.path}: {link.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {hoveredJira && (
            <div className="hover-jira">
              <span>Jira · {hoveredJira.issueKey}</span>
              <dl>
                {hoveredJira.summary && (
                  <div>
                    <dt>Issue</dt>
                    <dd>{hoveredJira.summary}</dd>
                  </div>
                )}
                <div>
                  <dt>Status</dt>
                  <dd>
                    {hoveredJira.statusName ??
                      (hoveredJira.unavailable ? JIRA_UNAVAILABLE_MESSAGE[hoveredJira.unavailable] : "Unavailable")}
                    {hoveredJira.assignee ? ` · ${hoveredJira.assignee}` : ""}
                    {hoveredJira.blocked ? " · Blocked" : ""}
                  </dd>
                </div>
                {(hoveredJira.issueType || hoveredJira.priority) && (
                  <div>
                    <dt>Type</dt>
                    <dd>{[hoveredJira.issueType, hoveredJira.priority].filter(Boolean).join(" · ")}</dd>
                  </div>
                )}
                {[
                  { label: "Start", jira: hoveredJira.startDate, diagram: hoverDates?.start },
                  { label: "Due", jira: hoveredJira.dueDate, diagram: hoverDates?.end },
                ].map(({ label, jira, diagram }) => {
                  if (!jira) return null;
                  const drift = jiraDateDrift(jira, diagram);
                  return (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        {jira}
                        {drift ? (
                          <em className="jira-drift">
                            {" "}
                            ⚠ diagram {Math.abs(drift)} day{Math.abs(drift) === 1 ? "" : "s"}{" "}
                            {drift > 0 ? "earlier" : "later"}
                          </em>
                        ) : null}
                      </dd>
                    </div>
                  );
                })}
                {hoveredJira.progressPercent !== undefined && (
                  <div>
                    <dt>Progress</dt>
                    <dd>
                      <progress max={100} value={hoveredJira.progressPercent} aria-label="Jira progress" />{" "}
                      {hoveredJira.progressPercent}%
                    </dd>
                  </div>
                )}
                {hoveredJira.updated && (
                  <div>
                    <dt>Updated</dt>
                    <dd>{formatAgo(hoveredJira.updated)}</dd>
                  </div>
                )}
              </dl>
              <div className="hover-links">
                <button type="button" onClick={() => window.open(hoveredJira.url, "_blank", "noopener,noreferrer")}>
                  Open in Jira
                </button>
                {(hoveredJira.unavailable === "not-connected" || hoveredJira.unavailable === "site-not-connected") && (
                  <button type="button" onClick={jiraLinked.openConnect}>
                    Connect Jira…
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>
      )}
      {hoveredBaseline && (
        <aside
          className="baseline-hover-card"
          style={{ left: hoveredBaseline.x, top: hoveredBaseline.y }}
          role="tooltip"
        >
          <strong>{hoveredBaseline.label} baseline</strong>
          <span>{hoveredBaseline.dates}</span>
        </aside>
      )}
      <output ref={feedbackRef} className="interaction-feedback" hidden aria-live="off" />
      {applyReview && (
        <GanttApplyForecastDialog
          review={applyReview}
          stale={applyReviewStale}
          onClose={() => setApplyReview(undefined)}
          onRecalculate={() =>
            setApplyReview(
              prepareForecastApply(source, forecastAsOf, progressForecast?.remainingDays ?? {}, planTimeZone),
            )
          }
          onApply={() => {
            if (onApplyForecast?.(applyReview)) setApplyReview(undefined);
          }}
        />
      )}
    </section>
  );
}

const MemoizedSvgMarkup = memo(function SvgMarkup({
  svg,
  linkedTaskIds,
  selectedTaskIds,
  selectedDependencyIndex,
}: {
  svg: SvgInput;
  linkedTaskIds: ReadonlySet<string>;
  selectedTaskIds: ReadonlySet<string>;
  selectedDependencyIndex: number | undefined;
}) {
  const host = useRef<HTMLDivElement>(null);
  const sanitizedSvg = useMemo(
    () =>
      measurePreviewPhase("sanitize-decorated", () =>
        sanitizeSvgFragment(typeof svg === "string" ? svg : svg.documentElement),
      ),
    [svg],
  );
  const installed = useRef<DocumentFragment | undefined>(undefined);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root || installed.current === sanitizedSvg) return;
    // Keep the final sanitizer boundary, but consume its safe DOM directly rather
    // than serializing and parsing it again. The guard also preserves StrictMode's
    // effect replay after the fragment has been consumed.
    measurePreviewPhase("install", () => root.replaceChildren(sanitizedSvg));
    preserveDiagramLinkHitAreas(root, ".interaction-hit");
    installed.current = sanitizedSvg;
  }, [sanitizedSvg]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    root.querySelectorAll(".diagram-link-icon").forEach((icon) => icon.remove());
    for (const taskId of linkedTaskIds) {
      const label = root.querySelector<SVGTextElement>(
        `text[data-visual-task-id="${CSS.escape(taskId)}"], [data-task-id="${CSS.escape(taskId)}"] text.label`,
      );
      if (label) appendDiagramLinkIcon(label);
    }
  }, [sanitizedSvg, linkedTaskIds]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    // Toggle selection markers on the live elements. Forecast marks carry their own
    // data-selected state from the overlay and are deliberately left alone here.
    root
      .querySelectorAll("[data-task-id][data-selected], [data-dependency-index][data-selected]")
      .forEach((element) => element.removeAttribute("data-selected"));
    for (const taskId of selectedTaskIds)
      root.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`)?.setAttribute("data-selected", "true");
    if (selectedDependencyIndex !== undefined)
      root
        .querySelector(`[data-dependency-index="${CSS.escape(String(selectedDependencyIndex))}"]`)
        ?.setAttribute("data-selected", "true");
  }, [sanitizedSvg, selectedTaskIds, selectedDependencyIndex]);
  return <div ref={host} className="diagram-svg-host" />;
});

export function taskHoverDetails(
  task: GanttTask | undefined,
  dependencies: readonly GanttDependency[],
  tasks: readonly GanttTask[],
  resolved?: ResolvedTaskDates,
  analysis?: CriticalPathAnalysis,
) {
  if (!task) return undefined;
  const slackUnit = task.milestone && !task.duration ? "calendar days" : "working days";
  const formatSlack = (value: number | undefined) => (value === undefined ? "Unavailable" : `${value} ${slackUnit}`);
  const durationDays = taskElapsedDays(task);
  const end =
    resolved?.end ??
    task.end?.value ??
    (task.start?.resolved && durationDays ? addIsoDays(task.start.value, durationDays - 1) : undefined);
  const start =
    resolved?.start ??
    task.start?.value ??
    (dependencies.some((item) => item.successorTaskId === task.id) ? "Relative" : "Automatic");
  const linked = (ids: string[]) =>
    ids
      .map((id) => tasks.find((item) => item.id === id))
      .filter((item): item is GanttTask => Boolean(item))
      .map((item) => ({ id: item.id, label: item.label }));
  return {
    label: task.label,
    slack: analysis
      ? {
          total: formatSlack(analysis.slackByTask.get(task.id)),
          free: formatSlack(analysis.freeSlackByTask.get(task.id)),
        }
      : undefined,
    dates:
      resolved && (resolved.issue || !resolved.start || !resolved.end)
        ? `Schedule unresolved: ${resolved.issue ?? "Task dates cannot be resolved"}`
        : `${start} → ${end ?? "Automatic"}`,
    duration: task.duration
      ? `${task.duration.value} ${task.duration.unit}${task.duration.value === 1 ? "" : "s"}`
      : "Automatic",
    completion: task.completion ? `${task.completion.value}%` : "Not set",
    resources: (task.resources ?? []).map((item) => `${item.value} ${item.allocation ?? 100}%`).join(", ") || "None",
    predecessors: linked(
      dependencies.filter((item) => item.successorTaskId === task.id).map((item) => item.predecessorTaskId),
    ),
    successors: linked(
      dependencies.filter((item) => item.predecessorTaskId === task.id).map((item) => item.successorTaskId),
    ),
  };
}

function taskIdAtY(svg: SVGSVGElement | null, clientY: number, excludeId: string): string | undefined {
  if (!svg) return undefined;
  let nearest: { id: string; distance: number } | undefined;
  for (const group of svg.querySelectorAll<SVGGElement>("[data-task-id]")) {
    const id = group.getAttribute("data-task-id");
    if (!id || id === excludeId) continue;
    const rect = group.querySelector<SVGGraphicsElement>(".bar")?.getBoundingClientRect();
    if (!rect) continue;
    const distance = Math.abs(clientY - (rect.top + rect.height / 2));
    if (!nearest || distance < nearest.distance) nearest = { id, distance };
  }
  return nearest?.id;
}

function dividerDropAtY(
  svg: SVGSVGElement | null,
  clientY: number,
): { beforeTaskId?: string; afterTaskId?: string; screenY: number } | undefined {
  if (!svg) return undefined;
  const seen = new Set<string>();
  const rows = [...svg.querySelectorAll<SVGGElement>("[data-task-id]")].flatMap((group) => {
    const rect = group.querySelector<SVGGraphicsElement>(".bar")?.getBoundingClientRect();
    const id = group.getAttribute("data-task-id");
    if (!rect || !id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, top: rect.top, bottom: rect.bottom }];
  });
  rows.sort((a, b) => a.top - b.top);
  if (!rows.length) return undefined;
  const slots: Array<{ beforeTaskId?: string; afterTaskId?: string; screenY: number }> = rows.map((row, index) => ({
    beforeTaskId: row.id,
    ...(index ? { afterTaskId: rows[index - 1]!.id } : {}),
    screenY: index ? (rows[index - 1]!.bottom + row.top) / 2 : row.top - 10,
  }));
  slots.push({ afterTaskId: rows.at(-1)!.id, screenY: rows.at(-1)!.bottom + 10 });
  return slots.sort((a, b) => Math.abs(clientY - a.screenY) - Math.abs(clientY - b.screenY))[0];
}

function showDividerDropIndicator(svg: SVGSVGElement | null, screenY: number | undefined): void {
  if (!svg) return;
  svg.querySelector(".divider-drop-indicator")?.remove();
  if (screenY === undefined) return;
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  const point = svg.createSVGPoint();
  point.x = 0;
  point.y = screenY;
  const localY = point.matrixTransform(matrix.inverse()).y;
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("class", "divider-drop-indicator");
  line.setAttribute("x1", String(svg.viewBox.baseVal.x));
  line.setAttribute("x2", String(svg.viewBox.baseVal.x + svg.viewBox.baseVal.width));
  line.setAttribute("y1", String(localY));
  line.setAttribute("y2", String(localY));
  svg.append(line);
}

function highlightReorderTarget(svg: SVGSVGElement | null, taskId: string | undefined): void {
  if (!svg) return;
  for (const group of svg.querySelectorAll<SVGGElement>("[data-task-id]"))
    group.classList.toggle("reorder-target", group.getAttribute("data-task-id") === taskId);
}

function visualTaskElements(svg: SVGSVGElement | null, taskId: string): SVGGraphicsElement[] {
  if (!svg) return [];
  return [...svg.querySelectorAll<SVGGraphicsElement>("[data-visual-task-id]")].filter(
    (element) => element.getAttribute("data-visual-task-id") === taskId,
  );
}

function createTaskGhost(task: SVGGElement, source: SVGRectElement | null | undefined): SVGRectElement | undefined {
  const svg = task.ownerSVGElement;
  if (!svg || !source) return undefined;
  const ghost = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  for (const attribute of ["x", "y", "width", "height", "rx"]) {
    const value = source.getAttribute(attribute);
    if (value !== null) ghost.setAttribute(attribute, value);
  }
  ghost.setAttribute("class", "task-drag-ghost");
  svg.append(ghost);
  return ghost;
}

function taskIdAtPoint(svg: SVGSVGElement | null, clientX: number, clientY: number): string | undefined {
  for (const element of document.elementsFromPoint(clientX, clientY)) {
    const interactive = element.closest("[data-task-id]")?.getAttribute("data-task-id");
    if (interactive) return interactive;
    const visual = element.closest("[data-visual-task-id]")?.getAttribute("data-visual-task-id");
    if (visual) return visual;
  }
  if (!svg) return undefined;
  for (const group of svg.querySelectorAll<SVGGElement>("[data-task-id]")) {
    const targets = group.querySelectorAll<SVGGraphicsElement>(".bar, .label-hit");
    for (const target of targets) {
      const rect = target.getBoundingClientRect();
      if (
        clientX >= rect.left - 4 &&
        clientX <= rect.right + 4 &&
        clientY >= rect.top - 6 &&
        clientY <= rect.bottom + 6
      )
        return group.getAttribute("data-task-id") ?? undefined;
    }
  }
  return undefined;
}

function dependencyAnchorAtPoint(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number,
  excludedTaskId: string,
): { taskId: string; anchor: "start" | "end" } | undefined {
  if (!svg) return undefined;
  for (const handle of svg.querySelectorAll<SVGGraphicsElement>("[data-dependency-target-handle]")) {
    const group = handle.closest<SVGGElement>("[data-task-id]");
    const taskId = group?.getAttribute("data-task-id");
    if (!taskId || taskId === excludedTaskId) continue;
    const rect = handle.getBoundingClientRect();
    if (clientX < rect.left - 5 || clientX > rect.right + 5 || clientY < rect.top - 5 || clientY > rect.bottom + 5)
      continue;
    return {
      taskId,
      anchor: handle.getAttribute("data-dependency-target-handle") === "end" ? "end" : "start",
    };
  }
  return undefined;
}

function highlightConnectionTarget(
  svg: SVGSVGElement | null,
  taskId: string | undefined,
  anchor?: "start" | "end",
): void {
  if (!svg) return;
  for (const group of svg.querySelectorAll<SVGGElement>("[data-task-id]")) {
    group.classList.toggle("connection-target", group.getAttribute("data-task-id") === taskId);
    for (const handle of group.querySelectorAll("[data-dependency-target-handle]"))
      handle.classList.toggle(
        "connection-target",
        group.getAttribute("data-task-id") === taskId &&
          handle.getAttribute("data-dependency-target-handle") === anchor,
      );
  }
}

function previewDependencyPaths(svg: SVGSVGElement | null, taskId: string, offsetX: number, widthDelta: number): void {
  if (!svg) return;
  for (const path of svg.querySelectorAll<SVGPathElement>(".interaction-dependency")) {
    let x1 = Number(path.getAttribute("data-x1"));
    const y1 = Number(path.getAttribute("data-y1"));
    let x2 = Number(path.getAttribute("data-x2"));
    const y2 = Number(path.getAttribute("data-y2"));
    if (path.getAttribute("data-predecessor-task-id") === taskId) {
      x1 += offsetX;
      if (path.getAttribute("data-predecessor-anchor") === "end") x1 += widthDelta;
    }
    if (path.getAttribute("data-successor-task-id") === taskId) {
      x2 += offsetX;
      if (path.getAttribute("data-successor-anchor") === "end") x2 += widthDelta;
    }
    if (
      path.getAttribute("data-predecessor-task-id") !== taskId &&
      path.getAttribute("data-successor-task-id") !== taskId
    )
      continue;
    const bend = Math.max(12, Math.abs(x2 - x1) / 3);
    path.setAttribute("d", `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`);
    path.classList.add("previewing");
  }
}

function resetDependencyPaths(svg: SVGSVGElement | null): void {
  if (!svg) return;
  for (const path of svg.querySelectorAll<SVGPathElement>(".interaction-dependency.previewing")) {
    const original = path.getAttribute("data-original-d");
    if (original) path.setAttribute("d", original);
    path.classList.remove("previewing");
  }
}

export function svgScreenScale(svg: SVGSVGElement | null): number {
  if (!svg) return 1;
  const viewBoxWidth = Number(svg.getAttribute("viewBox")?.trim().split(/\s+/)[2]);
  const renderedWidth = svg.getBoundingClientRect().width;
  return viewBoxWidth > 0 && renderedWidth > 0 ? renderedWidth / viewBoxWidth : 1;
}

function timelineColumnScreenWidth(svg: SVGSVGElement | null): number | undefined {
  const centers = timelineScreenColumns(svg).map((column) => column.center);
  const gaps = centers
    .slice(1)
    .map((center, index) => Math.abs(center - centers[index]!))
    .filter((gap) => gap > 0.5)
    .sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : undefined;
}

function safelyCapturePointer(element: Element, pointerId: number) {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Window-level pointer listeners keep the interaction alive when capture is unavailable or was already lost.
  }
}

function addIsoDays(value: string, days: number): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return undefined;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function resizeTaskFeedback(task: GanttTask | undefined, deltaDays: number): string | undefined {
  if (!task?.duration) return deltaDays ? `Resize ${deltaDays > 0 ? "+" : ""}${deltaDays} days` : undefined;
  const unitDays = task.duration.unit === "month" ? 30 : task.duration.unit === "week" ? 7 : 1;
  const durationDays = Math.max(1, task.duration.value * unitDays + deltaDays);
  const suffix = ` · ${durationDays} day${durationDays === 1 ? "" : "s"} (${deltaDays > 0 ? "+" : ""}${deltaDays})`;
  const endDate = task.start?.resolved ? addIsoDays(task.start.value, durationDays - 1) : undefined;
  return endDate ? `Ends ${endDate}${suffix}` : `Duration${suffix}`;
}
