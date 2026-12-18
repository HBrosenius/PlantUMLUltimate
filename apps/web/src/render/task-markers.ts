/** Data attributes the preview puts on a task group, set on the parsed SVG rather than by string replacement. */
export interface TaskMarkers {
  remoteEdit?: { taskId: string; color: string } | undefined;
  jiraStatuses: Iterable<readonly [string, string]>;
  projectLinkedTaskIds: Iterable<string>;
}

/**
 * Marks the first element carrying each task id (the task group, as the old string replacement did). Values are
 * attached with `setAttribute`, so they can't alter the markup around them.
 */
export function applyTaskMarkers(document: Document, markers: TaskMarkers): void {
  const { remoteEdit, jiraStatuses, projectLinkedTaskIds } = markers;
  const jira = [...jiraStatuses];
  const linked = [...projectLinkedTaskIds];
  if (!remoteEdit && !jira.length && !linked.length) return;
  const first = new Map<string, Element>();
  for (const element of document.querySelectorAll("[data-task-id]")) {
    const id = element.getAttribute("data-task-id");
    if (id !== null && !first.has(id)) first.set(id, element);
  }
  const element = remoteEdit && first.get(remoteEdit.taskId);
  if (remoteEdit && element) {
    element.setAttribute("data-remote-edit", "true");
    const style = element.getAttribute("style");
    const declaration = `--remote-edit-color: ${remoteEdit.color}`;
    element.setAttribute("style", style ? `${style};${declaration}` : declaration);
  }
  for (const [taskId, status] of jira) first.get(taskId)?.setAttribute("data-jira-status", status);
  for (const taskId of linked) first.get(taskId)?.setAttribute("data-project-linked", "true");
}
