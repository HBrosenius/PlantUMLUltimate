import { describe, expect, it, vi } from "vitest";
import { buildDocumentDialogsProps, type DocumentDialogsInputs } from "./document-dialogs-props";

const mark = (name: string) => `<${name}>` as never;
/** One sentinel per member, so a prop wired to the wrong member shows up as a mismatched value. */
const group = (...names: string[]) => Object.fromEntries(names.map((n) => [n, mark(n)])) as never;

function inputs(overrides: { selectedTaskId?: string; jiraLinkTaskId?: string } = {}) {
  const setJiraLinkTaskId = vi.fn();
  const value: DocumentDialogsInputs = {
    versions: group(
      "documentVersions",
      "editDocumentVersion",
      "recordDocumentVersion",
      "removeDocumentVersion",
      "restoreDocumentVersion",
      "setBaseline",
      "setVersionHistoryOpen",
      "versionHistoryOpen",
    ),
    files: group(
      "applyExternalConflictMerge",
      "configureDocumentFormat",
      "dismissExternalConflict",
      "externalConflict",
      "importDocumentFile",
      "keepLocalExternalConflict",
      "openExternalConflictCopy",
      "reloadExternalConflict",
    ),
    collaborationState: group(
      "collaboration",
      "collaborationAppliesToActiveDiagram",
      "collaborationDialogOpen",
      "leaveCollaboration",
      "pendingCollaboration",
      "rotateCollaborationRoom",
      "setCollaborationDialogOpen",
      "startCollaboration",
    ),
    projectState: group(
      "addMissingProjectItem",
      "addProjectDiagram",
      "fileSaving",
      "openMember",
      "portable",
      "portableWbsDiagramId",
      "project",
      "projectWbsGanttIssues",
      "projectWbsGanttLinks",
      "projectWbsGanttMissing",
      "saveCurrentDocumentAs",
      "singleFileProject",
      "updateElements",
      "updateLinks",
      "usingSingleFileProject",
    ),
    flags: {
      jiraLinkTaskId: overrides.jiraLinkTaskId,
      setJiraLinkTaskId,
      settingsCategory: "<settingsCategory>",
      settingsOpen: true,
      setSettingsOpen: mark("setSettingsOpen"),
      setSettingsCategory: mark("setSettingsCategory"),
    },
    jira: group("jiraBinding", "jiraDialogOpen", "setJiraDialogOpen", "defaultJiraEndpoint"),
    editing: group(
      "aiEdit",
      "closeAiEdit",
      "commandReadOnly",
      "commitGeneratedSource",
      "commitSource",
      "reportFileError",
      "reviewApplyContext",
      "setInteractionMessage",
      "setWorkspace",
    ),
    panels: group(
      "diagramMulti",
      "documentSettingsOpen",
      "projectNavigatorOpen",
      "resourceWarningsEnabled",
      "setDocumentSettingsOpen",
      "setProjectNavigatorOpen",
      "setResourceWarningsEnabled",
      "sideInspectorOpen",
    ),
    wbs: group("selectWbsNode", "selectWbsRelationship", "setPendingProjectWbsSelection"),
    activeDocument: mark("activeDocument"),
    closeDialog: mark("closeDialog"),
    defaultCollaborationEndpoint: mark("defaultCollaborationEndpoint"),
    dialog: mark("dialog"),
    gantt: mark("gantt"),
    selectedTaskId: overrides.selectedTaskId,
    tabs: mark("tabs"),
    workspace: mark("workspace"),
  };
  return { value, setJiraLinkTaskId };
}

describe("buildDocumentDialogsProps", () => {
  it("wires every prop to the member of the same name", () => {
    const props = buildDocumentDialogsProps(inputs().value) as unknown as Record<string, unknown>;
    const computed = new Set(["jiraLinkTaskId", "onJiraDialogClose", "settingsCategory", "settingsOpen"]);
    for (const [name, value] of Object.entries(props)) {
      if (computed.has(name)) continue;
      expect(value, name).toBe(`<${name}>`);
    }
    expect(props.settingsCategory).toBe("<settingsCategory>");
    expect(props.settingsOpen).toBe(true);
  });

  it("returns each DocumentDialogs prop once", () => {
    const keys = Object.keys(buildDocumentDialogsProps(inputs().value));
    expect(new Set(keys).size).toBe(keys.length);
    // A new DocumentDialogs prop must be wired in the builder and its inputs; update this count with it.
    expect(keys).toHaveLength(76);
  });

  it("uses the Jira link task id of the dialog flags before the Gantt selection", () => {
    expect(buildDocumentDialogsProps(inputs({ jiraLinkTaskId: "a", selectedTaskId: "b" }).value).jiraLinkTaskId).toBe(
      "a",
    );
    expect(buildDocumentDialogsProps(inputs({ selectedTaskId: "b" }).value).jiraLinkTaskId).toBe("b");
    expect(buildDocumentDialogsProps(inputs().value).jiraLinkTaskId).toBeUndefined();
  });

  it("clears the Jira link task id when the Jira dialog closes", () => {
    const { value, setJiraLinkTaskId } = inputs({ jiraLinkTaskId: "a" });
    buildDocumentDialogsProps(value).onJiraDialogClose();
    expect(setJiraLinkTaskId).toHaveBeenCalledWith(undefined);
  });

  it("keeps member identities between builds, so the memoised dialogs only re-render on a real change", () => {
    const { value } = inputs();
    const { onJiraDialogClose: _a, ...first } = buildDocumentDialogsProps(value);
    const { onJiraDialogClose: _b, ...second } = buildDocumentDialogsProps({ ...value });
    for (const name of Object.keys(first) as (keyof typeof first)[]) expect(second[name], name).toBe(first[name]);
  });
});
