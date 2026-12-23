import { useDeferredValue, useMemo, useRef } from "react";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { kindUi } from "../diagram-kinds";
import { usesClassModel } from "@plantuml-studio/review-core";
import { applicationGanttAdapter, applicationWbsAdapter } from "../diagram-adapters";
import { taskHoverDetails } from "../DiagramPreview";
import { createDiagramAnalyzer, type GanttParse } from "../diagram-diagnostics";
import { ganttAnalysisContext } from "../gantt-analysis-context";
import { parseGanttCalendar } from "../gantt-calendar";
import { resolveTaskDates } from "../gantt-schedule";
import { parseLegendEntries, usedLegendColors } from "../legend";
import { analyzeCriticalPath } from "../schedule-analysis";
import type { DiagramKind } from "../model";
import type { DocumentSnapshot } from "../workspace-storage";

const EMPTY_SEQUENCE_DOCUMENT = parseSequence("");
const EMPTY_USECASE_DOCUMENT = parseUseCase("");
const EMPTY_CLASS_DOCUMENT = parseClassDiagram("");
const EMPTY_ACTIVITY_DOCUMENT = parseActivity("");
const EMPTY_WBS_DOCUMENT = applicationWbsAdapter.parse("").document;

export interface ActiveDocumentModelInputs {
  /** Source and kind of the active document. */
  workspace: { source: string; diagramKind: DiagramKind };
  /** The active tab and the open tabs (for the WBS <-> Gantt link models). */
  activeDocument: DocumentSnapshot;
  documents: readonly DocumentSnapshot[];
  activeId: string;
  /** Source the renderer last produced a result for; the preview-side models parse it. */
  renderedSource: string | undefined;
}

/**
 * Everything the app derives from the active document's source: per-kind parse results, the diagnostics analysis
 * and the Gantt schedule inputs. Only the active kind is parsed on each edit; the other kinds get a shared empty
 * document so their editors keep a stable reference.
 */
