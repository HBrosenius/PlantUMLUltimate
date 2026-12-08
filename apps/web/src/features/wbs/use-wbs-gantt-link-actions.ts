import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseWbs, type WbsDocument } from "@plantuml-studio/diagram-wbs";
import type { DiagramKind } from "@plantuml-studio/review-core";
import type { usePersistedWorkspace } from "../../use-persisted-workspace";
import { addMissingGanttTasksToWbs, convertWbsToGantt, relinkWbsGanttTask } from "../../wbs-gantt";

type Tabs = ReturnType<typeof usePersistedWorkspace>[3];
type TabDocument = Tabs["documents"][number];

interface UseWbsGanttLinkActionsOptions {
  tabs: Tabs;
  activeDocument: TabDocument;
  workspace: { source: string; fileName: string; diagramKind: DiagramKind };
  wbsDocument: WbsDocument;
  /** The Gantt document linked to the active WBS, when the active document is a WBS. */
  linkedGantt: TabDocument | undefined;
  /** The WBS document linked to the active Gantt, when the active document is a Gantt. */
  linkedWbs: TabDocument | undefined;
  updateLinkedSource(
    document: { id: string; source: string },
    next: string,
    kind: DiagramKind,
    description: string,
  ): void;
  commitGeneratedSource(source: string, description: string): boolean;
  setInteractionMessage(message: string): void;
  setSelectedTaskId(taskId: string): void;
  setPendingProjectWbsSelection(selection: { tabId: string; nodeId: string }): void;
}

/** The actions that create, extend and follow the link between a WBS and its Gantt chart. */
export function useWbsGanttLinkActions({
  tabs,
  activeDocument,
  workspace,
  wbsDocument,
  linkedGantt,
  linkedWbs,
  updateLinkedSource,
  commitGeneratedSource,
  setInteractionMessage,
  setSelectedTaskId,
  setPendingProjectWbsSelection,
}: UseWbsGanttLinkActionsOptions) {
  const convertCurrentWbs = () => {
    const converted = convertWbsToGantt(
      workspace.source,
      linkedGantt?.source,
      linkedGantt?.wbsGanttLinks,
      linkedGantt?.wbsGanttDependencies,
    );
    updateLinkedSource(
      { id: tabs.activeId, source: workspace.source },
      converted.wbsSource,
      "wbs",
      "Add WBS aliases for Gantt",
    );
    if (linkedGantt) {
      updateLinkedSource(linkedGantt, converted.ganttSource, "gantt", "Update schedule from WBS");
      tabs.updateDocumentFormat(linkedGantt.id, {
        wbsGanttLinks: converted.links,
        wbsGanttDependencies: converted.dependencies,
      });
      tabs.activateDocument(linkedGantt.id);
    } else {
      tabs.addDocument({
        diagramKind: "gantt",
        source: converted.ganttSource,
        fileName: `${workspace.fileName.replace(/\.[^.]+$/, "")}-schedule.pumlu`,
        dirty: true,
        linkedWbsDocumentId: tabs.activeId,
        wbsGanttLinks: converted.links,
        wbsGanttDependencies: converted.dependencies,
      });
    }
    setInteractionMessage(
      converted.warnings.length
        ? `Created Gantt chart. ${converted.warnings.join(" ")}`
        : `Linked ${converted.links.length} WBS nodes to Gantt entries`,
    );
  };
  const importCurrentGanttToWbs = () => {
    if (!linkedWbs) return;
    try {
      const imported = addMissingGanttTasksToWbs(
        linkedWbs.source,
        workspace.source,
        activeDocument.wbsGanttLinks ?? [],
        activeDocument.wbsGanttDependencies ?? [],
      );
      if (!imported.addedCount) {
        setInteractionMessage("All Gantt tasks already have WBS nodes");
        return;
      }
      if (
        imported.ganttSource !== workspace.source &&
        !commitGeneratedSource(imported.ganttSource, "Link Gantt tasks to WBS")
      )
        return;
      updateLinkedSource(linkedWbs, imported.wbsSource, "wbs", "Add Gantt tasks to WBS");
      tabs.updateDocumentFormat(tabs.activeId, {
        wbsGanttLinks: imported.links,
        wbsGanttDependencies: imported.dependencies,
      });
      setInteractionMessage(
        `Added ${imported.addedCount} Gantt ${imported.addedCount === 1 ? "task" : "tasks"} to WBS${imported.warnings.length ? `. ${imported.warnings.join(" ")}` : ""}`,
      );
    } catch (error) {
      setInteractionMessage(error instanceof Error ? error.message : "Could not add Gantt tasks to WBS");
    }
  };
  const openLinkedGanttTask = (alias: string) => {
    const link = linkedGantt?.wbsGanttLinks?.find((item) => item.wbsAlias === alias);
    if (!link || !linkedGantt) return;
    tabs.activateDocument(linkedGantt.id);
    window.setTimeout(() => setSelectedTaskId(link.ganttAlias.toLowerCase()), 0);
  };
  const openLinkedWbsNode = (taskId: string) => {
    if (!linkedWbs) return;
    const link = activeDocument.wbsGanttLinks?.find((item) => item.ganttAlias.toLowerCase() === taskId);
    if (!link) return;
    const node = parseWbs(linkedWbs.source).nodes.find((item) => item.alias === link.wbsAlias);
    tabs.activateDocument(linkedWbs.id);
    if (node) setPendingProjectWbsSelection({ tabId: linkedWbs.id, nodeId: node.id });
  };
  const applyWbsRelink = (nodeId: string, documentId: string, targetTaskId: string, policy: "keep" | "delete") => {
    const node = wbsDocument.nodes.find((item) => item.id === nodeId);
    const document = tabs.documents.find((item) => item.id === documentId && item.diagramKind === "gantt");
    if (!node || !document) return;
    const aliasedWbs = convertWbsToGantt(workspace.source).wbsSource;
    const alias = parseWbs(aliasedWbs).nodes[wbsDocument.nodes.indexOf(node)]?.alias;
    if (!alias) return;
    const result = relinkWbsGanttTask(document.source, document.wbsGanttLinks ?? [], alias, targetTaskId, policy);
    if (result.error) return setInteractionMessage(result.error);
    const synchronized =
      linkedGantt?.id === document.id
        ? convertWbsToGantt(
            aliasedWbs,
            result.ganttSource,
            result.links,
            document.wbsGanttDependencies,
            "keep-scheduled",
            false,
          )
        : undefined;
    const nextGanttSource = synchronized?.ganttSource ?? result.ganttSource;
    const nextLinks = synchronized?.links ?? result.links;
    updateLinkedSource({ id: tabs.activeId, source: workspace.source }, aliasedWbs, "wbs", "Link WBS to Gantt");
    updateLinkedSource(document, nextGanttSource, "gantt", "Link Gantt to WBS");
    tabs.updateDocumentFormat(document.id, {
      linkedWbsDocumentId: tabs.activeId,
      wbsGanttLinks: nextLinks,
      ...(synchronized ? { wbsGanttDependencies: synchronized.dependencies } : {}),
    });
    const target = parseGantt(nextGanttSource).document.symbols.tasks.get(
      nextLinks.find((link) => link.wbsAlias === alias)!.ganttAlias.toLowerCase(),
    );
    setInteractionMessage(
      `Linked ${node.label} to ${target?.label ?? "Gantt task"}${policy === "delete" ? "; removed the former task" : ""}`,
    );
  };
  return { convertCurrentWbs, importCurrentGanttToWbs, openLinkedGanttTask, openLinkedWbsNode, applyWbsRelink };
}
