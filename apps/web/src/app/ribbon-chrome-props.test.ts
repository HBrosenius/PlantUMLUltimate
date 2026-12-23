import { describe, expect, it } from "vitest";
import { buildRibbonChromeProps, type RibbonChromeInputs } from "./ribbon-chrome-props";

const mark = (name: string) => `<${name}>` as never;
/** One sentinel per member, so a prop wired to the wrong member shows up as a mismatched value. */
const group = (...names: string[]) => Object.fromEntries(names.map((n) => [n, mark(n)])) as never;

function inputs() {
  const value: RibbonChromeInputs = {
    exportActions: group(
      "backupWorkspace",
      "copyConfluence",
      "copyImage",
      "copyMarkdown",
      "exportPdf",
      "exportPng",
      "exportReady",
      "exportSnapshot",
      "exportSource",
      "exportSvg",
      "newDocument",
      "restoreWorkspace",
      "setExportDialog",
    ),
    versions: group("openVersionHistory"),
    files: group("follow", "openDocument"),
    collaborationState: group("collaboration", "collaborationAppliesToActiveDiagram"),
    projectState: group(
      "activeInLegacyProject",
      "activeInSingleFileProject",
      "currentFileSaveState",
      "fileCopy",
      "fileDirty",
      "fileSaving",
      "project",
      "saveCurrentDocument",
      "saveCurrentDocumentAs",
      "saveNeeded",
      "singleFileProject",
    ),
    flags: group(
      "openPresentation",
      "openReports",
      "setOpenGitHubOpen",
      "setOpenGitLabOpen",
      "setOpenWorkOpen",
      "setSettingsCategory",
      "setSettingsOpen",
    ),
    git: {
      proposeOnGit: mark("onProposeOnGit"),
      proposeNewOnGitHub: mark("onProposeNewOnGitHub"),
      proposeNewOnGitLab: mark("onProposeNewOnGitLab"),
      gitLabEnabled: mark("gitLabEnabled"),
    },
    selections: {
      mindmap: { openSettingsFromToolbar: mark("openMindmapSettingsFromToolbar") },
      c4: { openSettings: mark("openC4SettingsFromToolbar") },
      state: { openSettings: mark("openStateSettingsFromToolbar") },
    },
    ...(group(
      "activeDocument",
      "activeHistory",
      "closeDialog",
      "commandReadOnly",
      "commands",
      "diagramMulti",
      "dialog",
      "linkedDiagramActions",
      "linkedDiagramIssueCount",
      "linkedWbs",
      "narrow",
      "openActivitySettingsFromToolbar",
      "openClassSettingsFromToolbar",
      "openDialog",
      "openProjectInspector",
      "openResourcePanel",
      "openSequenceSettings",
      "openUseCaseSettingsFromToolbar",
      "openWbsSettingsFromToolbar",
      "parseResult",
      "projectInspectorOpen",
      "redo",
      "selectViewMode",
      "setClosedDayFocus",
      "setCollaborationDialogOpen",
      "setDocumentSettingsOpen",
      "setJiraDialogOpen",
      "setLegendInspectorOpen",
      "setOutlineMode",
      "setProblemsOpen",
      "setStarterDraft",
      "showDocumentNavigator",
      "sideInspectorOpen",
      "tabLabels",
      "tabs",
      "undo",
      "viewMode",
      "workspace",
    ) as object),
  } as never;
  return value;
}

describe("buildRibbonChromeProps", () => {
  it("wires every prop to the member it is named after", () => {
    const props = buildRibbonChromeProps(inputs()) as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(props)) expect(value, name).toBe(`<${name}>`);
  });

  it("returns each RibbonChrome prop once", () => {
    const keys = Object.keys(buildRibbonChromeProps(inputs()));
    expect(new Set(keys).size).toBe(keys.length);
    // A new RibbonChrome prop must be wired in the builder and its inputs; update this count with it.
    expect(keys).toHaveLength(81);
  });

  it("keeps member identities between builds, so nothing new is created per render", () => {
    const value = inputs();
    const first = buildRibbonChromeProps(value);
    const second = buildRibbonChromeProps({ ...value });
    for (const name of Object.keys(first) as (keyof typeof first)[]) expect(second[name], name).toBe(first[name]);
  });
});
