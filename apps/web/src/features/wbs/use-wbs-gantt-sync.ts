import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import { parseWbs, updateWbsNode, type WbsDocument } from "@plantuml-studio/diagram-wbs";
import type { GanttDocument } from "@plantuml-studio/diagram-gantt";
import type { DiagramKind } from "@plantuml-studio/review-core";
import type { usePersistedWorkspace } from "../../use-persisted-workspace";
import { convertWbsToGantt } from "../../wbs-gantt";

type Tabs = ReturnType<typeof usePersistedWorkspace>[3];
type TabDocument = Tabs["documents"][number];

interface UseWbsGanttSyncOptions {
  activeId: string;
  /** The tab controls of the latest render, read when a debounced synchronization fires. */
  tabsRef: MutableRefObject<Tabs>;
  activeDocument: TabDocument;
  workspace: { source: string; diagramKind: DiagramKind };
  wbsDocument: WbsDocument;
  parseResult: {
    document: Pick<GanttDocument, "symbols">;
    diagnostics: readonly { severity: string }[];
  };
  linkedGantt: TabDocument | undefined;
  linkedWbs: TabDocument | undefined;
  activeHistory: { canUndo: boolean; amendLast(previous: string, next: string): boolean };
  refreshHistoryControls(): void;
  updateLinkedSource(
    document: { id: string; source: string },
    next: string,
    kind: DiagramKind,
    description: string,
  ): void;
  setInteractionMessage(message: string): void;
}

/**
 * Keeps a WBS and its linked Gantt chart in step: dependency warnings for the WBS, WBS to Gantt
 * schedule synchronization, and Gantt task names flowing back into WBS node labels.
 */
export function useWbsGanttSync({
  activeId,
  tabsRef,
  activeDocument,
  workspace,
  wbsDocument,
  parseResult,
  linkedGantt,
  linkedWbs,
  activeHistory,
  refreshHistoryControls,
  updateLinkedSource,
  setInteractionMessage,
}: UseWbsGanttSyncOptions) {
  // The full WBS-to-Gantt conversion behind these warnings runs on a debounced source, off the typing path.
  // Only a WBS with a linked Gantt chart schedules the update, so other diagrams get no extra renders.
  const [debouncedWbs, setDebouncedWbs] = useState<{ id: string; source: string }>();
  const wbsWarningsActive = workspace.diagramKind === "wbs" && Boolean(linkedGantt);
  useEffect(() => {
    if (!wbsWarningsActive) return;
    const id = activeId;
    const timer = window.setTimeout(() => setDebouncedWbs({ id, source: workspace.source }), 300);
    return () => window.clearTimeout(timer);
  }, [activeId, wbsWarningsActive, workspace.source]);
  const debouncedWbsSource = debouncedWbs?.id === activeId ? debouncedWbs.source : undefined;
  const wbsDependencyWarnings = useMemo(() => {
    const warnings = new Map<string, string>();
    if (workspace.diagramKind !== "wbs" || !linkedGantt || debouncedWbsSource === undefined) return warnings;
    const conversion = convertWbsToGantt(
      debouncedWbsSource,
      linkedGantt.source,
      linkedGantt.wbsGanttLinks,
      linkedGantt.wbsGanttDependencies,
      "keep-scheduled",
      false,
    );
    for (const relationship of wbsDocument.relationships) {
      const warning = conversion.warnings.find((message) =>
        message.startsWith(`Dependency ${relationship.from} → ${relationship.to} `),
      );
      if (warning) warnings.set(relationship.id, warning);
    }
    return warnings;
  }, [debouncedWbsSource, linkedGantt, wbsDocument.relationships, workspace.diagramKind]);
  useEffect(() => {
    if (workspace.diagramKind !== "gantt" || !linkedWbs || !activeDocument.wbsGanttLinks?.length) return;
    if (parseResult.diagnostics.some((item) => item.severity === "error")) return;
    const timer = window.setTimeout(() => {
      let next = linkedWbs.source;
      for (const link of activeDocument.wbsGanttLinks ?? []) {
        const task = parseResult.document.symbols.tasks.get(link.ganttAlias.toLowerCase());
        const node = parseWbs(next).nodes.find((item) => item.alias === link.wbsAlias);
        if (!task || !node) continue;
        const label = task.label.replace(/^(?:↳\s*)+/, "").trim();
        if (!label || label === node.label) continue;
        next = updateWbsNode(next, node, {
          label,
          ...(node.color ? { color: node.color } : {}),
          ...(node.textColor ? { textColor: node.textColor } : {}),
          ...(node.stereotype ? { stereotype: node.stereotype } : {}),
          ...(node.link ? { link: node.link } : {}),
          ...(node.icon ? { icon: node.icon } : {}),
          side: node.side === "left" ? "left" : "right",
        });
      }
      updateLinkedSource(linkedWbs, next, "wbs", "Synchronize names from linked Gantt");
    }, 400);
    return () => window.clearTimeout(timer);
  }, [activeDocument.wbsGanttLinks, linkedWbs, parseResult, updateLinkedSource, workspace.diagramKind]);
  useEffect(() => {
    if (
      workspace.diagramKind !== "wbs" ||
      !linkedGantt?.wbsGanttLinks?.some((link) => link.ganttAlias === `wbs_${link.wbsAlias}`) ||
      wbsDocument.diagnostics.some((item) => item.severity === "error")
    )
      return;
    const timer = window.setTimeout(() => {
      const converted = convertWbsToGantt(
        workspace.source,
        linkedGantt.source,
        linkedGantt.wbsGanttLinks,
        linkedGantt.wbsGanttDependencies,
        "keep-scheduled",
        false,
      );
      const tabControls = tabsRef.current;
      if (converted.wbsSource !== workspace.source) {
        // Fold generated aliases into the edit that needed them. After an undo, leave the source alone so
        // the undo and redo history stays valid; the next edit synchronizes again.
        if (!activeHistory.amendLast(workspace.source, converted.wbsSource) && activeHistory.canUndo) return;
        tabControls.updateDocumentSource(tabControls.activeId, converted.wbsSource, "wbs");
        refreshHistoryControls();
      }
      updateLinkedSource(linkedGantt, converted.ganttSource, "gantt", "Synchronize schedule from linked WBS");
      if (
        JSON.stringify(converted.links) !== JSON.stringify(linkedGantt.wbsGanttLinks) ||
        JSON.stringify(converted.dependencies) !== JSON.stringify(linkedGantt.wbsGanttDependencies)
      )
        tabControls.updateDocumentFormat(linkedGantt.id, {
          wbsGanttLinks: converted.links,
          wbsGanttDependencies: converted.dependencies,
        });
      if (converted.warnings.length) setInteractionMessage(converted.warnings.join(" "));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    activeHistory,
    setInteractionMessage,
    linkedGantt,
    refreshHistoryControls,
    tabsRef,
    updateLinkedSource,
    wbsDocument.diagnostics,
    workspace.diagramKind,
    workspace.source,
  ]);
  return { wbsDependencyWarnings };
}
