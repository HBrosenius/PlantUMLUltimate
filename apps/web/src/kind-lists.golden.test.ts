// @vitest-environment jsdom
import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/review-core";
import { describe, expect, it } from "vitest";
import { NEW_DOCUMENT_SHORTCUT_KINDS } from "./features/git/open-link-startup";
import { importPersonalStarters } from "./personal-starters";
import { DEFAULT_SESSION } from "./workspace-storage";
import { parseWorkspaceBackup, serializeWorkspaceBackup } from "./workspace-backup";

/** Golden lists as they were before they were derived from `@plantuml-studio/document-format` (C1, PR 2). */
const GOLDEN_ORDER = [
  "sequence",
  "gantt",
  "c4",
  "state",
  "mindmap",
  "wbs",
  "kanban",
  "class",
  "usecase",
  "activity",
  "component",
  "plantuml",
];
const GOLDEN_STARTER_KINDS = GOLDEN_ORDER.filter((kind) => kind !== "plantuml");

describe("kind lists (golden)", () => {
  it("keeps the display order", () => {
    expect([...DIAGRAM_KIND_ORDER]).toEqual(GOLDEN_ORDER);
  });

  it("keeps the installed-app shortcut kinds", () => {
    expect([...NEW_DOCUMENT_SHORTCUT_KINDS]).toEqual(["gantt", "sequence"]);
  });

  it.each(GOLDEN_ORDER)("workspace backup accepts %s", (kind) => {
    const session = { ...DEFAULT_SESSION, documents: [{ ...DEFAULT_SESSION.documents[0]!, diagramKind: kind }] };
    const text = serializeWorkspaceBackup(session as never);
    expect(() => parseWorkspaceBackup(text)).not.toThrow();
  });

  it.each(["timing", "constructor", "__proto__"])("workspace backup rejects %s", (kind) => {
    const backup = JSON.parse(serializeWorkspaceBackup(DEFAULT_SESSION));
    backup.session.documents[0].diagramKind = kind;
    expect(() => parseWorkspaceBackup(JSON.stringify(backup))).toThrow("invalid documents");
  });

  it("personal starters accept exactly the golden kinds", () => {
    const accepted = GOLDEN_ORDER.filter((kind) => {
      try {
        importPersonalStarters(
          JSON.stringify({
            format: "plantuml-ultimate-starters",
            version: 1,
            starters: [{ title: "t", description: "", kind, source: "@startuml\n@enduml" }],
          }),
        );
        return true;
      } catch (error) {
        return !/type, or source/.test((error as Error).message);
      }
    });
    expect(accepted).toEqual(GOLDEN_STARTER_KINDS);
  });
});
