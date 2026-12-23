import { decodeProject, encodeProject, projectFromPlantUml } from "@plantuml-studio/document-format";
import { describe, expect, it } from "vitest";
import { DEFAULT_KANBAN_SOURCE } from "./model";
import { validateStarterSource } from "./personal-starters";
import { parseWorkspaceBackupBundle, prepareWorkspaceRestore, serializeWorkspaceBackup } from "./workspace-backup";
import { DEFAULT_SESSION, normalizeSession } from "./workspace-storage";

const board = {
  ...DEFAULT_SESSION.documents[0]!,
  id: "board",
  diagramKind: "kanban" as const,
  source: DEFAULT_KANBAN_SOURCE,
};
const session = { ...DEFAULT_SESSION, documents: [board], activeDocumentId: "board" };

describe("a Kanban board is kept", () => {
  it("in the saved session and in a backup", () => {
    expect(normalizeSession(JSON.parse(JSON.stringify(session))).documents[0]).toMatchObject({
      diagramKind: "kanban",
      source: DEFAULT_KANBAN_SOURCE,
    });
    const restored = prepareWorkspaceRestore(parseWorkspaceBackupBundle(serializeWorkspaceBackup(session)));
    expect(restored.session.documents[0]!.diagramKind).toBe("kanban");
  });

  it("in a .pumlu document, without the board look in its source", async () => {
    const project = await projectFromPlantUml(DEFAULT_KANBAN_SOURCE, "kanban", "Board");
    const { project: opened } = await decodeProject((await encodeProject(project)).bytes);
    expect(opened.diagrams[0]!.document.current).toMatchObject({
      diagramKind: "kanban",
      source: DEFAULT_KANBAN_SOURCE,
    });
    expect(opened.diagrams[0]!.document.current.source).not.toContain("<style>");
  });

  it("as a personal starter", () => {
    expect(() => validateStarterSource("kanban", DEFAULT_KANBAN_SOURCE)).not.toThrow();
  });

  it("leaves an older WBS session as it was, even with the mark", () => {
    const older = { ...board, diagramKind: "wbs" as const };
    expect(normalizeSession({ ...session, documents: [older] }).documents[0]!.diagramKind).toBe("wbs");
  });

  it("does not break a backup where a linked WBS got the mark", () => {
    const gantt = {
      ...DEFAULT_SESSION.documents[0]!,
      id: "gantt",
      historyId: "history-gantt",
      linkedWbsDocumentId: "board",
    };
    const linked = { ...session, documents: [board, gantt] };
    const restored = prepareWorkspaceRestore(parseWorkspaceBackupBundle(serializeWorkspaceBackup(linked)));
    expect(restored.session.documents[1]!.linkedWbsDocumentId).toBe(restored.session.documents[0]!.id);
  });
});