export function useActiveDocumentModel({
  workspace,
  activeDocument,
  documents,
  activeId,
  renderedSource,
}: ActiveDocumentModelInputs) {
  // The editor's quick fixes analyze the same source without a parse; let them reuse the Gantt parse below.
  const latestGanttParse = useRef<{ source: string; parsed: GanttParse }>(undefined);
  const analyzeSource = useMemo(
    () =>
      createDiagramAnalyzer((source) =>
        latestGanttParse.current?.source === source ? latestGanttParse.current.parsed : undefined,
      ),
    [],
  );
  const activeGanttSource = workspace.diagramKind === "gantt" ? workspace.source : "@startgantt\n@endgantt";
  const parsed = useMemo(() => {
    const started = performance.now();
    const value = applicationGanttAdapter.parse(activeGanttSource);
    return { value, durationMs: performance.now() - started };
  }, [activeGanttSource]);
  const parseResult = parsed.value;
  const ganttParse = useMemo<GanttParse>(
    () => ({ document: parseResult.document, diagnostics: [...parseResult.diagnostics] }),
    [parseResult],
  );
  latestGanttParse.current = { source: activeGanttSource, parsed: ganttParse };
  const activeKind = workspace.diagramKind;
  const previewSequence = useMemo(() => {
    if (activeKind !== "sequence" || !renderedSource) return undefined;
    const document = parseSequence(renderedSource);
    return {
      ...document,
      structures: [
        ...document.fragments,
        ...document.activations,
        ...document.notes,
        ...document.timelineItems,
        ...document.references,
        ...document.boxes,
        ...document.autonumbers,
        ...document.creations,
        ...document.durations,
      ],
    };
  }, [activeKind, renderedSource]);
  const previewClass = useMemo(
    () => (usesClassModel(activeKind) && renderedSource ? parseClassDiagram(renderedSource) : undefined),
    [activeKind, renderedSource],
  );
  const previewWbs = useMemo(
    () => (activeKind === "wbs" && renderedSource ? parseWbs(renderedSource) : undefined),
    [activeKind, renderedSource],
  );
  const sequenceDocument = useMemo(
    () => (activeKind === "sequence" ? parseSequence(workspace.source) : EMPTY_SEQUENCE_DOCUMENT),
    [activeKind, workspace.source],
  );
  const useCaseDocument = useMemo(
    () => (activeKind === "usecase" ? parseUseCase(workspace.source) : EMPTY_USECASE_DOCUMENT),
    [activeKind, workspace.source],
  );
  const classDocument = useMemo(
    () => (usesClassModel(activeKind) ? parseClassDiagram(workspace.source) : EMPTY_CLASS_DOCUMENT),
    [activeKind, workspace.source],
  );
  const activityDocument = useMemo(
    () => (activeKind === "activity" ? parseActivity(workspace.source) : EMPTY_ACTIVITY_DOCUMENT),
    [activeKind, workspace.source],
  );
  const wbsDocument = useMemo(
    () => kindUi(activeKind).tree?.(workspace.source) ?? EMPTY_WBS_DOCUMENT,
    [activeKind, workspace.source],
  );
  const sequenceStructures = useMemo(
    () => [
      ...sequenceDocument.fragments,
      ...sequenceDocument.activations,
      ...sequenceDocument.notes,
      ...sequenceDocument.timelineItems,
      ...sequenceDocument.references,
      ...sequenceDocument.boxes,
      ...sequenceDocument.autonumbers,
      ...sequenceDocument.creations,
      ...sequenceDocument.durations,
    ],
    [sequenceDocument],
  );

  // Diagnostics and repairs only describe the source, so a keystroke paints before they are recomputed.
  const liveAnalysisInput = useMemo(
    () => ({ kind: workspace.diagramKind, source: workspace.source, gantt: ganttParse }),
    [workspace.diagramKind, workspace.source, ganttParse],
  );
  const analysisInput = useDeferredValue(liveAnalysisInput);
  const diagramAnalysis = useMemo(
    () =>
      analyzeSource(
        analysisInput.kind,
        analysisInput.source,
        analysisInput.kind === "gantt" ? analysisInput.gantt : undefined,
      ),
    [analyzeSource, analysisInput],
  );

  const resourceNames = useMemo(
    () =>
      [...new Set(parseResult.document.tasks.flatMap((task) => (task.resources ?? []).map((item) => item.value)))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [parseResult.document.tasks],
  );
  const ganttCalendar = useMemo(
    () => ganttAnalysisContext(activeGanttSource, parseResult).calendar,
    [activeGanttSource, parseResult],
  );
  // With a forecast enabled, `today` in the source resolves in the forecast time zone like its status date.
  const planTimeZone = activeDocument.progressForecast?.enabled
    ? (activeDocument.progressForecast.timeZone ?? "UTC")
    : undefined;
  const resolvedTaskDates = useMemo(() => {
    return ganttAnalysisContext(activeGanttSource, parseResult, planTimeZone).dates;
  }, [activeGanttSource, parseResult, planTimeZone]);
  const legendEntries = useMemo(() => {
    const labels = new Map(
      parseLegendEntries(workspace.source).map((entry) => [entry.color.toLowerCase(), entry.label]),
    );
    return usedLegendColors(parseResult.document.tasks).map((color) => ({
      color,
      label: labels.get(color.toLowerCase()) ?? color,
    }));
  }, [parseResult.document.tasks, workspace.source]);

  const linkedGantt = useMemo(
    () => documents.find((item) => item.diagramKind === "gantt" && item.linkedWbsDocumentId === activeId),
    [documents, activeId],
  );
  const linkedWbsNodeIds = useMemo(
    () =>
      new Set(
        wbsDocument.nodes
          .filter((node) => linkedGantt?.wbsGanttLinks?.some((link) => link.wbsAlias === node.alias))
          .map((node) => node.id),
      ),
    [wbsDocument.nodes, linkedGantt?.wbsGanttLinks],
  );
  // The linked Gantt is parsed and scheduled once per change of its own source, not per
  // WBS keystroke; the per-node maps below only do lookups against these models.
  const linkedGanttSource = linkedGantt?.source;
  const linkedGanttModel = useMemo(
    () => (linkedGanttSource === undefined ? undefined : parseGantt(linkedGanttSource).document),
    [linkedGanttSource],
  );
  const linkedGanttSchedule = useMemo(() => {
    if (!linkedGanttModel || linkedGanttSource === undefined) return undefined;
    const calendar = parseGanttCalendar(linkedGanttSource);
    const dates = resolveTaskDates(
      linkedGanttModel.tasks,
      linkedGanttModel.dependencies,
      linkedGanttModel.projectStart?.resolved ? linkedGanttModel.projectStart.value : undefined,
      calendar,
    );
    const analysis = analyzeCriticalPath(linkedGanttModel.tasks, linkedGanttModel.dependencies, dates, calendar);
    return { dates, analysis };
  }, [linkedGanttModel, linkedGanttSource]);
  const wbsNodeCompletion = useMemo(() => {
    const completion = new Map<string, number>();
    if (!linkedGantt || !linkedGanttModel) return completion;
    const tasks = linkedGanttModel.symbols.tasks;
    for (const link of linkedGantt.wbsGanttLinks ?? []) {
      const node = wbsDocument.nodes.find((item) => item.alias === link.wbsAlias);
      const value = tasks.get(link.ganttAlias.toLowerCase())?.completion?.value;
      if (node && value !== undefined) completion.set(node.id, value);
    }
    return completion;
  }, [linkedGantt, linkedGanttModel, wbsDocument.nodes]);
  const wbsNodeSchedule = useMemo(() => {
    const details = new Map<string, NonNullable<ReturnType<typeof taskHoverDetails>>>();
    if (!linkedGantt || !linkedGanttModel || !linkedGanttSchedule) return details;
    const gantt = linkedGanttModel;
    const { dates, analysis } = linkedGanttSchedule;
    for (const link of linkedGantt.wbsGanttLinks ?? []) {
      const node = wbsDocument.nodes.find((item) => item.alias === link.wbsAlias);
      const task = gantt.symbols.tasks.get(link.ganttAlias.toLowerCase());
      if (!node || !task) continue;
      const summary = taskHoverDetails(task, gantt.dependencies, gantt.tasks, dates.get(task.id), analysis);
      if (summary) details.set(node.id, summary);
    }
    return details;
  }, [linkedGantt, linkedGanttModel, linkedGanttSchedule, wbsDocument.nodes]);
  const linkedWbs = useMemo(
    () =>
      activeDocument.linkedWbsDocumentId
        ? documents.find((item) => item.id === activeDocument.linkedWbsDocumentId && item.diagramKind === "wbs")
        : undefined,
    [activeDocument.linkedWbsDocumentId, documents],
  );
  const missingWbsTaskCount = useMemo(() => {
    if (!linkedGantt) return 0;
    const linked = new Set(linkedGantt.wbsGanttLinks?.map((link) => link.wbsAlias));
    return wbsDocument.nodes.filter((node) => !node.alias || !linked.has(node.alias)).length;
  }, [linkedGantt, wbsDocument.nodes]);
  const missingGanttTaskCount = useMemo(() => {
    if (!linkedWbs) return 0;
    const linked = new Set(activeDocument.wbsGanttLinks?.map((link) => link.ganttAlias.toLowerCase()));
    return parseResult.document.tasks.filter((task) => !linked.has(task.id)).length;
  }, [activeDocument.wbsGanttLinks, linkedWbs, parseResult.document.tasks]);

  return {
    analyzeSource,
    activeGanttSource,
    parsed,
    parseResult,
    ganttParse,
    previewSequence,
    previewClass,
    previewWbs,
    sequenceDocument,
    sequenceStructures,
    useCaseDocument,
    classDocument,
    activityDocument,
    wbsDocument,
    diagramAnalysis,
    resourceNames,
    ganttCalendar,
    planTimeZone,
    resolvedTaskDates,
    legendEntries,
    linkedGantt,
    linkedWbsNodeIds,
    linkedGanttModel,
    linkedGanttSchedule,
    wbsNodeCompletion,
    wbsNodeSchedule,
    linkedWbs,
    missingWbsTaskCount,
    missingGanttTaskCount,
  };
}
