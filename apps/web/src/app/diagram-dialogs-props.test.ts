import { describe, expect, it, vi } from "vitest";
import { buildDiagramDialogsProps, type DiagramDialogsInputs } from "./diagram-dialogs-props";

const mark = (name: string) => `<${name}>` as never;
/** One sentinel per member, so a prop wired to the wrong member shows up as a mismatched value. */
const group = (...names: string[]) => Object.fromEntries(names.map((n) => [n, mark(n)])) as never;

function inputs() {
  const setSettingsCategory = vi.fn();
  const setSettingsOpen = vi.fn();
  const value: DiagramDialogsInputs = {
    files: group("importDocumentFile", "openDocument"),
    collaborationState: group("collaboration", "collaborationAppliesToActiveDiagram"),
    projectState: group(
      "activeInLegacyProject",
      "activeInSingleFileProject",
      "addProjectDiagram",
      "portable",
      "project",
      "singleFileProject",
      "usingSingleFileProject",
    ),
    flags: {
      ...(group(
        "openWorkOpen",
        "openGitHubOpen",
        "openGitLabOpen",
        "proposeGitOpen",
        "proposeNewGitHubOpen",
        "proposeNewGitLabOpen",
        "setOpenWorkOpen",
        "setOpenGitHubOpen",
        "setOpenGitLabOpen",
        "setProposeGitOpen",
        "setProposeNewGitHubOpen",
        "setProposeNewGitLabOpen",
      ) as object),
      setSettingsCategory,
      setSettingsOpen,
    } as never,
    dialogKinds: group("activityDialogKind", "ganttDialogKind", "sequenceDialog"),
    editors: group("activity", "c4", "gantt", "mindmap", "sequence", "state", "useCase", "wbs"),
    outline: group(
      "diagramOutlineEntries",
      "outlineMode",
      "outlineWide",
      "revealOutlineEntry",
      "setOutlineMatches",
      "setOutlineMode",
    ),
    linked: group("linkedDiagramActions", "linkedGantt", "linkedWbs", "linkedWorkPreview", "setLinkedWorkPreview"),
    ...(group(
      "activeDocument",
      "applyWbsRelink",
      "closeDialog",
      "closeNewDocumentDialog",
      "closedDayFocus",
      "commandReadOnly",
      "commands",
      "commitGeneratedSource",
      "commitSource",
      "createDocument",
      "diagramMulti",
      "dialog",
      "mapWbsProjectEdit",
      "narrow",
      "newDocumentOpen",
      "openDialog",
      "openLinkedGanttTask",
      "parseResult",
      "projectInspectorOpen",
      "restorePreviousFocus",
      "selectedWbsNodeLink",
      "setInteractionMessage",
      "setProjectInspectorOpen",
      "setStarterDraft",
      "starterDraft",
      "tabs",
      "updateLinkedSource",
      "wbsDependencyWarnings",
      "wbsGanttTargets",
      "workspace",
    ) as object),
  } as never;
  return { value, setSettingsCategory, setSettingsOpen };
}

describe("buildDiagramDialogsProps", () => {
  it("wires every prop to the member of the same name", () => {
    const props = buildDiagramDialogsProps(inputs().value) as unknown as Record<string, unknown>;
    const computed = new Set(["openGitHubSettings", "openGitLabSettings"]);
    for (const [name, value] of Object.entries(props)) {
      if (computed.has(name)) continue;
      expect(value, name).toBe(`<${name}>`);
    }
  });

  it("returns each DiagramDialogs prop once", () => {
    const keys = Object.keys(buildDiagramDialogsProps(inputs().value));
    expect(new Set(keys).size).toBe(keys.length);
    // A new DiagramDialogs prop must be wired in the builder and its inputs; update this count with it.
    expect(keys).toHaveLength(77);
  });

  it("opens the GitHub and GitLab settings categories", () => {
    const { value, setSettingsCategory, setSettingsOpen } = inputs();
    const props = buildDiagramDialogsProps(value);
    props.openGitHubSettings();
    expect(setSettingsCategory).toHaveBeenLastCalledWith("GitHub");
    props.openGitLabSettings();
    expect(setSettingsCategory).toHaveBeenLastCalledWith("GitLab");
    expect(setSettingsOpen).toHaveBeenCalledTimes(2);
    expect(setSettingsOpen).toHaveBeenCalledWith(true);
  });

  it("keeps member identities between builds, so the memoised dialogs only re-render on a real change", () => {
    const { value } = inputs();
    const { openGitHubSettings: _a, openGitLabSettings: _b, ...first } = buildDiagramDialogsProps(value);
    const { openGitHubSettings: _c, openGitLabSettings: _d, ...second } = buildDiagramDialogsProps({ ...value });
    for (const name of Object.keys(first) as (keyof typeof first)[]) expect(second[name], name).toBe(first[name]);
  });
});
