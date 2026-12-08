import type { useProjectState } from "../../app/use-project-state";

type Project = ReturnType<typeof useProjectState>["project"];

/**
 * The other project diagrams linked ("relates") to the WBS node declared at `nodeFrom` in the
 * active document, each with where it is declared.
 */
export function projectWbsLinksFor(project: Project, historyId: string, fileName: string, nodeFrom: number) {
  if (!project) return [];
  const historyPrefix = `project-history-${project.manifest.projectId}-`;
  const memberId = historyId.startsWith(historyPrefix)
    ? historyId.slice(historyPrefix.length)
    : project.members.find((member) => member.path === fileName)?.documentId;
  const element = project.manifest.elements.find((item) => {
    const resolution = project.resolutions.get(item.id);
    return (
      item.documentId === memberId &&
      item.kind === "wbs-node" &&
      resolution?.state === "resolved" &&
      resolution.declaration.from === nodeFrom
    );
  });
  if (!element) return [];
  return project.manifest.links.flatMap((link) => {
    if (link.kind !== "relates" || (link.from !== element.id && link.to !== element.id)) return [];
    const target = project.manifest.elements.find(
      (item) => item.id === (link.from === element.id ? link.to : link.from),
    );
    const member = project.members.find((item) => item.documentId === target?.documentId);
    const resolution = target && project.resolutions.get(target.id);
    if (!target || !member || resolution?.state !== "resolved") return [];
    return [{ linkId: link.id, documentId: member.documentId, path: member.path, declaration: resolution.declaration }];
  });
}
