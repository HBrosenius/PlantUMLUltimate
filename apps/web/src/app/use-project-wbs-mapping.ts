import { useCallback, type Dispatch, type SetStateAction } from "react";
import { parseWbs, type WbsNode } from "@plantuml-studio/diagram-wbs";
import { hashSource } from "@plantuml-studio/document-format";
import { projectElementForEdit } from "../projects/project-edit-mapping";
import type { projectWbsLinksFor } from "../features/wbs/project-wbs-links";
import type { useProjectState } from "./use-project-state";

type ProjectState = ReturnType<typeof useProjectState>;
type ProjectRenameKind = "class-entity" | "sequence-participant" | "gantt-task" | "wbs-node";
export type ProjectWbsLink = ReturnType<typeof projectWbsLinksFor>[number];

export interface UseProjectWbsMappingInputs {
  /** The active project and the document open in it (history id and file name pick the member). */
  active: { project: ProjectState["project"]; historyId: string; fileName: string };
  applyRenameMappings: ProjectState["applyActiveProjectRenameMappings"];
  /** How a linked diagram is opened: the single-file project, or the legacy folder project. */
  members: {
    usingSingleFileProject: boolean;
    openSingleFileMember: (documentId: string) => Promise<string | undefined>;
    openLegacyMember: (documentId: string) => unknown;
  };
  selectWbsNode: (id: string) => void;
  setPendingProjectWbsSelection: Dispatch<SetStateAction<{ tabId: string; nodeId: string } | undefined>>;
}

/**
 * Keeps the project manifest in step with WBS (and other kind) renames, and opens the
 * WBS node another project diagram links to. All three callbacks are stable while their
 * inputs are.
 */
export function useProjectWbsMapping({
  active,
  applyRenameMappings,
  members,
  selectWbsNode,
  setPendingProjectWbsSelection,
}: UseProjectWbsMappingInputs) {
  const { project, historyId, fileName } = active;
  const { usingSingleFileProject, openSingleFileMember, openLegacyMember } = members;

  const mapProjectRename = useCallback(
    async (
      kind: ProjectRenameKind,
      from: number,
      declaration: { symbolKey: string; from: number; to: number },
      source: string,
      previousSymbolKey?: string,
    ) => {
      const projectHistoryPrefix = project && `project-history-${project.manifest.projectId}-`;
      const memberId =
        projectHistoryPrefix && historyId.startsWith(projectHistoryPrefix)
          ? historyId.slice(projectHistoryPrefix.length)
          : undefined;
      const document = project?.manifest.documents.find(
        (item) => item.id === memberId || (!memberId && item.path === fileName),
      );
      const element =
        document &&
        project &&
        projectElementForEdit(
          project.manifest.elements,
          project.resolutions,
          document.id,
          kind,
          from,
          previousSymbolKey,
        );
      if (!document || !element) return;
      await applyRenameMappings(
        document.id,
        [
          {
            elementId: element.id,
            declaration: {
              kind,
              ...declaration,
              declarationHash: await hashSource(source.slice(declaration.from, declaration.to)),
            },
          },
        ],
        source,
      );
    },
    [applyRenameMappings, fileName, historyId, project],
  );

  const mapWbsProjectEdit = useCallback(
    (node: WbsNode, source: string) => {
      const nextNode = parseWbs(source).nodes.find((item) => item.sourceRange.from === node.sourceRange.from);
      if (!nextNode) return;
      void mapProjectRename(
        "wbs-node",
        node.sourceRange.from,
        {
          symbolKey: nextNode.alias ?? nextNode.label,
          from: nextNode.sourceRange.from,
          to: nextNode.sourceRange.to,
        },
        source,
        node.alias ?? node.label,
      );
    },
    [mapProjectRename],
  );

  const openProjectWbsNode = useCallback(
    async (link: ProjectWbsLink) => {
      const member = project?.members.find((item) => item.documentId === link.documentId);
      const node =
        member?.source && parseWbs(member.source).nodes.find((item) => item.sourceRange.from === link.declaration.from);
      if (!node) return;
      if (usingSingleFileProject) {
        const tabId = await openSingleFileMember(link.documentId);
        if (tabId) setPendingProjectWbsSelection({ tabId, nodeId: node.id });
      } else {
        await openLegacyMember(link.documentId);
        window.setTimeout(() => selectWbsNode(node.id), 100);
      }
    },
    [
      openLegacyMember,
      openSingleFileMember,
      project,
      selectWbsNode,
      setPendingProjectWbsSelection,
      usingSingleFileProject,
    ],
  );

  return { mapProjectRename, mapWbsProjectEdit, openProjectWbsNode };
}
